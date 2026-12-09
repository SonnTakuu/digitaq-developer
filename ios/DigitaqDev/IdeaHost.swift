// T-275: the app side of "记灵感" — the shared capture sheet over the web view, sending what waits on this iPhone
// (from the sheet, the share extension, the shortcuts), and telling the web how many are waiting ("待上传 N 条").
import DigitaqIdeaKit
import SwiftUI
import UIKit

@MainActor
final class IdeaHost {
    static let shared = IdeaHost()
    let uploader = DeveloperIdeaBackend.uploader()
    var store: IdeaStore { uploader.store }
    weak var web: WebViewController?
    private var pendingOpen: Bool?
    private var timer: Timer?

    func start() {
        Task { await uploader.watchNetwork { n in Task { @MainActor in IdeaHost.shared.tell(n) } } }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in IdeaHost.shared.flush() }
        }
        // The share extension changed the list (another process).
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            Task { @MainActor in IdeaHost.shared.tell(IdeaHost.shared.store.count) }
        }, IdeaStore.changed as CFString, nil, .deliverImmediately)
        // While something waits and the app is open, try again now and then (a server restart does not change the network).
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { _ in
            Task { @MainActor in if IdeaHost.shared.store.count > 0, UIApplication.shared.applicationState == .active { IdeaHost.shared.flush() } }
        }
    }

    func flush() { Task { let n = await uploader.flush(); tell(n) } }

    /// The web shows the number in the ideas column; NWEB_NATIVE.caps.idea carries it at load, this event afterwards.
    func tell(_ n: Int) { web?.emit("idea.pending", ["n": n]) }

    var capability: [String: Any] { ["version": 1, "pending": store.count] }

    /// Open the capture sheet (record or type). From a shortcut the web view may not exist yet: it opens once it does.
    func open(record: Bool) {
        guard let web, web.view.window != nil else { pendingOpen = record; return }
        var top: UIViewController = web
        while let p = top.presentedViewController { top = p }
        if top is UIHostingController<IdeaCaptureView> { return }
        let model = IdeaCaptureModel(appName: "Developer", uploader: uploader, record: record)
        let sheet = UIHostingController(rootView: IdeaCaptureView(model: model))
        model.onDone = { [weak sheet] outcome in
            sheet?.dismiss(animated: true)
            switch outcome {
            case .saved: IdeaHost.shared.web?.emit("idea.saved", [:])
            case .queued(let n): IdeaHost.shared.tell(n)
            case .cancelled: break
            }
            IdeaHost.shared.tell(IdeaHost.shared.store.count)
        }
        sheet.isModalInPresentation = true   // a swipe must not throw a recording away; 取消 / × do
        if let s = sheet.sheetPresentationController {
            s.detents = [.custom(identifier: .init("idea")) { _ in 400 }, .large()]
            s.prefersGrabberVisible = false
            s.prefersEdgeAttachedInCompactHeight = true
        }
        top.present(sheet, animated: true)
    }

    func webReady() {
        tell(store.count)
        if let r = pendingOpen { pendingOpen = nil; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { IdeaHost.shared.open(record: r) } }
    }

    /// Bridge: idea.capture / idea.queue (the web hands over an idea it could not send offline).
    enum BridgeOut { case success(Any), failure(String) }
    func bridge(_ type: String, _ p: [String: Any]) -> BridgeOut {
        switch type {
        case "idea.capture":
            open(record: (p["record"] as? Bool) ?? true); return .success([:] as [String: Any])
        case "idea.queue":
            let text = ((p["text"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return .failure("empty") }
            var d = IdeaDraft(text: String(text.prefix(2000)), project: p["project"] as? String, source: "web")
            if let cid = p["clientId"] as? String, !cid.isEmpty { d.id = cid }
            guard (try? store.add(d)) != nil else { return .failure("store") }
            tell(store.count); flush()
            return .success(["pending": store.count])
        default: return .failure("unknown_type")
        }
    }
}

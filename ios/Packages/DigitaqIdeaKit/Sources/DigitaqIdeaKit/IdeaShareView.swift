import SwiftUI
import UIKit

/// The share extension's whole face: a small card at the bottom that says where the idea went, then the panel closes by itself.
/// Nothing to tap: saving happens the moment Developer (or Sora) is chosen in the share sheet.
public struct IdeaShareView: View {
    public enum State: Equatable { case saving, saved, queued(Int), nothing }
    let appName: String
    let state: State
    public init(appName: String, state: State) { self.appName = appName; self.state = state }

    public var body: some View {
        VStack {
            Spacer()
            HStack(spacing: 12) {
                Image(systemName: icon).font(.system(size: 18, weight: .semibold)).foregroundStyle(tint)
                    .frame(width: 36, height: 36).background(Circle().fill(Color.primary.opacity(0.07)))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline).lineLimit(1)
                    if let sub { Text(sub).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
                }.frame(maxWidth: .infinity, alignment: .leading)
                if state == .saving { ProgressView() }
            }
            .padding(14)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: KitRadius.card, style: .continuous))   // Kit --r-card
            .padding(.horizontal, 16).padding(.bottom, 24)
        }
        .animation(.easeOut(duration: 0.2), value: state)
    }

    private var icon: String {
        switch state { case .saving, .saved: "lightbulb.fill"; case .queued: "icloud.and.arrow.up"; case .nothing: "exclamationmark.circle" }
    }
    private var tint: Color { state == .nothing ? .secondary : state == .saved || state == .saving ? .yellow : KitColor.accentInk }
    private var title: String {
        switch state {
        case .saving, .saved: IdeaWords.savedTo(appName)
        case .queued(let n): IdeaWords.pending(n)
        case .nothing: IdeaWords.nothing
        }
    }
    private var sub: String? { if case .queued = state { return IdeaWords.keptOffline }; return nil }
}

/// The extension's controller, shared so Sora's extension is the same few lines: read what was shared, keep it,
/// try to send it for a moment, show the card, close.
@MainActor open class IdeaShareController: UIViewController {
    open var appName: String { "Developer" }
    open func makeUploader() -> IdeaUploader? { nil }
    private var host: UIHostingController<IdeaShareView>?

    open override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        show(.saving)
        Task { await run() }
    }

    private func show(_ s: IdeaShareView.State) {
        let root = IdeaShareView(appName: appName, state: s)
        if let host { host.rootView = root; return }
        let h = UIHostingController(rootView: root)
        h.view.backgroundColor = .clear
        addChild(h); view.addSubview(h.view); h.view.frame = view.bounds
        h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]; h.didMove(toParent: self)
        host = h
    }

    private func run() async {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        guard let up = makeUploader(), let (draft, image) = await IdeaShareIntake.draft(from: items),
              let kept = try? up.store.add(draft, image: image) else {
            show(.nothing); try? await Task.sleep(for: .seconds(1.2)); finish(); return
        }
        // Kept on the iPhone already; a short try to deliver it now, otherwise the app sends it later.
        let sent = await up.sendNow(kept.id, seconds: 4)
        show(sent ? .saved : .queued(up.store.count))
        try? await Task.sleep(for: .seconds(sent ? 0.8 : 1.6))
        finish()
    }

    private func finish() { extensionContext?.completeRequest(returningItems: nil) }
}

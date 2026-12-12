// T-088 step 2: the Apple Watch app (installed with the iPhone app; watchOS has no web view, so this
// is native SwiftUI). Home: how many running / waiting for you and the latest moved ticket; the cards
// waiting for you, each answered with its buttons; and voice messages to the PM (Voice.swift).
// The login comes from the iPhone app over Watch Connectivity (see ios/DigitaqDev/WatchLink.swift)
// and is kept in the watch keychain; after that the watch talks to the server directly.
import SwiftUI
import WatchConnectivity
import WidgetKit
import UserNotifications

final class AccessoryLaunch: NSObject, WKApplicationDelegate {
    func handle(_ userActivity: NSUserActivity) { handleUserActivity(userActivity.userInfo) }
    func handleUserActivity(_ userInfo: [AnyHashable: Any]?) {
        let kind = userInfo?[WidgetCenter.UserInfoKey.kind] as? String
        guard kind == "dd.watch.record",
              BoardModel.shared.signedIn, Voice.shared.recording == nil else { return }
        BoardModel.shared.recordIdea = true   // T-491: the face's record button saves what he says as an idea
        BoardModel.shared.recordRequest = UUID()
    }
}

@main
struct DigitaqDevWatchApp: App {
    @WKApplicationDelegateAdaptor(AccessoryLaunch.self) private var accessoryDelegate
    @State private var model = BoardModel.shared

    var body: some Scene {
        WindowGroup {
            HomeView().environment(model)
        }
        // Apple: complete every Watch Connectivity background task; SwiftUI does it when this returns.
        .backgroundTask(.watchConnectivity) {
            await BoardModel.shared.waitForPendingLogin()
        }
    }
}

@MainActor
@Observable
final class BoardModel: NSObject {
    static let shared = BoardModel()

    enum Destination: Hashable { case chat(WatchBoard.Source), card(String), batch([String]), missing }
    struct Open: Equatable { let destination: Destination; let event = UUID() }
    var open: Open?
    var recordRequest: UUID?
    /// T-491: set by the watch-face record button: the recording becomes one idea (灵感池), not a PM chat message.
    var recordIdea = false
    var view: WatchBoard.View?
    static let convKey = "homeConv"
    /// The PM conversation, also when the board can't be loaded right now (last one seen).
    var conv: String? {
        guard let owner = WatchBoard.loginReference(), owner == UserDefaults.standard.data(forKey: "homeConvOwner") else { return nil }
        return view?.conv ?? UserDefaults.standard.string(forKey: Self.convKey)
    }
    var signedIn = WatchBoard.savedLogin() != nil
    var loading = false
    var error: String?

    override init() {
        super.init()
        #if T491_DEMO
        // Prototype only: sign in to the loopback test board directly (the paired iPhone isn't booted).
        if let origin = UserDefaults.standard.string(forKey: "T491Origin"), let sid = UserDefaults.standard.string(forKey: "T491Sid") {
            WatchBoard.save(.init(origin: origin, sid: sid)); signedIn = WatchBoard.savedLogin() != nil
            NSLog("[DD watch] T491 demo login %d", signedIn)
        }
        if UserDefaults.standard.bool(forKey: "T491RecordIdea") { recordIdea = true; recordRequest = UUID() }
        #endif
        UNUserNotificationCenter.current().delegate = self
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    func refresh() async {
        guard signedIn else { askPhone(); return }
        loading = true
        defer { loading = false }
        let owner = WatchBoard.loginReference()
        let response = await WatchBoard.load()
        guard owner == WatchBoard.loginReference() else { return }
        switch response {
        case .success(let v):
            view = v
            error = nil
            UserDefaults.standard.set(v.conv, forKey: Self.convKey)   // 断网时打开 App 也能录「说给 PM」，先存着
            UserDefaults.standard.set(owner, forKey: "homeConvOwner")
            WidgetCenter.shared.reloadAllTimelines()
            await RecentChats.shared.refresh()   // T-394 ③: 和看板同时拉，不单独轮询
        case .failure(let f):
            if f.signedOut { WatchBoard.save(nil); signedIn = false; view = nil; askPhone() }
            error = f.message
        }
    }

    /// No login yet: ask the iPhone app directly when it is reachable (it answers even in the background).
    private func askPhone() {
        let s = WCSession.default
        guard s.activationState == .activated, s.isReachable else { return }
        s.sendMessage(["want": "login"], replyHandler: { reply in
            Task { @MainActor in BoardModel.shared.received(reply) }
        }, errorHandler: { e in NSLog("[DD watch] ask phone failed: %@", "\(e)") })
    }

    fileprivate func received(_ context: [String: Any]) {
        guard let origin = context["origin"] as? String, let sid = context["sid"] as? String else { return }
        let login = sid.isEmpty ? nil : WatchBoard.Login(origin: origin, sid: sid)
        guard WatchBoard.save(login) else { return }
        NSLog("[DD watch] login saved (%@), readable %d", login == nil ? "signed out" : "signed in", WatchBoard.savedLogin() != nil)
        signedIn = login != nil
        view = nil
        UserDefaults.standard.removeObject(forKey: Self.convKey)
        UserDefaults.standard.removeObject(forKey: "homeConvOwner")
        WidgetCenter.shared.reloadAllTimelines()
        Task { await refresh() }
    }

    func waitForPendingLogin() async {
        for _ in 0..<20 where WCSession.default.hasContentPending {
            try? await Task.sleep(for: .milliseconds(250))
        }
    }
}

extension BoardModel: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let context = session.receivedApplicationContext
        NSLog("[DD watch] activated %d, context %d keys, reachable %d", activationState == .activated, context.count, session.isReachable)
        Task { @MainActor in
            if !context.isEmpty { BoardModel.shared.received(context) }
            else if !BoardModel.shared.signedIn { BoardModel.shared.askPhone() }
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        NSLog("[DD watch] context received")
        Task { @MainActor in BoardModel.shared.received(applicationContext) }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { @MainActor in if !BoardModel.shared.signedIn { BoardModel.shared.askPhone() } }
    }
}

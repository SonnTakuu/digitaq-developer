// T-088 step 2: hands the web view's login to the Apple Watch app, so it signs in without a password
// and then talks to the server on its own (Wi-Fi / cellular, iPhone not needed).
//
// Apple (WWDC21 "There and back again: Data transfer on Apple Watch"): Watch Connectivity is the tool
// "to share data that is only available on one device in companion apps" — the session cookie only
// exists in this app's web view. The application context is a single dictionary, delivered in the
// background and replaced by newer values, so the watch always ends up with the current login (or
// with an empty one after logging out). The watch can also ask for it with a message while it waits.
import Foundation
import UIKit
import WatchConnectivity
import WebKit
import WidgetKit
import DigitaqChatKit

@MainActor
final class WatchLink: NSObject {
    static let shared = WatchLink()
    private var observing = false

    /// didFinishLaunching: activate as early as possible (Apple's advice), then keep the watch in step.
    func start() {
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
        if !observing {
            observing = true
            WKWebsiteDataStore.default().httpCookieStore.add(self)
            NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
                Task { @MainActor in await WatchLink.shared.push() }
            }
        }
    }

    /// What the watch needs: the server and the session cookie ("" when logged out).
    static func login() async -> [String: Any] {
        let origin = ShellConfig.serverOrigin
        let store = WKWebsiteDataStore.default()
        _ = await store.dataRecords(ofTypes: [WKWebsiteDataTypeCookies])
        // T-364：优先用聊天包的 SessionCookie；包里还是空壳（片 B4 未合）时读不到，沿用下面原来的读法。
        var sid = await SessionCookie.nwebSID(for: origin) ?? ""
        if sid.isEmpty { sid = await store.httpCookieStore.allCookies().first { c in
            c.name == "nweb_sid" && origin.host?.hasSuffix(c.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))) == true
        }?.value ?? "" }
        #if DEBUG && targetEnvironment(simulator)
        // The simulator's web view cookie store comes back empty for the loopback test server; use the launch-argument session.
        if sid.isEmpty, let c = ShellConfig.devCookie, c.hasPrefix("nweb_sid=") { sid = String(c.dropFirst("nweb_sid=".count)) }
        #endif
        return ["origin": origin.absoluteString, "sid": sid]
    }

    func push() async {
        let login = await Self.login()
        let current = (login["sid"] as? String).flatMap { sid in
            sid.isEmpty ? nil : WatchBoard.Login(origin: ShellConfig.serverOrigin.absoluteString, sid: sid)
        }
        if WatchBoard.save(current) {
            WidgetCenter.shared.reloadTimelines(ofKind: "dd.lock.board")
            WidgetCenter.shared.reloadTimelines(ofKind: "dd.lock.record")
        }
        guard WCSession.isSupported() else { return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else {
            NSLog("[DD watch] not sending: activated=%d paired=%d installed=%d", s.activationState == .activated, s.isPaired, s.isWatchAppInstalled)
            return
        }
        if (s.applicationContext["sid"] as? String) == (login["sid"] as? String),
           (s.applicationContext["origin"] as? String) == (login["origin"] as? String) { return }
        do {
            try s.updateApplicationContext(login)
            NSLog("[DD watch] login sent (%@)", (login["sid"] as? String)?.isEmpty == false ? "signed in" : "signed out")
        } catch {
            NSLog("[DD watch] could not send login: %@", "\(error)")
        }
    }
}

extension WatchLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        Task { @MainActor in await WatchLink.shared.push() }
    }

    nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
        Task { @MainActor in await WatchLink.shared.push() }
    }

    /// The watch app opened without a login and asks for it.
    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        guard message["want"] as? String == "login" else { replyHandler([:]); return }
        Task { @MainActor in replyHandler(await WatchLink.login()) }
    }

    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

    /// Switching to another watch: activate again for the new one.
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }
}

extension WatchLink: WKHTTPCookieStoreObserver {
    /// Login or logout in the web view.
    nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        Task { @MainActor in await WatchLink.shared.push() }
    }
}

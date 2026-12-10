import UIKit
import WebKit
import DigitaqNativeKit

final class ProbeScene: UIResponder, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        (UIApplication.shared.delegate as! T112Probe).connect(scene as! UIWindowScene)
    }
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        (UIApplication.shared.delegate as! T112Probe).open()
    }
}

@main
final class T112Probe: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    let host = WebViewController()
    var results: [[String: Any]] = []
    var backgroundOpened = false
    var backgroundState = ""
    var root: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    func save(_ name: String, _ value: Any) {
        try! JSONSerialization.data(withJSONObject: value, options: [.prettyPrinted, .sortedKeys]).write(to: root.appendingPathComponent(name))
    }
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        for name in ["results.json", "failure.json", "success.json", "retry-ready.json", "background-ready.json", "offline-ready.json"] {
            try? FileManager.default.removeItem(at: root.appendingPathComponent(name))
        }
        PushCenter.shared.start()
        let coldPath = ShellConfig.launchArgument("T112ColdLogin") == nil ? "/chat/list?collab=card&card=cold" : "/chat/list?collab=card&card=C-test&ticket=T-test&real=1&delay=" + ShellConfig.launchArgument("T112ColdLogin")!
        PushCenter.shared.handleOpen(["url":coldPath], via: "scene-probe", responseID: "cold-response")
        return true
    }
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Probe", sessionRole: session.role)
        config.delegateClass = ProbeScene.self
        return config
    }
    func connect(_ scene: UIWindowScene) {
        let win = UIWindow(windowScene: scene)
        win.rootViewController = host
        window = win
        win.makeKeyAndVisible()
        Task { @MainActor in
            do { try await run() }
            catch { save("failure.json", ["error":String(describing:error), "results":results]) }
        }
    }
    func open() {
        backgroundState = String(describing: UIApplication.shared.applicationState)
        PushCenter.shared.handleOpen(["url":"/chat/list?card=background"], via:"deep-link", responseID:"background-response")
        backgroundOpened = true
    }
    func pause(_ seconds: Double = 1) async { try? await Task.sleep(for: .seconds(seconds)) }
    func js(_ script: String) async throws -> Any? { try await host.webView.evaluateJavaScript(script.hasPrefix("JSON.stringify") ? script : script + ";true") }
    func metrics() async throws -> Int {
        let (data, _) = try await URLSession.shared.data(from: ShellConfig.serverOrigin.appendingPathComponent("metrics"))
        return (try JSONSerialization.jsonObject(with:data) as! [String: Int])["documents"]!
    }
    func snapshot() async throws -> [String: Any] {
        let raw = try await js("JSON.stringify({target:window.target,calls:window.calls,boot:window.bootSamples,timeOrigin:performance.timeOrigin})") as! String
        return try JSONSerialization.jsonObject(with:Data(raw.utf8)) as! [String:Any]
    }
    enum Check: Error { case failed(String) }
    func require(_ value: Bool, _ message: String) throws { if !value { throw Check.failed(message) } }
    func record(_ name: String, _ before: Int, _ expected: String, calls: Int = 1) async throws {
        let s = try await snapshot(), now = try await metrics()
        try require(now == before, "\(name): new main document")
        try require(s["target"] as? String == expected, "\(name): wrong target \(s)")
        try require(s["calls"] as? Int == calls, "\(name): wrong call count \(s)")
        try require(PushCenter.shared.pendingOpen == nil, "\(name): pending not cleared")
        results.append(["case":name,"newDocuments":now-before,"additionalDocumentSplash":now-before,"visible":s])
        save("results.json", results)
    }
    func reset() async throws { _ = try await js("window.calls=0;window.target='home';document.getElementById('target').textContent='home'") }
    func tap(_ name: String, id: String? = nil) { PushCenter.shared.handleOpen(["url":"/chat/list?collab=card&card="+name], via:"test", responseID:id ?? name) }
    func run() async throws {
        if let delay = ShellConfig.launchArgument("T112ColdLogin") {
            try await coldLogin(Int(delay)!)
            if ShellConfig.launchArgument("T112Followup") == "1" { try await followup() }
            return
        }
        for _ in 0..<100 {
            if host.webView != nil, !host.webView.isLoading,
               PushCenter.shared.pendingOpen == nil,
               let state = try? await snapshot(), state["target"] as? String == "cold" { break }
            await pause(0.2)
        }
        let cold = try await metrics()
        try require(cold == 1, "cold: expected one document")
        try await record("cold", cold, "cold")
        if ShellConfig.launchArgument("T112ExtraOnly") == "1" { try await extras(); return }
        try await reset()
        var before = try await metrics()
        tap("hot")
        await pause()
        try await record("hot", before, "hot")

        // A main-frame request already in flight before the click must not be restarted.
        host.loadServer(reason:"test_loading")
        await pause(0.2)
        before = try await metrics()
        try require(host.webView.isLoading, "loading: not loading at click")
        tap("loading")
        await pause(3)
        try await record("loading", before, "loading")

        try await reset(); before = try await metrics()
        _ = try await js("window.savedRoute=window.NWEB_PUSH_ROUTE;delete window.NWEB_PUSH_ROUTE;setTimeout(()=>window.NWEB_PUSH_ROUTE=window.savedRoute,200)")
        tap("short-missing")
        await pause(1.2)
        try await record("short-missing", before, "short-missing")

        try await reset(); before = try await metrics()
        tap("duplicate",id:"same-response")
        tap("duplicate",id:"same-response")
        await pause()
        try await record("duplicate", before, "duplicate")

        try await reset(); before = try await metrics()
        _ = try await js("window.NWEB_PUSH_ROUTE=function(p){if(p.includes('old'))return false;return window.savedRoute(p)}")
        tap("old")
        await pause(0.1)
        tap("last")
        await pause()
        try await record("last-wins", before, "last")
        _ = try await js("window.NWEB_PUSH_ROUTE=window.savedRoute")

        try await reset(); before = try await metrics()
        _ = try await js("window.loggedIn=false")
        tap("after-login")
        await pause(1.2)
        try require(PushCenter.shared.pendingOpen != nil, "auth: lost target")
        let auth = try await snapshot()
        try require(auth["calls"] as? Int == 0, "auth: routed before login")
        _ = try await js("window.loggedIn=true")
        await pause(1.3)
        try await record("login-wait", before, "after-login")
        if ShellConfig.launchArgument("T112CoreOnly") == "1" {
            save("success.json",["passed":true,"results":results,"trace":PushTrace.rows])
            return
        }

        try await reset(); before = try await metrics()
        _ = try await js("delete window.NWEB_PUSH_ROUTE")
        tap("manual-retry")
        await pause(1.2)
        let button = host.view.subviews.compactMap { $0 as? UIButton }.first { !$0.isHidden }!
        try require(button.currentTitle?.contains("Retry") == true || button.configuration?.title?.contains("Retry") == true, "retry: no visible button")
        try require(PushCenter.shared.pendingOpen != nil, "retry: lost target")
        save("retry-ready.json", ["ready":true])
        // Leave a stable screen for the external screenshot / real UI button tap.
        while PushCenter.shared.pendingOpen != nil { await pause(0.2) }
        try await record("manual-retry", before, "manual-retry")
        await pause(6) // Keep the actual target visible for the external UI screenshot.

        try await reset(); before = try await metrics()
        save("background-ready.json", ["ready":true])
        while !backgroundOpened { await pause(0.2) }
        await pause()
        try await record("background", before, "background")
        results.append(["backgroundCallbackState":backgroundState])

        // Exercise host recovery callback, not an assertion of an OS kill.
        try await reset(); before = try await metrics()
        tap("recover")
        host.webViewWebContentProcessDidTerminate(host.webView)
        await pause(3)
        let after = try await metrics()
        try require(after == before+1, "recovery: not exactly one document")
        let recovery = try await snapshot()
        try require(recovery["target"] as? String == "recover", "recovery: wrong target")
        results.append(["case":"termination-callback","documents":after-before,"visible":recovery])
        try await extras()
    }
    func coldLogin(_ delay: Int) async throws {
        for _ in 0..<100 {
            if host.webView != nil, !host.webView.isLoading,
               (try? await host.webView.evaluateJavaScript("window.coldReady===true")) as? Bool == true { break }
            await pause(0.2)
        }
        if delay > 0 {
            try require(PushCenter.shared.pendingOpen != nil, "cold login: target lost before login")
            _ = try await js("window.now=\(delay);cbDlTry()")
            let state = try await js("JSON.stringify({calls:calls,opened:opened,pending:CBDL})") as! String
            let value = try JSONSerialization.jsonObject(with: Data(state.utf8)) as! [String:Any]
            try require(value["calls"] as? Int == 0 && value["opened"] as? Int == 0, "cold login: consumed before login")
            _ = try await js("window.loggedIn=true")
        }
        for _ in 0..<100 {
            if PushCenter.shared.pendingOpen == nil { break }
            await pause(0.2)
        }
        await pause(1)
        let raw = try await js("JSON.stringify({target:target,calls:calls,opened:opened,now:now})") as! String
        let state = try JSONSerialization.jsonObject(with:Data(raw.utf8)) as! [String:Any]
        let docs = try await metrics()
        try require(docs == 1 && state["target"] as? String == "C-test" && state["calls"] as? Int == 1 && state["opened"] as? Int == 1 && PushCenter.shared.pendingOpen == nil, "cold login: invalid result \(state), docs=\(docs)")
        save(ShellConfig.launchArgument("T112Followup") == "1" ? "followup-cold.json" : "success.json",["passed":true,"case":"cold-login","delay":delay,"documents":docs,"visible":state,"trace":PushTrace.rows])
    }
    func followup() async throws {
        let before = try await metrics()
        _ = try await js("location.href='/chat/list?collab=card&card=NEXT&ticket=T-next&real=1&delay=0'")
        await pause(3)
        for name in ["normal-navigation", "normal-reload"] {
            if name == "normal-reload" {
                // cbDlRead itself strips consumed parameters; restore an ordinary
                // fresh card URL before reloading to test document-start ownership.
                _ = try await js("history.replaceState(null,'','/chat/list?collab=card&card=NEXT&ticket=T-next&real=1&delay=0')")
                host.webView.reload()
                await pause(3)
            }
            let raw = try await js("JSON.stringify({target:target,opened:opened,calls:calls,search:location.search})") as! String
            let state = try JSONSerialization.jsonObject(with:Data(raw.utf8)) as! [String:Any]
            let docs = try await metrics()
            results.append(["case":name,"visible":state,"documents":docs-before,"pending":PushCenter.shared.pendingOpen ?? "nil"])
            save("followup-results.json",results)
            try require(state["target"] as? String == "NEXT" && state["opened"] as? Int == 1 && state["calls"] as? Int == 0 && PushCenter.shared.pendingOpen == nil, "\(name): webpage link lost \(state)")
            try require(docs == before + (name == "normal-navigation" ? 1 : 2), "\(name): unexpected document count")
        }
        save("success.json",["passed":true,"results":results,"trace":PushTrace.rows])
    }
    func extras() async throws {
        var before: Int
        // Existing offline banner is the visual reference and the real recovery action.
        host.loadOffline(reason:"test")
        await pause(1)
        before = try await metrics()
        tap("offline-target")
        await pause(0.8)
        try require(PushCenter.shared.pendingOpen != nil, "offline: lost target")
        let offline = try await snapshot()
        try require(offline["calls"] as? Int == 0, "offline: routed into bundle")
        save("offline-ready.json", ["ready":true])
        while PushCenter.shared.pendingOpen != nil { await pause(0.2) }
        await pause(0.5)
        let online = try await snapshot()
        let onlineDocs = try await metrics()
        try require(onlineDocs == before+1 && online["target"] as? String == "offline-target", "offline: recovery must build one target document")
        results.append(["case":"offline-recovery", "documents":onlineDocs-before, "visible":online])
        await pause(5)

        // about:blank is allowed to load, but is never a trusted online document.
        host.webView.loadHTMLString("<h1>Untrusted Test Document</h1><script>window.calls=0;window.target='untrusted';window.NWEB_PUSH_ROUTE=function(){window.calls++;return true}</script>",baseURL:nil)
        await pause(1)
        before = try await metrics()
        tap("trusted-again")
        await pause(0.5)
        let untrusted = try await snapshot()
        try require(untrusted["calls"] as? Int == 0 && PushCenter.shared.pendingOpen != nil, "untrusted: JS called or target lost")
        host.loadServer(reason:"test_trust_restored")
        await pause(2)
        let restored = try await snapshot()
        let restoredDocs = try await metrics()
        try require(restoredDocs == before+1 && restored["target"] as? String == "trusted-again", "untrusted: restore lost target")
        results.append(["case":"untrusted-then-ready", "documents":restoredDocs-before, "visible":restored])
        save("results.json",results)
        save("success.json",["passed":true,"trace":PushTrace.rows])
    }
}

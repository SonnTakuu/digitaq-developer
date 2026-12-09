// Copied from NWEB ios/NWEBApp/NWEBApp/ShellConfig.swift @ d277900 ("ios: build number 5").
// Trimmed for Digitaq Developer: one server instead of four channels; player / video / offline-set
// switches removed. To be replaced by the shared Swift package.
import Foundation

/// Configuration sources (highest first):
/// 1. Debug builds: launch argument `-NWEBPath "/some/path"` (opens a path under the server).
/// 2. Debug builds on the simulator only: `-NWEBDevOrigin http://127.0.0.1:18751` points the shell at a local backend.
/// 3. Info.plist `DDHost` (from Config/Host.xcconfig `DD_HOST`): the server host, without https://.
enum ShellConfig {
    static var shellVersion: String {
        let info = Bundle.main.infoDictionary
        let v = info?["CFBundleShortVersionString"] as? String ?? "0"
        let b = info?["CFBundleVersion"] as? String ?? "0"
        return "\(v) (\(b))"
    }

    /// The configured server host (Info.plist `DDHost`).
    static var host: String? {
        guard let s = Bundle.main.object(forInfoDictionaryKey: "DDHost") as? String, !s.isEmpty, !s.contains("$(") else { return nil }
        return s
    }

    static var releaseOrigin: URL {
        if let h = host, let u = URL(string: "https://" + h) { return u }
        return URL(string: "https://invalid.invalid")!
    }

    /// Simulator Debug builds only: `-NWEBDevOrigin http://localhost:<port>` (localhost / 127.0.0.1 only). nil elsewhere.
    static var devOrigin: URL? {
        #if DEBUG && targetEnvironment(simulator)
        guard let s = launchArgument("NWEBDevOrigin"), let u = URL(string: s), u.scheme == "http",
              let h = u.host, h == "localhost" || h == "127.0.0.1", u.port != nil else { return nil }
        return u
        #else
        return nil
        #endif
    }

    /// Simulator-only Debug sign-in for the loopback backend. The cookie file is never logged.
    static var devCookie: String? {
        #if DEBUG && targetEnvironment(simulator)
        guard devOrigin != nil, let p = launchArgument("NWEBDevCookieFile"),
              let s = try? String(contentsOfFile: p, encoding: .utf8) else { return nil }
        let c = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return c.contains("=") ? c : nil
        #else
        return nil
        #endif
    }

    /// The server this shell talks to. Notification deep links may only open pages under it.
    static var serverOrigin: URL { devOrigin ?? releaseOrigin }

    static var startURL: URL {
        let base = serverOrigin
        #if DEBUG
        if let p = launchArgument("NWEBPath"), !p.isEmpty, let u = URL(string: p, relativeTo: base) { return u.absoluteURL }
        #endif
        return base
    }

    /// Whether this origin is the app's own page (the server, or the local debug backend). The bridge trusts only these.
    static func isAppOrigin(scheme: String, host: String, port: Int?) -> Bool {
        if scheme == "https", allowedHosts.contains(host), port == nil || port == 443 { return true }
        if let d = devOrigin, scheme == "http", host == d.host, port == d.port { return true }
        return false
    }

    static var limitsAppBoundNavigation: Bool {
        #if DEBUG
        launchArgument("NWEBAppBound") != "0"
        #else
        true
        #endif
    }

    static var forceOffline: Bool {
        #if DEBUG
        launchArgument("NWEBOffline") == "1"
        #else
        false
        #endif
    }

    #if DEBUG
    /// `-NWEBDiag 1`: write measurements to Documents/nweb-diag.json every 5 seconds.
    static var diagEnabled: Bool { launchArgument("NWEBDiag") == "1" }
    /// `-NWEBDebugMenu 1`: open the debug menu right after launch (the simulator cannot do a three-finger press).
    static var debugMenuAtLaunch: Bool { launchArgument("NWEBDebugMenu") == "1" }
    /// `-NWEBEval "<js>"`: run a script 4 seconds after the page finished loading (bridge automation).
    static var evalAtLaunch: String? { launchArgument("NWEBEval") }
    #endif

    static var allowedHosts: Set<String> { host.map { [$0] } ?? [] }

    static func isAllowed(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { return true }
        guard let scheme = url.scheme, let h = url.host else { return false }
        return OfflineBundle.isOrigin(scheme: scheme, host: h, port: url.port) || isAppOrigin(scheme: scheme, host: h, port: url.port)
    }

    #if DEBUG
    /// Read from the process arguments only (not the UserDefaults argument domain).
    static func launchArgument(_ name: String) -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-" + name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }
    #endif
}

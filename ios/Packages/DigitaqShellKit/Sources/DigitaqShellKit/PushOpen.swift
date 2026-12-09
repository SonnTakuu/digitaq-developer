// DigitaqShellKit: notification routing never replaces an existing document.
import UIKit
import WebKit

@MainActor
public enum PushOpen {
    public enum Result { case accepted, waiting, refused }

    // Native pending owns notification collaboration links, including a long login.
    // Keep the target in the first HTTP request, but prevent the webpage's timed
    // cold-link consumer from racing NWEB_PUSH_ROUTE or expiring it after 45s.
    public static let initialRouteScript = """
    (function(){var q=new URLSearchParams(location.search),m=q.get('collab');
      if(m!=='card'&&m!=='cards')return;
      ['collab','card','ticket'].forEach(function(k){q.delete(k)});
      var s=q.toString();history.replaceState(history.state,'',location.pathname+(s?'?'+s:'')+location.hash);
    })();
    """

    /// A page accepting the route is not a receipt that the target is visible.
    /// Exactly one bounded retry; callers retain pending until this callback.
    public static func open(path: String, webView: WKWebView, base: URL,
                            isAllowed: (URL) -> Bool, isCurrent: @escaping () -> Bool,
                            completion: @escaping (Result) -> Void) -> Bool {
        guard let target = PushRules.target(path: path, base: base), isAllowed(target) else {
            completion(.refused)
            return true
        }
        guard sameOrigin(webView.url, base), !webView.isLoading else { return false }
        attempt(path: path, webView: webView, base: base, retry: true, isCurrent: isCurrent, completion: completion)
        return true
    }

    public static func sameOrigin(_ url: URL?, _ base: URL) -> Bool {
        url?.scheme == base.scheme && url?.host == base.host && url?.port == base.port
    }

    private static func attempt(path: String, webView: WKWebView, base: URL, retry: Bool,
                                isCurrent: @escaping () -> Bool, completion: @escaping (Result) -> Void) {
        guard isCurrent() else { return }
        guard sameOrigin(webView.url, base), !webView.isLoading else { completion(.waiting); return }
        let json = ShellJSON.encode([path])
        // Both pages (Developer, NWEB): meU() is empty until login finishes.
        let js = """
        (function(p){
          if(typeof meU==='function' && !meU())return 'auth';
          if(typeof window.NWEB_PUSH_ROUTE!=='function')return 'missing';
          try{return window.NWEB_PUSH_ROUTE(p)!==false?'accepted':'rejected'}catch(e){return 'error'}
        })((\(json))[0])
        """
        webView.evaluateJavaScript(js) { result, error in
            guard isCurrent() else { return }
            let value = error == nil ? (result as? String ?? "error") : "error"
            PushTrace.record("route_\(value)", loading: webView.isLoading)
            if value == "accepted" { completion(.accepted) }
            else if value == "auth" { completion(.waiting) }
            else if retry {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                    attempt(path: path, webView: webView, base: base, retry: false, isCurrent: isCurrent, completion: completion)
                }
            } else { completion(.refused) }
        }
    }
}

/// Local, bounded, metadata-only history; previous process tail survives launch.
@MainActor
public enum PushTrace {
    public static let launch = UUID().uuidString
    private static let key = "NWEBPushTrace"
    public static func record(_ reason: String, loading: Bool = false) {
        var rows = UserDefaults.standard.stringArray(forKey: key) ?? []
        let row = "launch=\(launch) t=\(Int(ProcessInfo.processInfo.systemUptime * 1000)) \(reason) isLoading=\(loading)"
        rows.append(row)
        UserDefaults.standard.set(Array(rows.suffix(80)), forKey: key)
        NSLog("[push-route] %@", row)
    }
    public static var rows: [String] { UserDefaults.standard.stringArray(forKey: key) ?? [] }
}

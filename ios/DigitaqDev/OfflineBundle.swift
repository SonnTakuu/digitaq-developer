// Bundled frontend handler comes from DigitaqShellKit; this App only adds the native-controls demo page.
import Foundation
import WebKit
import DigitaqNativeKit

/// Offline fallback: `web/` in the app bundle is the frontend build copied in at build time
/// (Run Script phase `scripts/copy-web.sh`, from `frontend/serve` of this repository).
/// Requests on the offline scheme stay in the bundle; `/api/*` still answers 503.
final class OfflineBundle: BundledWebHandler {
    static let shared = OfflineBundle()
    static let scheme = "nweb-offline"

    // Use the configured app-bound host with our local scheme, not HTTPS.
    static var entryURL: URL? {
        ShellConfig.host.flatMap { URL(string: "\(scheme)://\($0)/") }
    }

    static func isOrigin(scheme: String, host: String, port: Int?) -> Bool {
        scheme == Self.scheme && host == ShellConfig.host && port == nil
    }

    private init() { super.init(scheme: Self.scheme) }

    override func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let host = url.host,
              Self.isOrigin(scheme: url.scheme ?? "", host: host, port: url.port) else { return fail(task) }
        #if DEBUG
        if url.path == NativeChromeDemo.path {
            return respond(task, url: url, status: 200, mime: "text/html", data: Data(NativeChromeDemo.html.utf8))
        }
        #endif
        super.webView(webView, start: task)
    }
}

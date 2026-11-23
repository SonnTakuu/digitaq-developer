// Bundled frontend handler comes from DigitaqShellKit; this App only adds the native-controls demo page.
import Foundation
import WebKit
import DigitaqShellKit

/// Offline fallback: `web/` in the app bundle is the frontend build copied in at build time
/// (Run Script phase `scripts/copy-web.sh`, from `frontend/serve` of this repository).
/// Without network it is opened as `nweb-offline://app/`; `/api/*` always answers 503 `{"error":"offline"}`.
final class OfflineBundle: BundledWebHandler {
    static let shared = OfflineBundle()
    static let scheme = "nweb-offline"

    private init() { super.init(scheme: Self.scheme) }

    override func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        // nweb-offline://chrome-demo/: debug page for the native-controls bridge (contract 31)
        if let url = task.request.url, url.host == NativeChromeDemo.host {
            return respond(task, url: url, status: 200, mime: "text/html", data: Data(NativeChromeDemo.html.utf8))
        }
        super.webView(webView, start: task)
    }
}

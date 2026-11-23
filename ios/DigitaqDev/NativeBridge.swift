import DigitaqShellKit
// Copied from NWEB ios/NWEBApp/NWEBApp/NativeBridge.swift @ d277900 ("ios: build number 5").
// Trimmed for Digitaq Developer: only ping / native.info / debug.menu / chrome.* / diag.dump / push.*.
// The NWEB photo, backup, video, player, offline-set, health and intent messages are not part of this app:
// their capabilities are never reported in NWEB_NATIVE.caps and the messages answer "unsupported".
// To be replaced by the shared Swift package.
import UIKit
import WebKit

/// Single entry point of the JS bridge.
///
/// Page → native: `window.webkit.messageHandlers.nweb.postMessage({type, id, payload})` (object or JSON string)
/// Native → page: `window.__nwebNativeReply(id, result)`, result = `{ok:true, data}` or `{ok:false, error}`
/// Native events: `window.dispatchEvent(new CustomEvent('nwebnative', {detail:{type, payload}}))`
///
/// The shell injects a helper at document start (the page may implement `__nwebNativeReply` itself instead):
/// `window.NWEB_NATIVE_CALL(type, payload) -> Promise`
final class NativeBridge: NSObject, WKScriptMessageHandler {
    static let handlerName = "nweb"

    /// Installs the default implementation only when the page has no `__nwebNativeReply` of its own.
    static let helperScript = ScriptMessage.helperScript

    /// Message families of the NWEB shell that this app does not have.
    static let unsupportedPrefixes = ["backup.", "photoai.", "phoneSync.", "localPhotos.", "photos.", "places.",
                                      "player.", "video.", "offline.", "health.", "candidates.", "notifications.",
                                      "intent.", "channel.", "audio.", "haptic"]

    private weak var host: WebViewController?

    init(host: WebViewController) {
        self.host = host
        super.init()
    }

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let host, let message = ScriptMessage(message, isAppOrigin: { ShellConfig.isAppOrigin(scheme: $0, host: $1, port: $2) }) else { return }
        let origin = message.origin, port = message.port
        let type = message.type, id = message.id, payload = message.payload

        func reply(_ data: Any) { send(id, ["ok": true, "data": data]) }
        func fail(_ error: String) { send(id, ["ok": false, "error": error]) }

        switch type {
        case "ping":
            reply(["pong": true, "shell": ShellConfig.shellVersion])
        case "native.info":
            reply(host.nativeInfo())
        case "debug.menu":
            reply([:] as [String: Any])
            host.showDebugMenu()
        // Native system controls (contract 31): the page declares back / close, round buttons and a tab bar; the shell draws them.
        // `-NWEBNativeChrome 0` behaves as if the capability did not exist.
        case "chrome.set":
            guard NativeChrome.enabled else { return fail("unknown_type") }
            reply(host.chrome.set(payload))
        case "chrome.clear":
            guard NativeChrome.enabled else { return fail("unknown_type") }
            reply(host.chrome.clear())
        case "diag.dump":
            host.dumpDiag(reason: "bridge") { reply($0) }
        default:
            // Native push (APNs): push.*. The bundled offline page has no session, so it may not touch push.
            if type.hasPrefix("push.") {
                guard origin.protocol != OfflineBundle.scheme else { return fail("untrusted_page") }
                _ = PushBridge.handle(type: type, payload: payload, reply: { reply($0) }, fail: { fail($0) })
                return
            }
            if Self.unsupportedPrefixes.contains(where: { type.hasPrefix($0) }) { return fail("unsupported") }
            fail("unknown_type")
        }
    }

    private func send(_ id: Any?, _ result: [String: Any]) {
        guard let id, let host else { return }
        host.webView.evaluateJavaScript(ScriptMessage.replyScript(id: id, result: result), completionHandler: nil)
    }
}

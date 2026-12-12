import DigitaqNativeKit
// Copied from NWEB ios/NWEBApp/NWEBApp/NativeBridge.swift @ d277900 ("ios: build number 5").
// Trimmed for Digitaq Developer: only ping / native.info / chrome.* / push.* (plus diagnostics in Debug).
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
        guard let host, let message = ScriptMessage(message, isAppOrigin: { scheme, host, port in
            OfflineBundle.isOrigin(scheme: scheme, host: host, port: port) || ShellConfig.isAppOrigin(scheme: scheme, host: host, port: port)
        }) else { return }
        let origin = message.origin
        let type = message.type, id = message.id, payload = message.payload

        func reply(_ data: Any) { send(id, ["ok": true, "data": data]) }
        func fail(_ error: String) { send(id, ["ok": false, "error": error]) }

        switch type {
        case "ping":
            reply(["pong": true, "shell": ShellConfig.shellVersion])
        case "native.info":
            reply(host.nativeInfo())
        // T-364 原生聊天桥（2.6）：网页→原生 chat.open、chat.mode.set。网页没有会话时（内置离线页）不接。
        case "chat.open":
            guard origin.protocol != OfflineBundle.scheme else { return fail("untrusted_page") }
            guard NativeChat.shared.enabled else { return fail("chat_web") }
            NativeChat.shared.open(conv: payload["conv"] as? String, seq: payload["seq"] as? Int,
                                   draft: payload["draft"] as? String, file: payload["file"] as? String)
            reply(["ok": true])
        case "chat.mode.set":
            guard origin.protocol != OfflineBundle.scheme, let on = payload["native"] as? Bool else { return fail("untrusted_page") }
            reply(["ok": true])
            NativeChat.shared.setEnabled(on)
        case "selection.actions":
            // T-434: the page says which actions apply to the text selected right now; they go into the system selection menu.
            guard origin.protocol != OfflineBundle.scheme else { return fail("untrusted_page") }
            let items = (payload["items"] as? [[String: Any]] ?? []).compactMap { d -> SelectionMenuWebView.Item? in
                guard let id = d["id"] as? String, let title = d["title"] as? String, !id.isEmpty, !title.isEmpty else { return nil }
                return .init(id: id, title: title)
            }
            host.container.selectionMenu?.setSelectionItems(Array(items.prefix(4)))
            reply(["count": items.count])
        case "plan.open":
            // T-494：方案卡上点「打开方案页」：内置 Safari 打开，上面挂边看边说的竖录音键，说的话挂在这张卡上。
            guard origin.protocol != OfflineBundle.scheme, PushOpen.sameOrigin(host.webView.url, ShellConfig.serverOrigin),
                  let s = payload["url"] as? String, let u = URL(string: s), let card = payload["card"] as? String else { return fail("bad_request") }
            guard InAppBrowser.openPlan(u, card: card, from: host) else { return fail("unavailable") }
            reply(["opened": true])
        case "voice.entry":
            guard origin.protocol != OfflineBundle.scheme, let conv = payload["conv"] as? String, let nonce = payload["entry"] as? String else { return fail("untrusted_page") }
            let generation = host.documentGeneration
            Task { @MainActor in
                let data = await T114PhoneVoice.shared.handoff(conv: conv, nonce: nonce)
                guard host.documentGeneration == generation, PushOpen.sameOrigin(host.webView.url, ShellConfig.serverOrigin) else { return }
                reply(data)
            }
        #if DEBUG
        case "debug.menu":
            reply([:] as [String: Any])
            host.showDebugMenu()
        case "diag.dump":
            host.dumpDiag(reason: "bridge") { reply($0) }
        #endif
        // Native system controls (contract 31): the page declares back / close, round buttons and a tab bar; the shell draws them.
        // `-NWEBNativeChrome 0` behaves as if the capability did not exist.
        case "chrome.set":
            guard NativeChrome.enabled else { return fail("unknown_type") }
            reply(host.chrome.set(payload))
        case "chrome.clear":
            guard NativeChrome.enabled else { return fail("unknown_type") }
            reply(host.chrome.clear())
        case _ where type.hasPrefix("idea."):
            // T-275: 记灵感 (native capture sheet, the offline queue, the lock screen choice). Not from the bundled offline page's
            // origin check alone: the offline page may open the capture sheet and queue, which is the point of it.
            switch IdeaHost.shared.bridge(type, payload) {
            case .success(let data): reply(data)
            case .failure(let why): fail(why)
            }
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

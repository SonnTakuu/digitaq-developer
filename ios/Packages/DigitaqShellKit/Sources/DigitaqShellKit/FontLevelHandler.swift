// DigitaqShellKit: the page's font level (`nwebFontLevel`) → FontScale.
import WebKit

/// 网页发来的档位，只收主框架、宿主认可的页面（`isAllowed(scheme, host, port)`，同 ScriptMessage）。
/// 宿主注册：`ucc.add(FontLevelHandler(isAllowed: …), name: FontScale.handlerName)`。
public final class FontLevelHandler: NSObject, WKScriptMessageHandler {
    private let isAllowed: (String, String, Int?) -> Bool

    public init(isAllowed: @escaping (String, String, Int?) -> Bool) {
        self.isAllowed = isAllowed
        super.init()
    }

    public func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        let o = message.frameInfo.securityOrigin
        guard isAllowed(o.protocol, o.host, o.port == 0 ? nil : o.port) else { return }
        var body = message.body
        if let s = body as? String, let d = s.data(using: .utf8), let j = try? JSONSerialization.jsonObject(with: d) { body = j }
        guard let n = (body as? [String: Any])?["level"] as? NSNumber else { return }
        FontScale.level = n.intValue
    }
}

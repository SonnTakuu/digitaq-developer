import DigitaqNativeKit
import SwiftUI
import WebKit

/// A handoff is not a send. Keep the payload in memory, outside routing URLs / logs.
struct WatchChatContinuation: Identifiable {
    static let type = "life.digitaq.developer.chat.continue"
    let id = UUID()
    let conv: String, message: String, seq: Int, file: String?, draft: String?
    @MainActor init?(_ activity: NSUserActivity) {
        guard activity.activityType == Self.type, let p = activity.userInfo,
              let origin = p["origin"] as? String, let url = URL(string: origin), PushOpen.sameOrigin(url, ShellConfig.serverOrigin),
              let conv = p["conv"] as? String, Self.valid(conv), let message = p["message"] as? String, Self.valid(message),
              let seq = p["seq"] as? Int, seq > 0 else { return nil }
        let file = p["file"] as? String, draft = p["draft"] as? String
        guard (file == nil) != (draft == nil), file.map(Self.valid) ?? true, (draft?.utf8.count ?? 0) <= 64000 else { return nil }
        self.conv = conv; self.message = message; self.seq = seq; self.file = file; self.draft = draft
    }
    private static func valid(_ id: String) -> Bool {
        !id.isEmpty && id.utf8.count <= 128 && id.utf8.allSatisfy { (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95 }
    }
}

@MainActor final class WatchChatReceiver: ObservableObject {
    weak var host: WebViewController?
    @Published var target: WatchChatContinuation?
    func open(_ t: WatchChatContinuation) async -> Bool {
        // T-364：原生聊天开着时接力交原生，草稿或附件交给输入条；退回网页模式走下面的网页接续。
        if NativeChat.shared.enabled {
            NativeChat.shared.open(conv: t.conv, seq: t.seq, draft: t.draft, file: t.file)
            return true
        }
        guard let web = host?.webView, PushOpen.sameOrigin(web.url, ShellConfig.serverOrigin) else { return false }
        var payload: [String: Any] = ["conv": t.conv, "message": t.message, "seq": t.seq]
        if let file = t.file { payload["file"] = file } else { payload["draft"] = t.draft ?? "" }
        let result = try? await web.callAsyncJavaScript("return location.origin === new URL(origin).origin && !!window.NWEB_WATCH_CONTINUE && await window.NWEB_WATCH_CONTINUE(target)", arguments: ["origin": ShellConfig.serverOrigin.absoluteString, "target": payload], in: nil, contentWorld: .page)
        return result as? Bool == true
    }
}

struct WatchChatReceipt: View {
    let receiver: WatchChatReceiver, target: WatchChatContinuation
    @State private var busy = false
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack { Form {
            if let draft = target.draft, !draft.isEmpty { Text(verbatim: draft).textSelection(.enabled) }
            Text(BoardWords.t("接续只打开原消息，不会发送。", "元のメッセージを開くだけで、送信はしません。", "Open the original message. Nothing is sent."))
            Button(BoardWords.t("打开原消息", "元のメッセージを開く", "Open original message")) { busy = true; Task {
                let opened = await receiver.open(target); busy = false
                if opened { dismiss() } else { failed = true }
            } }.disabled(busy)
            if failed { Text(BoardWords.t("无法接续。请检查登录、网页版和原消息，保留手机上已有的草稿。", "続行できません。ログイン、Web版、元のメッセージを確認してください。既存の下書きは保持されます。", "Cannot continue. Check sign-in, web version and original message. Existing drafts are preserved.")) }
        }.navigationTitle(BoardWords.t("来自 Apple Watch", "Apple Watchから", "From Apple Watch")) }
    }
}

// T-088: what happens when a notification button is pressed (on iPhone or on Apple Watch).
// Answer buttons and the typed reply run in the background with the existing endpoints:
//   answer → POST /api/collab/cards/:id/reply   reply → POST /api/chat/conversations/:conv/messages
// A failure posts a local notification so it is not lost silently.
import DigitaqNativeKit
import Foundation
import UserNotifications

@MainActor
enum NotificationActions {
    /// Launch: register the static 「回复」 category, keeping the per-card ones the extension added.
    static func registerCategories() {
        // 用 async 版：回调式的完成块在后台队列执行，却写在主线程隔离的类型里。
        Task {
            let center = UNUserNotificationCenter.current()
            let existing = await center.notificationCategories()
            center.setNotificationCategories(CardActions.merged(existing, adding: nil))
        }
    }

    /// Returns after the request finished, so the caller can complete the system's handler.
    static func handle(actionId: String, text: String?, info: [AnyHashable: Any]) async {
        if actionId == CardActions.replyAction || actionId.hasSuffix(":r") {
            await reply(text: text, info: info)
            return
        }
        guard let card = CardActions.card(info), let act = card.acts.first(where: { $0.id == actionId }) else {
            NSLog("[DD actions] unknown action %@", actionId)
            return
        }
        if act.open {
            PushCenter.shared.handleOpen(PushRules.eventPayload(info), via: "action-open")
            return
        }
        var body: [String: Any] = ["clientId": clientId(), "rev": card.rev, "ok": act.ok ?? true]
        if let c = act.choice { body["choice"] = c }
        let note = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !note.isEmpty { body["text"] = String(note.prefix(600)) }
        if act.ok == false && note.isEmpty {
            await notifyFailure(act.title, BoardWords.t("没写原因，没有发出", "理由が空なので送信していません", "No reason given, not sent"), info)
            return
        }
        let path = "/api/collab/cards/\(card.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? card.id)/reply"
        switch await BoardAPI.post(path, body) {
        case .success: NSLog("[DD actions] answered %@ via %@", card.id, actionId)
        case .failure(let f):
            NSLog("[DD actions] answer %@ failed %ld", card.id, f.status)
            await notifyFailure(act.title, f.message, info)
        }
    }

    private static func reply(text: String?, info: [AnyHashable: Any]) async {
        let t = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !t.isEmpty else { return }
        guard let r = info["reply"] as? [String: Any], let conv = r["conv"] as? String, !conv.isEmpty, conv.count <= 64 else {
            await notifyFailure(BoardWords.t("回复", "返信", "Reply"), BoardWords.t("不知道发到哪个会话", "送信先が不明です", "No conversation to send to"), info)
            return
        }
        var body: [String: Any] = ["clientId": clientId(), "kind": "text", "text": String(t.prefix(4000))]
        if let ref = r["ref"] as? [String: Any] { body["collabRef"] = ref }
        let path = "/api/chat/conversations/\(conv.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? conv)/messages"
        switch await BoardAPI.post(path, body) {
        case .success: NSLog("[DD actions] reply sent to chat")
        case .failure(let f):
            NSLog("[DD actions] reply failed %ld", f.status)
            await notifyFailure(BoardWords.t("回复", "返信", "Reply"), f.message, info)
        }
    }

    private static func clientId() -> String { "watch-" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() }

    /// 「没送到」通知：说清哪个按钮、为什么；点开回到原来那张卡。
    private static func notifyFailure(_ what: String, _ why: String, _ info: [AnyHashable: Any]) async {
        let c = UNMutableNotificationContent()
        c.title = BoardWords.t("没能送到看板", "ボードに届きませんでした", "Didn't reach the board")
        c.body = BoardWords.t("「\(what)」没有生效：\(why)。点这里打开看板看看。", "「\(what)」は反映されていません：\(why)。タップしてボードを確認してください。",
                              "“\(what)” did not go through: \(why). Tap to check the board.")
        c.sound = .default
        var u: [String: Any] = ["kind": "action.failed"]
        if let url = PushRules.safePath(info["url"]) { u["url"] = url }
        c.userInfo = u
        let req = UNNotificationRequest(identifier: "dd.failed." + UUID().uuidString, content: c, trigger: nil)
        try? await UNUserNotificationCenter.current().add(req)
    }
}

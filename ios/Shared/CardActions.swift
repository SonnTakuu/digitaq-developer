// T-088: notification buttons for a board card. Used by the notification service extension
// (registers a category per card before the notification is shown) and by the app (reads which
// button was pressed). The server decides the buttons: modules/board/server/collab/push-actions.mjs.
import Foundation
import UserNotifications

/// Apple：手表通知长看最多显示 4 个自定义按钮；Series 9 起捏两下触发第一个非破坏性按钮；
/// 动作 identifier 必须在所有类别里唯一；类别要先登记，系统按通知里的 `aps.category` 找按钮。
/// 所以每张卡一个类别 `dd.card.<卡号>.<rev>`，按钮 id 由服务端给成 `<卡号>:<序号>`（回复是 `<卡号>:r`）。
enum CardActions {
    /// 启动时就登记的类别：只有「回复」。多张卡合并的通知、扩展没来得及改类别时用它。
    static let replyCategory = "dd.reply"
    static let replyAction = "dd.reply"
    static let cardPrefix = "dd.card."
    static let keepCards = 24

    struct Act {
        let id: String
        let title: String
        let ok: Bool?
        let choice: String?
        let input: Bool
        let placeholder: String?
        let open: Bool
    }

    struct Card {
        let id: String
        let rev: Int
        let acts: [Act]
        var category: String { "\(CardActions.cardPrefix)\(id).\(rev)" }
    }

    static func card(_ info: [AnyHashable: Any]) -> Card? {
        guard let c = info["card"] as? [String: Any], let id = c["id"] as? String, id.count <= 32,
              let rev = (c["rev"] as? NSNumber)?.intValue, let list = c["acts"] as? [[String: Any]] else { return nil }
        let acts: [Act] = list.prefix(4).compactMap { a in
            guard let aid = a["id"] as? String, aid.hasPrefix(id + ":"), let t = a["t"] as? String, !t.isEmpty else { return nil }
            return Act(id: aid, title: String(t.prefix(40)), ok: a["ok"] as? Bool, choice: a["choice"] as? String,
                       input: (a["input"] as? Bool) == true, placeholder: a["ph"] as? String, open: (a["open"] as? Bool) == true)
        }
        return acts.isEmpty ? nil : Card(id: id, rev: rev, acts: acts)
    }

    static func replyCategoryObject() -> UNNotificationCategory {
        let reply = UNTextInputNotificationAction(identifier: replyAction, title: BoardWords.t("回复", "返信", "Reply"), options: [],
                                                  icon: UNNotificationActionIcon(systemImageName: "arrowshape.turn.up.left"),
                                                  textInputButtonTitle: BoardWords.t("发送", "送信", "Send"),
                                                  textInputPlaceholder: BoardWords.t("说给 PM…", "PM に…", "To the PM…"))
        return UNNotificationCategory(identifier: replyCategory, actions: [reply], intentIdentifiers: [], options: [])
    }

    static func category(_ card: Card) -> UNNotificationCategory {
        let actions: [UNNotificationAction] = card.acts.map { a in
            if a.open {
                return UNNotificationAction(identifier: a.id, title: a.title, options: [.foreground],
                                            icon: UNNotificationActionIcon(systemImageName: "rectangle.stack"))
            }
            if a.input {
                let icon = a.id.hasSuffix(":r") ? "arrowshape.turn.up.left" : "pencil"
                return UNTextInputNotificationAction(identifier: a.id, title: a.title, options: [],
                                                     icon: UNNotificationActionIcon(systemImageName: icon),
                                                     textInputButtonTitle: BoardWords.t("发送", "送信", "Send"),
                                                     textInputPlaceholder: a.placeholder ?? "")
            }
            // 回答按钮在后台处理、不打开 App；不标 destructive，第一个就是捏两下会触发的推荐项。
            return UNNotificationAction(identifier: a.id, title: a.title, options: [],
                                        icon: a.choice == nil ? UNNotificationActionIcon(systemImageName: "checkmark") : nil)
        }
        return UNNotificationCategory(identifier: card.category, actions: actions, intentIdentifiers: [], options: [])
    }

    /// 已登记的类别加上新的一张卡：保留「回复」类别和卡号最大的若干张，其余去掉（登记是整体替换）。
    static func merged(_ existing: Set<UNNotificationCategory>, adding: UNNotificationCategory?) -> Set<UNNotificationCategory> {
        func num(_ c: UNNotificationCategory) -> Int {
            let rest = c.identifier.dropFirst(cardPrefix.count)
            return Int(rest.drop(while: { !$0.isNumber }).prefix(while: { $0.isNumber })) ?? 0
        }
        var cards = existing.filter { $0.identifier.hasPrefix(cardPrefix) && $0.identifier != adding?.identifier }
        if let adding { cards.insert(adding) }
        let kept = cards.sorted { num($0) > num($1) }.prefix(keepCards)
        return Set(kept).union([replyCategoryObject()])
    }
}

import SwiftUI

struct ThreadStamp: View {
    let item: ChatItem, original: Bool, newlyHeard: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(original ? Words.t("原消息", "元のメッセージ", "Original") : item.basic.kind == "system" ? Words.t("系统", "システム", "System") : item.basic.mine ? Words.t("我", "自分", "Me") : Words.t("对方", "相手", "Sender"))
            if let raw = item.createdAt {
                if let text = ThreadStampText.text(raw, today: Words.t("今天", "今日", "Today")) { Text(text) }
                else { Text(raw) }
            }
            if item.basic.mine, item.status == "read" { Text(Words.t("已读", "既読", "Read")) }
            else if item.basic.mine, item.status == "delivered" { Text(Words.t("已送达", "配信済み", "Delivered")) }
            if !item.basic.recalled, !item.basic.mine, !newlyHeard, item.heard?.heard == false { Text(Words.t("语音未听", "未再生", "Unplayed voice")) }
            if !item.basic.recalled, item.basic.mine, item.heard?.playedByPeer == true { Text(Words.t("对方已听", "相手が再生済み", "Played by recipient")) }
        }.font(.caption2).foregroundStyle(.secondary)
    }
}

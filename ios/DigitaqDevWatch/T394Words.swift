// T-394: 手表打磨五条用到的词（中日英三语，跟随系统语言，和 Words 同一写法）。
import Foundation

extension Words {
    static var sending: String { t("发送中", "送信中", "Sending") }
    static var readBy: String { t("已读", "既読", "Read") }
    static var pmReplying: String { t("PM 正在回复", "PM が返信中", "PM is replying") }
    static var replyLater: String { t("PM 回复后会推送通知", "PM が返信したら通知します", "You'll get a notification when the PM replies") }
    static var pmJustNow: String { t("PM · 刚刚", "PM · たった今", "PM · just now") }
    static var speaking: String { t("正在朗读", "読み上げ中", "Speaking") }
    static var spoken: String { t("已朗读", "読み上げ済み", "Spoken") }
    static var speak: String { t("朗读", "読み上げ", "Read aloud") }
    static var stopSpeak: String { t("停止朗读", "読み上げを停止", "Stop reading") }
    static var autoSpeak: String { t("自动朗读回复", "返信を自動で読み上げ", "Read replies aloud") }
    static var byRecommend: String { t("按推荐答", "推奨で回答", "Answer as recommended") }
    static var perItem: String { t("逐项改", "項目ごとに変更", "Change items") }
    static var seeDetail: String { t("看详情", "詳細を見る", "Details") }
    static var hideDetail: String { t("收起详情", "詳細を閉じる", "Hide details") }
    static var nextCard: String { t("下一张", "次のカード", "Next card") }
    static var pinchAnswer: String { t("捏两下 = 按推荐答", "ダブルタップ = 推奨で回答", "Double tap = answer as recommended") }
    static var pinchSend: String { t("捏两下 = 发送", "ダブルタップ = 送信", "Double tap = send") }
    static var recent: String { t("最近对话", "最近の会話", "Recent chats") }
    static var noRecent: String { t("暂无对话", "会話はありません", "No conversations yet") }
    static var pmChat: String { t("PM 对话", "PM との会話", "PM chat") }
    static var voiceMsg: String { t("语音", "音声", "Voice message") }
    static var me: String { t("我：", "自分：", "Me: ") }
    static func staleAt(_ time: String) -> String { t("\(time) 的内容", "\(time) の内容", "As of \(time)") }
    static func recommendLine(yes: String, no: String) -> String {
        [yes.isEmpty ? nil : t("要 ", "必要 ", "Yes ") + yes, no.isEmpty ? nil : t("不要 ", "不要 ", "No ") + no].compactMap { $0 }.joined(separator: " · ")
    }
}

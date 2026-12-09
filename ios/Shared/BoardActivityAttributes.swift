// T-088: shared by the app (starts the Live Activity, sends its push tokens) and the widget
// extension (draws it). One type in both targets — ActivityKit matches activities by this type.
import ActivityKit
import Foundation

/// 「看板进度」实时活动。服务端推送里的 `attributes-type` 就是这个类型名（modules/board/server/collab/live.mjs）。
struct BoardActivityAttributes: ActivityAttributes {
    /// 推送的 content-state 用系统默认 JSON 解码（Apple 要求不能用自定义编码），所以只放数字和字符串。
    struct ContentState: Codable, Hashable {
        var running: Int      // 在做几件
        var waiting: Int      // 等你几件
        var latest: String    // 最新动了的一张工单：「T-088 制作：…」
        var at: Int           // 服务器生成时间（Unix 秒）
        var cardId: String? = nil // 最新工单有且仅有一张待回复卡时，手表可直达
    }
}

/// 三种界面语言（zh / ja / en）里实时活动和通知用到的几个词，跟随系统首选语言。
enum BoardWords {
    static var lang: String {
        let p = Locale.preferredLanguages.first ?? "zh"
        return p.hasPrefix("ja") ? "ja" : p.hasPrefix("en") ? "en" : "zh"
    }
    static func t(_ zh: String, _ ja: String, _ en: String) -> String {
        switch lang { case "ja": return ja; case "en": return en; default: return zh }
    }
    static var title: String { t("协作看板", "共同ボード", "Team Board") }
    static var waitShort: String { t("等", "待", "Wait") }
    static var runShort: String { t("做", "進", "Run") }
    static var recent: String { t("最近工单", "最近の作業", "Recent Ticket") }
    static var asOf: String { t("截至", "時点", "As of") }
    static var lastSync: String { t("上次同步", "最終同期", "Last Sync") }
    static var unavailable: String { t("等待看板数据", "データを待機中", "Waiting for Board Data") }
    static var idle: String { t("当前没有在办或待处理", "現在、進行中・対応待ちはありません", "Nothing Running or Waiting") }
    static func waitCount(_ n: Int) -> String { t("\(n) 件等你", "\(n) 件があなた待ち", "\(n) Waiting for You") }
    static func runCount(_ n: Int) -> String { t("\(n) 件在做", "\(n) 件進行中", "\(n) In Progress") }
    static var running: String { t("在做", "進行中", "Running") }
    static var waiting: String { t("等你", "あなた待ち", "For you") }
    static var none: String { t("暂无进度", "進捗なし", "No updates yet") }
}

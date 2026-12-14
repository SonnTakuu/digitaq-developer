// 工单窗口的用词：照 Developer 实例的词典（frontend/dict/zh.json 的 cb.* 同一套），不另起名。
import DigitaqChatKit
import DigitaqNativeKit
import Foundation
import UIKit

enum TL {
    static let todo = "要你做什么", see = "看什么、在哪里看", tryIt = "怎么试", reply = "怎么回", more = "还要知道的"
    static let seeUnblock = "在哪里做", tryUnblock = "怎么做"
    static let allTicket = "这张工单的全部情况", now = "现在", msgs = "消息", steps = "步骤进度", allSteps = "看全部步骤"
    static let lanes = "执行线", where_ = "在哪个通道能看到", nowhere = "还没放到任何通道，现在看不到。"
    static let said = "你的原话", notes = "你后来说的", pmLines = "PM 回话", added = "PM 补的"
    static let tryNone = "这张不用试。", expect = "应该看到：", ifNot = "不回会怎样："
    static let pass = "通过", approve = "批准放出", done = "已完成", close = "用上了，结单", fix = "要修改…", needsChanges = "要修改", say = "另说一句…"
    static let fixPlaceholder = "一句话说哪里要改", pick = "就这样回", rec = "PM 推荐", yes = "是", no = "否"
    static let sayPlaceholder = "就这张工单给 PM 留言…", informal = "回复 PM · 由 PM 处理后生效"
    static let closeLabel = "关闭", gone = "这一项已经不在了。", sendLabel = "发给 PM"
    static let answered = "已回复", pmName = "PM"

    static func kind(_ k: String) -> String {
        ["plan": "《方案 卡》", "proto": "《原型设计方案 卡》", "canary": "《测试通道验收卡》", "dev": "《Dev 放出 卡》", "release": "《正式发布 卡》",
         "close": "《结单 卡》", "unblock": "《解除阻塞 卡》"][k] ?? "《\(k) 卡》"
    }
    static func type(_ t: String?) -> String? {
        guard let t else { return nil }
        return ["feature": "新功能", "change": "修改", "bug": "缺陷", "correct": "纠正", "decide": "拿主意", "release": "放出", "rule": "制度"][t] ?? t
    }
    static func group(_ g: String) -> String {
        ["wait": "待处理", "run": "进行中", "queue": "排队中", "done": "已结单", "dropped": "已撤下"][g] ?? g
    }
    static func lane(_ s: String) -> String {
        ["todo": "待做", "doing": "进行中", "review": "评审中", "done": "已完成", "blocked": "阻塞", "dropped": "已撤"][s] ?? s
    }

    /// 六段进度条（网页 CBSEG）：段名与各段包含的步骤。
    static let segments: [(name: String, keys: [String])] = [
        ("方案", ["idea", "ask", "intake", "research", "plan"]), ("原型", ["proto", "trial"]),
        ("制作", ["split", "build", "review", "merge", "toProto"]), ("测试通道", ["toCanary", "canary"]),
        ("Dev", ["integ", "toDev"]), ("用上", ["release", "close"]),
    ]

    static func seg(_ t: TTicket) -> [(name: String, state: KitSegmentBar.Seg)] {
        let keys = t.steps.map(\.key)
        let cur = t.step.flatMap { keys.firstIndex(of: $0) } ?? 0
        return segments.map { s in
            let ix = s.keys.compactMap { keys.firstIndex(of: $0) }
            if ix.isEmpty { return (s.name, .skip) }
            if t.state == "queue" || t.state == "dropped" { return (s.name, .todo) }
            if t.state == "done" || cur > ix.max()! { return (s.name, .done) }
            return (s.name, cur >= ix.min()! ? .current : .todo)
        }
    }

    static let iso: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    static func date(_ s: String?) -> Date? { s.flatMap { iso.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) } }

    /// 「3 分钟」「2 小时」「1 天」。
    static func since(_ s: String?, now: Date = .now) -> String? {
        guard let d = date(s) else { return nil }
        let sec = max(0, Int(now.timeIntervalSince(d)))
        if sec < 60 { return "不到 1 分钟" }
        if sec < 3600 { return "\(sec / 60) 分钟" }
        if sec < 86400 { return "\(sec / 3600) 小时" }
        return "\(sec / 86400) 天"
    }
    static func ago(_ s: String?) -> String { since(s).map { $0 + "前" } ?? "" }

    static func groupTint(_ g: String) -> UIColor {
        switch g { case "wait": DigitaqChatKit.KitColor.orangeInk; case "run": DigitaqChatKit.KitColor.accentInk; case "done": DigitaqChatKit.KitColor.greenInk; case "dropped": DigitaqChatKit.KitColor.redInk; default: DigitaqChatKit.KitColor.ink2Ink }
    }
}

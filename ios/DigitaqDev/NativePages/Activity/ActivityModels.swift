// 动态页与总结页的数据（T-431）：与网页同一批接口——GET /api/collab（项目）、/api/collab/board?project=all（待处理／已处理）、
// /api/collab/feed（动态记录）、/api/digest（总结）。字段照 docs/ACTIVITY-FEED.md、docs/DIGEST.md；缺字段一律容错。
import Foundation

/// 时间：接口给 ISO 字符串或毫秒数，统一成 Date。
struct FlexTime: Decodable, Hashable {
    let date: Date
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let d = try? c.decode(Double.self) { date = Date(timeIntervalSince1970: d > 1e11 ? d / 1000 : d) }
        else if let s = try? c.decode(String.self), let d = FlexTime.parse(s) { date = d }
        else { date = .distantPast }
    }
    static func parse(_ s: String) -> Date? {
        let a = ISO8601DateFormatter(); a.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let b = ISO8601DateFormatter(); b.formatOptions = [.withInternetDateTime]
        return a.date(from: s) ?? b.date(from: s)
    }
}

struct CollabProject: Decodable, Hashable, Identifiable { let id: String; let name: String; let archived: Bool? }
struct CollabBoot: Decodable { let projects: [CollabProject]? }

struct BoardTicket: Decodable { let id: String; let title: String?; let project: String? }
struct CardAnswer: Decodable { let ok: Bool?; let text: String?; let at: FlexTime?; let from: String?; let choice: String? }
struct CardHold: Decodable { let text: String?; let at: FlexTime? }
struct BoardCard: Decodable {
    let id: String; let ticket: String?; let kind: String?; let todo: String?; let state: String?
    let project: String?; let issuedAt: FlexTime?; let answer: CardAnswer?; let hold: CardHold?
}
struct BoardMessage: Decodable {
    let id: String; let kind: String?; let ticket: String?; let project: String?; let text: String?
    let at: FlexTime?; let unread: Bool?; let readAt: FlexTime?
}
struct Board: Decodable { let tickets: [BoardTicket]?; let cards: [BoardCard]?; let messages: [BoardMessage]? }

/// 动态记录里一条卡片事件带的「卡片现在的样子」。
struct FeedCardFull: Decodable {
    struct Ans: Decodable { let ok: Bool?; let text: String? }
    let todo: String?; let ifNot: String?; let rev: Int?; let state: String?; let answer: Ans?
}
struct FeedItem: Decodable, Identifiable, Hashable {
    let id: Int; let at: String; let who: String?; let whoName: String?; let action: String?; let text: String
    let body: String?; let ticket: String?; let card: String?; let idea: String?; let message: String?; let project: String?
    let cardFull: FeedCardFull?
    static func == (a: FeedItem, b: FeedItem) -> Bool { a.id == b.id }
    func hash(into h: inout Hasher) { h.combine(id) }
    var date: Date { FlexTime.parse(at) ?? .distantPast }
}
struct FeedPage: Decodable { let items: [FeedItem]; let more: Bool?; let next: Int? }

struct DigestFact: Decodable, Identifiable { let id: String; let ticket: String?; let cardId: String?; let text: String? }
struct ActivityDigestProject: Decodable, Identifiable {
    let key: String?; let label: String; let groups: [String: [DigestFact]]?
    var id: String { key ?? label }
}
struct ActivityDigestOption: Decodable, Identifiable { let key: String; let label: String; var id: String { key } }
struct ActivityDigestJudgment: Decodable, Identifiable {
    struct Answer: Decodable { let optionKey: String? }
    let msgUid: String; let text: String?; let ticket: String?; let refs: [String]?; let options: [ActivityDigestOption]?; let answer: Answer?
    var id: String { msgUid }
}
struct ActivityDigest: Decodable, Identifiable {
    struct Prose: Decodable { let summary: String?; let items: [String: String]? }
    struct Totals: Decodable { let done: Int?; let advanced: Int?; let linesDoing: Int? }
    let id: String; let from: FlexTime; let to: FlexTime; let seenAt: FlexTime?
    let projects: [ActivityDigestProject]; let prose: Prose?; let totals: Totals?; let judgments: [ActivityDigestJudgment]?
}
struct DigestDays: Decodable { let days: [String] }
struct ActivityDigestHistory: Decodable { let items: [ActivityDigest] }

// MARK: 待处理／已处理（照网页 fdnList：14 天内）

struct NoticeRow: Identifiable, Hashable {
    let id: String; let ticket: String?; let title: String; let label: String; let text: String
    let at: Date; let isInfo: Bool; let doneAt: Date?; let how: String?
    var isDone: Bool { doneAt != nil }
}

enum Notices {
    /// 《方案 卡》→ 方案卡（与网页 fdnKind 同；叫法照 zh 词典）。
    static func kind(_ k: String?) -> String {
        switch k {
        case "idea": "灵感卡"; case "plan": "方案卡"; case "proto": "原型设计方案卡"; case "canary": "测试通道验收卡"
        case "dev": "Dev放出卡"; case "release": "正式发布卡"; case "close": "结单卡"; case "unblock": "解除阻塞卡"
        case "intake": "收单消息"; case "start": "开工消息"; case "ready": "成品消息"; case "integ": "整合测试消息"
        default: "工单卡片"
        }
    }
    static func rows(board: Board, project: String, now: Date = Date()) -> (todo: [NoticeRow], done: [NoticeRow]) {
        let lim = now.addingTimeInterval(-14 * 86400)
        let titles = Dictionary((board.tickets ?? []).map { ($0.id, $0.title ?? "") }, uniquingKeysWith: { a, _ in a })
        let tproj = Dictionary((board.tickets ?? []).compactMap { t in t.project.map { (t.id, $0) } }, uniquingKeysWith: { a, _ in a })
        func inPj(_ p: String?, _ ticket: String?) -> Bool {
            let q = p ?? ticket.flatMap { tproj[$0] }
            return project == "all" || q == nil || q == project
        }
        var out: [NoticeRow] = []
        for c in board.cards ?? [] where c.state != "withdrawn" && inPj(c.project, c.ticket) {
            let at = c.issuedAt?.date ?? .distantPast
            var doneAt: Date?; var how: String?
            if let a = c.answer, c.state == "answered" {
                doneAt = a.at?.date ?? at
                how = answerHow(a)
            } else if c.state == "held" {
                doneAt = c.hold?.at?.date ?? at
                how = "在对话里回复：「\(c.hold?.text ?? "")」"
            }
            if let d = doneAt, d < lim { continue }
            out.append(NoticeRow(id: "c-\(c.id)", ticket: c.ticket, title: c.ticket.flatMap { titles[$0] }.flatMap { $0.isEmpty ? nil : $0 } ?? c.ticket ?? kind(c.kind),
                                 label: kind(c.kind), text: c.todo ?? "", at: at, isInfo: false, doneAt: doneAt, how: how))
        }
        for m in board.messages ?? [] where inPj(m.project, m.ticket) {
            let at = m.at?.date ?? .distantPast
            var doneAt: Date?
            if m.unread != true { guard let r = m.readAt?.date, r >= lim else { continue }; doneAt = r }
            out.append(NoticeRow(id: "m-\(m.id)", ticket: m.ticket, title: m.ticket.flatMap { titles[$0] }.flatMap { $0.isEmpty ? nil : $0 } ?? m.ticket ?? "结果通知",
                                 label: "结果通知", text: m.text ?? "", at: at, isInfo: true, doneAt: doneAt, how: doneAt == nil ? nil : "已打开查看"))
        }
        return (out.filter { !$0.isDone }.sorted { $0.at > $1.at }, out.filter(\.isDone).sorted { $0.doneAt! > $1.doneAt! })
    }
    static func answerHow(_ a: CardAnswer) -> String {
        let x = a.text ?? ""
        let h = a.ok == false ? "退回：「\(x)」" : (a.choice != nil ? "选了「\(x)」" : "点了「\(x.isEmpty ? "通过" : x)」")
        guard let f = a.from else { return h }
        let w = ["board": "在卡片上", "chat": "在对话里", "watch": "在手表上", "notice": "在系统通知上"][f] ?? ""
        return w + h
    }
}

enum Fmt {
    static let tokyo = TimeZone(identifier: "Asia/Tokyo")!
    static var cal: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = tokyo; return c }
    static func hm(_ d: Date) -> String {
        let f = DateFormatter(); f.timeZone = tokyo; f.locale = Locale(identifier: "en_GB"); f.dateFormat = "HH:mm"; return f.string(from: d)
    }
    static func md(_ d: Date) -> String {
        let f = DateFormatter(); f.timeZone = tokyo; f.locale = Locale(identifier: "zh_CN"); f.dateFormat = "M/d"; return f.string(from: d)
    }
    /// 网页 fdnWhen：今天 12:30／昨天 12:30／7/3 12:30
    static func when(_ d: Date) -> String {
        let c = cal
        let p = c.isDateInToday(d) ? "今天 " : c.isDateInYesterday(d) ? "昨天 " : md(d) + " "
        return p + hm(d)
    }
    /// 网页 dgHm：今天只留时间，否则 月/日 时间
    static func dg(_ d: Date) -> String { cal.isDateInToday(d) ? hm(d) : md(d) + " " + hm(d) }
    static func dayName(_ d: Date) -> String {
        let f = DateFormatter(); f.timeZone = tokyo; f.locale = Locale(identifier: "zh_CN"); f.dateFormat = "M月d日 EEE"
        let s = f.string(from: d); let c = cal
        return c.isDateInToday(d) ? "今天 · " + s : c.isDateInYesterday(d) ? "昨天 · " + s : s
    }
    /// 号码里的连字符换成不换行连字符（网页 fdNb）
    static func nb(_ s: String) -> String {
        s.replacingOccurrences(of: #"([A-Z])-(\d)"#, with: "$1\u{2011}$2", options: .regularExpression)
    }
}

// 看板首页的数据（T-431）：读网页同一份接口 /api/collab/board、/api/collab、/api/collab/tickets/:id。
// 字段名照后端回包；只解出这页用到的，缺的都当空，后端加字段不会读坏。
import DigitaqNativeKit
import Foundation

struct BoardReply: Decodable, Sendable {
    var tickets: [BTicket] = []
    var droppedTickets: [BTicket] = []
    var cards: [BCard] = []
    var version: Int?
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        tickets = (try? c.decode([BTicket].self, forKey: .tickets)) ?? []
        droppedTickets = (try? c.decode([BTicket].self, forKey: .droppedTickets)) ?? []
        cards = (try? c.decode([BCard].self, forKey: .cards)) ?? []
        version = try? c.decode(Int.self, forKey: .version)
    }
    enum K: String, CodingKey { case tickets, droppedTickets, cards, version }
}

/// /api/collab：项目列表、步骤名、PM 的名字。
struct BootReply: Decodable, Sendable {
    struct Project: Decodable, Sendable, Identifiable, Hashable { var id: String; var name: String; var archived: Bool? }
    struct Workflow: Decodable, Sendable { struct Step: Decodable, Sendable { var key: String; var name: String? }; var steps: [Step]? }
    var projects: [Project] = []
    var workflow: Workflow?
    var pmName: String?
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        projects = ((try? c.decode([Project].self, forKey: .projects)) ?? []).filter { $0.archived != true }
        workflow = try? c.decode(Workflow.self, forKey: .workflow)
        pmName = try? c.decode(String.self, forKey: .pmName)
    }
    enum K: String, CodingKey { case projects, workflow, pmName }
}

struct BStep: Decodable, Sendable, Hashable {
    var key: String
    var name: String?
    var state: String?
    var owners: [String]?
}

struct BLane: Decodable, Sendable, Hashable {
    var id: String?
    var title: String?
    var state: String?
    var note: String?
    var pause: Bool?
    var heartbeatAt: String?
    var changedAt: String?
    var startedAt: String?
}

struct BMessage: Decodable, Sendable, Hashable, Identifiable {
    var id: String
    var kind: String?
    var text: String?
    var at: String?
    var unread: Bool?
}

struct BWaiting: Decodable, Sendable, Hashable { var who: String?; var note: String?; var since: String? }

struct BAsk: Decodable, Sendable, Hashable { var n: Int?; var text: String?; var state: String? }

struct BTicket: Decodable, Sendable, Hashable, Identifiable {
    var id: String
    var project: String?
    var title: String?
    var type: String?
    var column: String?
    var state: String?
    var step: String?
    var stepSince: String?
    var steps: [BStep]?
    var waitingOn: BWaiting?
    var blocked: Bool?
    var unread: Int?
    var lastMessage: BMessage?
    var lanes: [BLane]?
    var priority: String?
    var closedAt: String?
    var updatedAt: String?
    var laneChangedAt: String?
    var understanding: String?
    var said: [String]?
    var added: [String]?
    var asks: [BAsk]?
    var nextNote: String?
    var release: String?
}

struct BCard: Decodable, Sendable, Hashable, Identifiable {
    var id: String
    var ticket: String?
    var kind: String?
    var state: String?
    var todo: String?
    var issuedAt: String?
}

struct TicketDetailReply: Decodable, Sendable {
    var ticket: BTicket
    var cards: [BCard] = []
    var messages: [BMessage] = []
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        ticket = try c.decode(BTicket.self, forKey: .ticket)
        cards = (try? c.decode([BCard].self, forKey: .cards)) ?? []
        messages = (try? c.decode([BMessage].self, forKey: .messages)) ?? []
    }
    enum K: String, CodingKey { case ticket, cards, messages }
}

/// 一次读全：看板＋基本信息。
struct BoardData: Sendable {
    var board: BoardReply
    var boot: BootReply

    static func load(_ api: PageAPI) async throws -> BoardData {
        async let b: BoardReply = api.get("/api/collab/board", query: [URLQueryItem(name: "project", value: "all")])
        async let s: BootReply = api.get("/api/collab")
        return try await BoardData(board: b, boot: s)
    }

    func projectName(_ id: String?) -> String? { boot.projects.first { $0.id == id }?.name }
}

// MARK: 分组与用词（照网页 board-home.js 的 cbColList／cbNow／cbWho，字串取自 dict/zh.json）

enum BGroup: String, CaseIterable, Identifiable, Sendable {
    case wait, run, done
    var id: String { rawValue }
    var title: String { switch self { case .wait: "待处理"; case .run: "进行中"; case .done: "已结单" } }
    var systemImage: String { switch self { case .wait: "hourglass"; case .run: "arrow.triangle.2.circlepath"; case .done: "checkmark.circle" } }
}

enum BTime {
    static let fractional: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    static let plain = ISO8601DateFormatter()
    static func date(_ s: String?) -> Date? { s.flatMap { fractional.date(from: $0) ?? plain.date(from: $0) } }

    /// 网页 pjSince／pjAgo 的写法：刚刚、N 分钟、N 小时、N 天。
    static func span(_ s: String?, now: Date = .now) -> String? {
        guard let d = date(s) else { return nil }
        let sec = max(0, now.timeIntervalSince(d))
        if sec < 60 { return "刚刚" }
        if sec < 3600 { return "\(Int(sec / 60)) 分钟" }
        if sec < 86400 { return "\(Int(sec / 3600)) 小时" }
        return "\(Int(sec / 86400)) 天"
    }

    static func monthDay(_ s: String?) -> String? {
        guard let d = date(s) else { return nil }
        let c = Calendar.current.dateComponents([.month, .day], from: d)
        return "\(c.month ?? 0)-\(String(format: "%02d", c.day ?? 0))"
    }
}

extension BTicket {
    var group: BGroup {
        switch column ?? state ?? "run" {
        case "wait": .wait
        case "done": .done
        default: .run   // run 和 queue（排队的在「进行中」下面）
        }
    }
    var isQueued: Bool { (column ?? state) == "queue" }
    var isDoing: Bool { group != .done && (lanes ?? []).contains { $0.isFresh } }
    var recent: Date { [BTime.date(laneChangedAt), BTime.date(updatedAt)].compactMap { $0 }.max() ?? .distantPast }

    var typeName: String? {
        switch type {
        case "feature": "Feature"
        case "bug": "Bug"
        case "change", "correct": "Task"
        case "decide": "Decision"
        case "release": "Release"
        case "rule": "Policy"
        default: nil
        }
    }

    /// 六段进度（网页 CBSEG）：方案、原型、制作、测试通道、Dev、用上。
    var segments: [KitSegmentBar.Segment] {
        let groups: [[String]] = [["idea", "ask", "intake", "research", "plan"], ["proto", "trial"], ["split", "build", "review", "merge", "toProto"],
                                  ["toCanary", "canary"], ["integ", "toDev"], ["release", "close"]]
        let flow = steps ?? []
        if isQueued { return Array(repeating: .todo, count: 6) }
        return groups.map { keys in
            let part = flow.filter { keys.contains($0.key) && $0.state != "skipped" }
            if part.isEmpty { return .skip }
            if group == .done || part.allSatisfy({ $0.state == "done" }) { return .done }
            if part.contains(where: { $0.state == "cur" || $0.state == "done" }) { return .current }
            return .todo
        }
    }

    var segmentsDone: Int { segments.filter { $0 == .done }.count }
}

extension BLane {
    /// 网页 cbFresh：执行中且 12 分钟内有动静。
    var isFresh: Bool {
        guard state == "doing" else { return false }
        let beat = [BTime.date(heartbeatAt), BTime.date(startedAt), BTime.date(changedAt)].compactMap { $0 }.first
        return beat.map { Date.now.timeIntervalSince($0) <= 12 * 60 } ?? false
    }
    var stateName: String {
        switch state {
        case "doing": isFresh ? "执行中" : "进度暂未更新"
        case "done": "已完成"
        case "blocked": "阻塞"
        case "review": "审阅中"
        case "dropped": "已撤下"
        default: "待开始"
        }
    }
}

enum BWho {
    static func name(_ who: String?, pm: String?) -> String {
        switch who ?? "pm" {
        case "owner": "你"
        case "pm": pm ?? "PM"
        case "proto": "原型人员"
        case "dev": "开发"
        case "review": "评审"
        case "ops": "运维"
        case "pmops": "PM＋运维"
        default: who ?? ""
        }
    }
}

extension BootReply {
    func stepName(_ key: String?) -> String {
        guard let key else { return "" }
        if let n = workflow?.steps?.first(where: { $0.key == key })?.name, !n.isEmpty { return n }
        return key
    }
}

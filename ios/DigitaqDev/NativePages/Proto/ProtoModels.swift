// 原型页（T-431）读到的数据：全部来自网页同一套接口 /api/collab/adv…（打磨对话＝原型，文档＝设计稿，方案＝走查记录）。
// 字段都按「可能缺」读，后端多给少给都不报错。
import Foundation

struct AdvList: Decodable, Sendable { let advisors: [Advisor] }

struct Advisor: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let kind: String
    let title: String?
    let state: String
    let ticket: String?
    let ticketState: String?
    let createdAt: String?

    var archived: Bool { state == "archived" }
    /// 对话标题去掉「打磨：」前缀（列表里一眼就是原型名）。
    var name: String {
        let t = title ?? "未命名原型"
        return t.hasPrefix("打磨：") ? String(t.dropFirst(3)) : t
    }
}

enum JSONValue: Decodable, Sendable, Hashable {
    case string(String), number(Double), bool(Bool), array([JSONValue]), object([String: JSONValue]), null
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }
    var text: String? {
        switch self {
        case .string(let s): s
        case .number(let n): n == n.rounded() ? String(Int(n)) : String(n)
        case .bool(let b): b ? "是" : "否"
        default: nil
        }
    }
}

struct DocNode: Decodable, Sendable, Hashable {
    let id: String
    let t: String
    let p: [String: JSONValue]?
    let c: [DocNode]?
}

struct DocNote: Decodable, Sendable, Hashable, Identifiable {
    let id: String
    let node: String?
    let text: String?
    let by: String?
    let done: Bool?
}

struct Decision: Decodable, Sendable, Hashable {
    let n: Int?
    let at: String?
    let by: String?
    let via: String?
    let result: String?
    let card: String?
    let picks: [String: Bool]?
    let reasons: [String: String]?
}

struct ProtoDoc: Decodable, Sendable {
    let rev: Int
    let by: String?
    let title: String?
    let ticket: String?
    let root: DocNode?
    let notes: [DocNote]?
    let decisions: [Decision]?
}
struct DocReply: Decodable, Sendable { let doc: ProtoDoc? }

struct PlanImages: Decodable, Sendable, Hashable { let pair: String?; let before: String?; let after: String? }
struct PlanItem: Decodable, Sendable, Hashable, Identifiable {
    let key: String
    let name: String?
    let dims: String?
    let images: [String: PlanImages]?
    var id: String { key }
}
struct PlanComponent: Decodable, Sendable, Hashable, Identifiable { let id: String; let name: String?; let count: Int? }
struct PlanAccept: Decodable, Sendable, Hashable, Identifiable { let id: String; let text: String; let checked: Bool?; let tier: String? }

struct Plan: Decodable, Sendable, Hashable {
    let n: Int
    let ver: Int?
    let rev: Int?
    let state: String
    let at: String?
    let lines: [String]?
    let items: [PlanItem]?
    let components: [PlanComponent]?
    let accept: [PlanAccept]?
    let warnings: Int?
    let picks: [String: Bool]?
    let reasons: [String: String]?
    let error: String?

    var stateLabel: String {
        switch state {
        case "building": "出图中"
        case "ready": "待选择"
        case "decided": "已定案"
        case "failed": "出图没成"
        default: state
        }
    }
}
struct PlanReply: Decodable, Sendable { let plan: Plan?; let older: [Plan]? }

struct CheckWarning: Decodable, Sendable, Hashable {
    let message: String
    let severity: String?
    let tier: String?
    let rule: String?
}
struct CheckReply: Decodable, Sendable {
    struct Check: Decodable, Sendable { let warnings: [CheckWarning]?; let rev: Int? }
    let check: Check?
}

/// 素材库目录快照（网页同一份 /kit-catalog.json），只取「编号 → 中文名」。
struct ProtoKitCatalog: Decodable, Sendable {
    struct Entry: Decodable, Sendable {
        struct Name: Decodable, Sendable { let zh: String? }
        let id: String
        let name: Name?
    }
    let entries: [Entry]
    var names: [String: String] { Dictionary(entries.compactMap { e in e.name?.zh.map { (e.id, $0) } }, uniquingKeysWith: { a, _ in a }) }
}

/// 一次打开一个原型要读的全部。
struct ProtoBundle: Sendable {
    let doc: ProtoDoc?
    let plan: Plan?
    let older: [Plan]
    let check: [CheckWarning]
    let kitNames: [String: String]
}

enum ProtoFormat {
    private static let iso: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    private static let out: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "zh_CN"); f.dateFormat = "M月d日 HH:mm"; return f }()
    static func time(_ s: String?) -> String? {
        guard let s, let d = iso.date(from: s) ?? ISO8601DateFormatter().date(from: s) else { return nil }
        return out.string(from: d)
    }
    static let containers: [String: String] = [
        "VStack": "竖排", "HStack": "横排", "ZStack": "叠放", "List": "列表", "ScrollView": "滚动区", "Grid": "网格",
        "NavigationStack": "导航页", "Toolbar": "工具栏", "TabView": "底部标签栏", "Tab": "标签页",
        "NavigationSplitView": "左右分栏", "Sidebar": "侧栏", "Detail": "内容区", "Sheet": "弹出面板", "Spacer": "留白", "Placeholder": "占位块",
    ]
    static let tiers: [String: String] = ["n": "窄档", "m": "中档", "w": "宽档"]
    static func tierName(_ k: String) -> String {
        ["narrow": "窄档", "medium": "中档", "wide": "宽档", "short": "矮档", "rail": "竖轴"][k] ?? k
    }
}

// T-431 版本页（rel）的数据与算法：照 frontend/pages/release-page.js 原样搬（版本号排法、百分比、PM 建议、请求状态），
// 数据走网页同一份后端：GET /api/collab（项目）、GET /api/collab/board?project=all（工单、产品现行版本）、GET /api/collab/todo-list（清单）。
// 节点编号对 kit-staging/handover/sdk-round-1206/Developer-版本页/结构树.md。
import DigitaqNativeKit
import Foundation

// MARK: 后端回包

struct RVProduct: Decodable, Sendable, Hashable {
    let id: String
    let name: String
    var prodVersion: String?
    var stale: Bool?
    var era: String?
}

struct RVProject: Decodable, Sendable, Hashable { let id: String; let name: String }

struct RVWorkload: Decodable, Sendable, Hashable { var size: String?; var text: String?; var done: Int?; var total: Int?; var stuck: String? }
struct RVRequest: Decodable, Sendable, Hashable { var action: String?; var state: String?; var note: String? }
struct RVSuggest: Decodable, Sendable, Hashable { var to: String?; var reason: String? }
struct RVStepState: Decodable, Sendable, Hashable { let key: String; let state: String }
struct RVWaiting: Decodable, Sendable, Hashable { var who: String?; var note: String? }
struct RVReach: Decodable, Sendable, Hashable { var state: String? }

struct RVTicket: Decodable, Sendable, Hashable, Identifiable {
    let id: String
    let project: String
    var title: String
    var type: String
    var release: String?
    var releaseFrom: String?
    var workload: RVWorkload?
    var releaseRequest: RVRequest?
    var releaseSuggest: RVSuggest?
    var goal: String?
    var appBuild: Bool?
    var column: String?
    var state: String?
    var step: String?
    var steps: [RVStepState]?
    var waitingOn: RVWaiting?
    var blocked: Bool?
    var progressMax: Int?
    var reach: [String: RVReach]?

    /// 网页的 tk.g（wait／run／queue／done／dropped）
    var g: String { column ?? state ?? "run" }
}

struct RVBoard: Decodable, Sendable {
    var tickets: [RVTicket]
    var products: [RVProduct]
}

struct RVCollab: Decodable, Sendable { var projects: [RVProject]? }

struct RVEta: Decodable, Sendable, Hashable {
    var kind: String?
    var at: String?
    var why: String?
    var used: [String]?
    struct Late: Decodable, Sendable, Hashable { var byMin: Int; var promised: String? }
    var late: Late?
}

struct RVTodoRow: Decodable, Sendable, Hashable {
    var id: String?
    var step: Int?
    var cont: Bool?
    var ids: [String]?
    var project: String?
    var projects: [String]?
    var release: String?
    var releases: [String]?
    var title: String
    var state: String
    var eta: RVEta?
    var doneAt: String?
    var end: Bool?
}

struct RVTodo: Decodable, Sendable {
    var asof: String?
    var etaOk: Bool
    var total: Int
    var pending: [RVTodoRow]
    var steps: [RVTodoRow]
    var stepsTotal: Int
    var stepsDone: Int
    var endAt: String?
    var rest: [RVTodoRow]
}

/// 一次读来的全部（版本页两种看法共用）。
struct RVData: Sendable {
    var board: RVBoard
    var projects: [RVProject]
    var todo: RVTodo?
    var todoFailed: Bool

    static func load(_ api: PageAPI) async throws -> RVData {
        async let b: RVBoard = api.get("/api/collab/board", query: [URLQueryItem(name: "project", value: "all")])
        async let c: RVCollab = api.get("/api/collab")
        let todo = try? await api.get("/api/collab/todo-list", as: RVTodo.self)
        return RVData(board: try await b, projects: try await c.projects ?? [], todo: todo, todoFailed: todo == nil)
    }
}

// MARK: 算法（R3、R6：版本号排法、归属、百分比）

struct RVStage: Hashable { let key: String; let weight: Int; var fill: Double }
struct RVInfo { let stages: [RVStage]; let pct: Int; let rework: Bool; let stageKey: String }

struct RVRel { let cur: String; let stale: Bool; let nw: Bool; let seq: [String] }

struct RVRow: Identifiable, Hashable {
    let key: String; let project: String; let version: String; let name: String
    let tickets: [RVTicket]; let pct: Int
    var id: String { key }
}

struct RVLogic {
    let tickets: [RVTicket]
    let products: [RVProduct]
    let projects: [RVProject]
    var kept: [String: String] = [:]   // PM 建议里点了「继续等」的（本机记）

    static func v(_ s: String?) -> [Int]? {
        guard let s, case let parts = s.split(separator: ".", omittingEmptySubsequences: false).map(String.init), parts.count == 3,
              let a = Int(parts[0]), let b = Int(parts[1]), let c = Int(parts[2]) else { return nil }
        return [a, b, c]
    }
    static func cmp(_ a: [Int], _ b: [Int]) -> Int { for i in 0..<3 where a[i] != b[i] { return a[i] < b[i] ? -1 : 1 }; return 0 }

    func product(_ p: String) -> RVProduct? { products.first { $0.id == p } }
    func projectName(_ p: String) -> String { projects.first { $0.id == p }?.name ?? product(p)?.name ?? p }

    /// 产品现行版本和接下来三个版本号。
    func rel(_ p: String) -> RVRel? {
        guard let x = product(p), let c = Self.v(x.prodVersion) else { return nil }
        if x.era == "new" {
            return RVRel(cur: x.prodVersion ?? "", stale: x.stale ?? false, nw: true,
                         seq: ["0.\(c[1]).\(c[2] + 1)", "0.\(c[1]).\(c[2] + 2)", "0.\(c[1] + 1).0"])
        }
        return RVRel(cur: x.prodVersion ?? "", stale: x.stale ?? false, nw: false, seq: ["0.2.0", "0.2.1", "0.3.0"])
    }
    /// T-395：中间位决定新旧号。
    func isNew(_ v: String) -> Bool {
        guard let a = Self.v(v) else { return false }
        let sdk = Self.v(product("sdk")?.prodVersion)
        return a[1] <= (sdk?[1] ?? 2) + 1
    }
    func alive(_ t: RVTicket) -> Bool { t.g != "done" && t.g != "dropped" }
    func isFix(_ t: RVTicket) -> Bool { t.type == "bug" }
    func hot(_ t: RVTicket) -> Bool {
        guard let R = rel(t.project), !R.nw, let v = Self.v(t.release), let c = Self.v(R.cur) else { return false }
        return v[0] == c[0] && v[1] == c[1] && v[2] > c[2]
    }
    func carried(_ t: RVTicket) -> Bool {
        guard let rl = t.release, alive(t), t.step != "close" else { return false }
        if t.reach?["prod"]?.state == "on" && t.step == "release" { return false }
        guard let R = rel(t.project), Self.v(rl) != nil else { return false }
        return !R.seq.contains(rl) && !isNew(rl) && !hot(t)
    }
    func idx(_ t: RVTicket, _ v: String? = nil) -> Int {
        guard let R = rel(t.project), let x = v ?? t.release else { return -1 }
        return R.seq.firstIndex(of: x) ?? -1
    }
    func canMove(_ t: RVTicket) -> Bool { idx(t) >= 0 && !isFix(t) && alive(t) }
    func members(_ p: String, _ v: String) -> [RVTicket] {
        let R = rel(p)
        return tickets.filter { $0.project == p && alive($0) && ($0.release == v || (R != nil && v == R!.seq[0] && carried($0))) }
    }
    /// asked 他请求了、PM 没动／took 他接受了 PM 建议／moved PM 挪了／refused PM 没改
    func status(_ t: RVTicket) -> String {
        let r = t.releaseRequest, s = t.releaseSuggest
        if r?.state == "pending" { return "asked" }
        if let f = t.releaseFrom, let s, s.to == t.release, !f.isEmpty { return "took" }
        if let f = t.releaseFrom, f != t.release { return "moved" }
        if r?.state == "refused" { return "refused" }
        return ""
    }
    /// 请求一发出就先画在被请求去的那一版。
    func shown(_ t: RVTicket) -> String? {
        guard let R = rel(t.project), idx(t) >= 0 || carried(t) else { return t.release }
        if carried(t) { return R.seq[0] }
        let i = idx(t)
        guard status(t) == "asked", i >= 0 else { return t.release }
        return t.releaseRequest?.action == "urgent" ? R.seq[0] : R.seq[min(2, i + 1)]
    }
    struct Suggestion { let ticket: RVTicket; let to: String; let version: String; let why: String; let after: Int }
    func suggestion(_ t: RVTicket) -> Suggestion? {
        guard let s = t.releaseSuggest, let to = s.to, alive(t), !isFix(t), status(t).isEmpty,
              let R = rel(t.project), t.release == R.seq[0], kept[t.id] != to else { return nil }
        let L = members(t.project, t.release!)
        return Suggestion(ticket: t, to: to, version: t.release!, why: s.reason ?? "", after: pct(L.filter { $0.id != t.id }))
    }
    func suggestionOf(_ p: String) -> Suggestion? {
        guard let R = rel(p) else { return nil }
        return members(p, R.seq[0]).lazy.compactMap { suggestion($0) }.first
    }

    // 百分比：五段加权 plan10／proto15／build50／check15／ship10；没有方案、原型的单，那 25 给制作。
    static let segs: [(String, Int, [String])] = [
        ("plan", 10, ["intake", "research", "plan"]), ("proto", 15, ["proto", "trial"]), ("build", 50, ["split", "build", "review"]),
        ("check", 15, ["merge", "toProto", "toCanary", "canary", "integ"]), ("ship", 10, ["toDev", "release", "close"])]

    func info(_ t: RVTicket) -> RVInfo? {
        if t.g == "dropped" { return nil }
        let doneKeys = Set((t.steps ?? []).filter { $0.state == "done" }.map(\.key))
        let pp = (Self.segs[0].2 + Self.segs[1].2).contains { doneKeys.contains($0) }
        var out: [RVStage] = []
        for (k, w, keys) in Self.segs {
            if !pp && (k == "plan" || k == "proto") { continue }
            var f: Double
            if t.g == "done" { f = 1 }
            else if k == "build", let wl = t.workload, let total = wl.total, total > 0 { f = min(1, Double(wl.done ?? 0) / Double(total)) }
            else { f = Double(keys.filter { doneKeys.contains($0) }.count) / Double(keys.count) }
            out.append(RVStage(key: k, weight: w + (!pp && k == "build" ? 25 : 0), fill: f))
        }
        let cur = out.first { $0.fill < 1 } ?? out.last
        let n = Int(out.reduce(0.0) { $0 + Double($1.weight) * $1.fill }.rounded())
        let mx = t.progressMax ?? 0
        var left = mx
        if n < mx { out = out.map { var s = $0; s.fill = min(1, Double(left) / Double(s.weight)); left = max(0, left - s.weight); return s } }
        return RVInfo(stages: out, pct: max(n, mx), rework: n < mx, stageKey: cur?.key ?? "ship")
    }
    func pct(_ L: [RVTicket]) -> Int {
        var a = 0, b = 0
        for t in L { if let i = info(t) { a += i.pct; b += 1 } }
        return b == 0 ? 0 : Int((Double(a) / Double(b)).rounded())
    }
    func stuck(_ t: RVTicket) -> Bool { t.blocked == true || !(t.workload?.stuck ?? "").isEmpty }

    func row(_ p: String) -> RVRow? {
        guard let R = rel(p) else { return nil }
        let L = members(p, R.seq[0])
        return RVRow(key: p, project: p, version: R.seq[0], name: projectName(p) + " " + R.seq[0], tickets: L, pct: pct(L))
    }
    /// 版本栏：每个产品下一版有单的，最接近发出的在前。
    func rows(only: String? = nil) -> [RVRow] {
        projects.compactMap { p in (only == nil || only == p.id) ? row(p.id) : nil }.filter { !$0.tickets.isEmpty }.sorted { $0.pct > $1.pct }
    }
    func pkg(_ p: String, _ v: String) -> String { members(p, v).contains { $0.appBuild == true } ? "网页＋App 包" : "只发网页" }

    /// R3：某产品第 i 个槽位里显示的单。
    func shownIn(_ p: String, slot i: Int) -> [RVTicket] {
        guard let R = rel(p) else { return [] }
        let v = R.seq[i]
        return tickets.filter { $0.project == p && alive($0) && shown($0) == v }.sorted(by: order)
    }
    func order(_ a: RVTicket, _ b: RVTicket) -> Bool {
        let sa = suggestion(a) != nil ? 1 : 0, sb = suggestion(b) != nil ? 1 : 0
        if sa != sb { return sa > sb }
        return (info(a)?.pct ?? 0) < (info(b)?.pct ?? 0)
    }
    func hotTickets(_ P: [RVProject]) -> [RVTicket] { tickets.filter { t in alive(t) && hot(t) && P.contains { $0.id == t.project } } }

    // R6 台账
    struct LedgerGroup: Identifiable { let version: String; let tickets: [RVTicket]; let isNew: Bool; var id: String { version } }
    func ledgerGroups(_ x: RVProduct) -> [LedgerGroup] {
        var by: [String: [RVTicket]] = [:]
        for t in tickets where t.project == x.id && t.g != "dropped" { if let r = t.release { by[r, default: []].append(t) } }
        if Self.v(x.prodVersion) != nil, x.era == "new", by[x.prodVersion!] == nil { by[x.prodVersion!] = [] }
        return by.keys.compactMap { k -> LedgerGroup? in Self.v(k) == nil ? nil : LedgerGroup(version: k, tickets: by[k]!, isNew: isNew(k)) }
            .sorted { a, b in a.isNew != b.isNew ? a.isNew : Self.cmp(Self.v(b.version)!, Self.v(a.version)!) < 0 }
    }
    func ledgerState(_ t: RVTicket) -> String { t.g == "done" || t.step == "close" ? "live" : t.g == "queue" ? "plan" : "run" }
}

// MARK: 用词（zh，与网页 dict 同一份）

enum RVText {
    static let stepName: [String: String] = [
        "ask": "提出需求", "intake": "收单与复述", "research": "调查", "plan": "方案确认", "proto": "原型设计", "trial": "原型验收（待试用）",
        "split": "拆分与派工", "build": "制作", "review": "独立评审", "merge": "合并", "toProto": "部署至原型通道", "toCanary": "部署至测试通道",
        "canary": "测试通道验收", "integ": "整合测试", "toDev": "放上 Dev", "release": "衍生为正式服务", "close": "用上、结单"]
    static let stageName = ["plan": "方案", "proto": "原型", "build": "制作", "check": "合并发布与验收", "ship": "上线"]
    static let slot = ["下一版", "再下一版", "下一大版本"]
    static let todoState = ["pending": "待处理", "running": "执行中", "queued": "排队", "completed": "已完成", "pending-release": "待发布", "blocked": "阻塞"]

    /// 「12-06 13:20」：今年的省年；一天半以后的只留日期。
    static func when(_ at: String?, dayOnly: Bool = false) -> String {
        guard let at, at.count >= 10 else { return "" }
        let p = at.split(whereSeparator: { $0 == " " || $0 == "T" }).map(String.init)
        let d = p[0].split(separator: "-").map(String.init)
        guard d.count == 3 else { return at }
        let year = Calendar.current.component(.year, from: Date())
        let md = "\(d[1])-\(d[2])"
        let time = p.count > 1 ? String(p[1].prefix(5)) : nil
        let prefix = Int(d[0]) == year ? "" : d[0] + "-"
        return prefix + md + (time != nil && prefix.isEmpty && !dayOnly ? " " + time! : "")
    }
    static func late(_ m: Int) -> String { m >= 1440 ? "\(Double((m * 10 / 1440)) / 10) 天" : m >= 60 ? "\(m / 60) 小时 \(m % 60) 分" : "\(m) 分" }

    /// 清单右侧：状态词旁的预计时间与备注（读排程表，页面不算）。
    static func right(_ r: RVTodoRow, ok: Bool) -> (when: String, note: String, late: Bool) {
        let e = r.eta
        if r.state == "completed" { return (r.doneAt.map { "完成 " + when($0) } ?? "", "", false) }
        if !ok { return ("预估暂缺", "", false) }
        guard let e else { return ("", "", false) }
        switch e.kind {
        case "noest": return ("暂无法预估", e.why ?? "", false)
        case "owner": return ("", e.why ?? "", false)
        case "blocked": return ("阻塞", e.why ?? "", false)
        default:
            let note = e.late.map { "延迟 \(late($0.byMin))（原定 \($0.promised ?? "")）：" + (e.used ?? []).joined(separator: "，") } ?? ""
            return ("预计 " + when(e.at), note, e.late != nil)
        }
    }
}

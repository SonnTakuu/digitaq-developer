// T-431 简报／运行状况／额度面板：读数与判断。逻辑从网页 frontend/pages/quota.js、pulse.js 逐函数搬来（函数名写在注释里，读数不改）。
// 读的接口和网页同一份：/api/collab/ai-usage、/api/collab/board?project=all（带 pulse）、/api/digest。
import DigitaqNativeKit
import Foundation

// MARK: - 额度读数（quota.js 的 aiu*）

struct AIWindow: Equatable { let k: String; let left: Double; let resetAt: Double? }

struct AIRow: Identifiable, Equatable {
    let id: String, name: String, sub: String
    let until: Double?
    let windows: [AIWindow]?
    var isClaude: Bool { sub == "Claude" }

    init(_ j: PageJSON) {
        id = j["id"].text; name = j["name"].text; sub = j["sub"].text; until = j["until"].double
        windows = j["windows"].isNull ? nil : j["windows"].array.map { AIWindow(k: $0["k"].text, left: $0["left"].double ?? 0, resetAt: $0["resetAt"].double) }
    }
    /// aiuWins：过了有效期的行不拿旧数字充数。
    func wins(now: Double = Date().timeIntervalSince1970) -> [AIWindow]? {
        guard let windows, let until, until > now else { return nil }
        return windows
    }
    /// aiuWeek
    var week: Double? { wins()?.first { $0.k == "weekly" }?.left }
    /// aiu5hFull
    var fiveHourFull: Bool { wins()?.contains { $0.k == "5h" && $0.left <= 0 } ?? false }
    /// aiuStop
    var stops: [AIWindow] { wins()?.filter { ($0.k == "5h" || $0.k == "weekly") && $0.left <= 0 } ?? [] }
    /// aiuNow（T-313）：周窗口用完或 5h 窗口到顶＝此刻用不了＝0
    var usableNow: Double? { guard let p = week else { return nil }; return stops.isEmpty ? p : 0 }
    /// aiuBack：所有拦着的窗口都重置后可用
    var back: Double? {
        let s = stops
        guard !s.isEmpty, s.allSatisfy({ $0.resetAt != nil }) else { return nil }
        return s.compactMap { $0.resetAt }.max()
    }
    var fableUsedPct: Double? { wins()?.first { $0.k == "fable_weekly" }.map { 100 - $0.left } }
    var weeklyReset: Double? { wins()?.first { $0.k == "weekly" }?.resetAt }
}

enum Usage {
    /// aiuAllOut：每个账户都知道且都用不了；at＝最早恢复的时刻（可能不知道）。
    struct AllOut { let at: Double? }
    static func allOut(_ rows: [AIRow]) -> AllOut? {
        guard !rows.isEmpty else { return nil }
        var times: [Double] = []
        for r in rows { guard r.usableNow == 0 else { return nil }; if let b = r.back { times.append(b) } }
        return AllOut(at: times.min())
    }
    static func allOutText(_ o: AllOut) -> String {
        guard let at = o.at else { return W.t("ai.allout0") }
        return W.t("ai.allout", ["t": PanelsTime.hmDay(at * 1000)])
    }
    /// aiuAvg
    static func avg(_ rows: [AIRow]) -> Double? {
        let v = rows.compactMap { $0.usableNow }
        return v.isEmpty ? nil : v.reduce(0, +) / Double(v.count)
    }
}

// MARK: - 额度预算（quota.js ③ 额度：bud / lv / verdict / pace / howLis）

struct BudgetCard: Identifiable { let id: Int; let title: String; let level: Int; let needPct: Double; let held: Bool; let ops: Bool; let status: String }

struct Budget {
    let j: PageJSON
    let at: Double
    var capacity: Double { j["capacity"].double ?? 0 }
    var remaining: Double { j["remaining"].double ?? 0 }
    var remainingPct: Double { j["remainingPct"].double ?? 0 }
    var reserve: Double { j["reserve"].double ?? 0 }
    var available: Double { j["available"].double ?? 0 }
    var need: Double { j["need"].double ?? 0 }
    var enough: Bool { j["enough"].bool ?? false }
    var stop: Bool { j["stop"].bool ?? false }
    var reservePct: Double { capacity > 0 ? reserve / capacity * 100 : 0 }

    /// bud()：读数 30 分钟没更新就当没有。
    init?(pulse: PageJSON?) {
        guard let b = pulse?["quota"]["budget"], case .object = b, (b["capacity"].double ?? 0) > 0,
              let at = b["at"].ms, Date().timeIntervalSince1970 * 1000 - at <= 1_800_000 else { return nil }
        j = b; self.at = at
    }

    var cards: [BudgetCard] {
        j["cards"].array.enumerated().compactMap { i, c in
            guard case .object = c else { return nil }
            return BudgetCard(id: i, title: c["title"].string ?? "—", level: Int(c["level"].double ?? 4), needPct: c["needPct"].double ?? 0,
                              held: c["held"].bool ?? false, ops: c["ops"].bool ?? false, status: c["status"].text)
        }
    }
    struct Group { let index: Int?; var cards: [BudgetCard] = []; var need: Double = 0; var held = 0 }
    /// lv()：五级（索引 0–4）和运维（index nil）
    var levels: (L: [Group], ops: Group) {
        var L = (0...4).map { Group(index: $0) }, O = Group(index: nil)
        for c in cards {
            if c.ops { O.cards.append(c); O.need += c.needPct; if c.held { O.held += 1 } }
            else { let i = (0...4).contains(c.level) ? c.level : 4; L[i].cards.append(c); L[i].need += c.needPct; if c.held { L[i].held += 1 } }
        }
        return (L, O)
    }

    struct Verdict { enum Kind { case stop, ok, warn }; let kind: Kind; let head: String; let sub: String; let hint: String? }
    func verdict() -> Verdict {
        let G = levels, sp = reservePct
        let n = G.L.reduce(0) { $0 + $1.cards.count } + G.ops.cards.count
        let held = G.L.reduce(0) { $0 + $1.held } + G.ops.held
        if stop { return Verdict(kind: .stop, head: W.t("aiu.v.stop"), sub: W.t("aiu.v.stopS", ["p": pnN(remainingPct), "sp": pnN(sp)]), hint: nil) }
        if enough {
            return Verdict(kind: .ok, head: W.t("aiu.v.ok"),
                           sub: W.t("aiu.v.okS", ["n": "\(n)", "need": pnN(need), "sp": pnN(sp), "avail": pnN(available), "spare": pnN(available - need)]),
                           hint: W.t("aiu.v.okH", ["sp": pnN(sp)]))
        }
        guard let f = G.L.first(where: { $0.held > 0 }), let fi = f.index else {
            return Verdict(kind: .warn, head: W.t("aiu.v.short0"), sub: W.t("aiu.v.short0S", ["need": pnN(need), "avail": pnN(max(0, available))]), hint: nil)
        }
        return Verdict(kind: .warn, head: W.t("aiu.v.short", ["n": "\(fi + 1)", "lv": W.t("aiu.lv.\(fi)")]),
                       sub: W.t(fi == 4 ? "aiu.v.shortS5" : "aiu.v.shortS", ["need": pnN(need), "avail": pnN(max(0, available)), "n": "\(fi + 1)", "held": "\(held)"]), hint: nil)
    }

    func poolName(_ k: String) -> String { W.t("aiu.pool." + (k == "claude" || k == "gpt" ? k : "etc")) }
    /// 池的显示顺序：claude、gpt、其余
    var poolKeys: [String] {
        let P = j["pools"].object
        return ["claude", "gpt"] + P.keys.filter { $0 != "claude" && $0 != "gpt" }.sorted()
    }
    /// pace()
    var paceText: String {
        let P = j["pace"].object, Q = j["pools"].object
        return P.keys.sorted().filter { !P[$0]!.isNull && Q[$0] != nil }.map { k -> String in
            let p = P[k]!, q = Q[k]!, nm = poolName(k), out = p["runsOutAt"].ms, rs = p["nextReset"].ms
            if !((q["remaining"].double ?? 0) > 0) { return W.t("aiu.paceOut", ["name": nm, "t": rs.map { PanelsTime.dt($0) } ?? "—"]) }
            guard let burn = p["burnPerHour"].double, burn > 0, let out else { return W.t("aiu.paceIdle", ["name": nm]) }
            return W.t(rs != nil && out > rs! ? "aiu.paceSafe" : "aiu.paceRun", ["name": nm, "b": pnN(burn), "t": PanelsTime.dt(out), "r": rs.map { PanelsTime.dt($0) } ?? "—"])
        }.joined(separator: W.t("aiu.sep"))
    }
    /// howLis()：「怎么算的」
    var howLines: [String] {
        let E = j["est"], T = E["tier"], Ln = E["lane"], S = E["samples"]
        let v = { (o: PageJSON, k: String) in o[k].double.map(pnN) ?? "—" }
        let sp = pnN(reservePct), pc = paceText
        var out = [
            W.t("aiu.how1", ["a": v(T, "small"), "b": v(T, "normal"), "c": v(T, "newui"), "sa": v(S, "small"), "sb": v(S, "normal"), "sc": v(S, "newui"), "d": v(Ln, "dev"), "e": v(Ln, "proto"), "f": v(Ln, "ops")]),
            W.t("aiu.how2", ["m": pnN(j["needMin"].double ?? 0)]),
            W.t("aiu.how3", ["k": String(format: "%.4f", j["pctPerMin"].double ?? 0), "m": pnN(j["needMin"].double ?? 0), "need": pnN(need)]) + (j["factorNote"].string.map { W.t("aiu.how3b", ["x": $0]) } ?? ""),
            W.t("aiu.how4"), W.t("aiu.how5", ["sp": sp, "r": pnN(reserve)]), W.t("aiu.how6"),
        ]
        if !pc.isEmpty { out.append(W.t("aiu.how7", ["x": pc])) }
        return out
    }
    /// 池的单位说明里的「各池 n 个账户 c」
    var unitPools: String {
        let P = j["pools"]
        return poolKeys.filter { (P[$0]["capacity"].double ?? 0) > 0 }.map {
            W.t("aiu.unitPool", ["name": poolName($0), "n": "\(P[$0]["accounts"].int ?? 0)", "c": pnN(P[$0]["capacity"].double ?? 0)])
        }.joined(separator: W.t("aiu.sep"))
    }
}

// MARK: - 运行状况（pulse.js）

struct PulseSnap {
    let p: PageJSON
    let at: Double
    var fresh: Bool { Date().timeIntervalSince1970 * 1000 - at <= 300_000 }   // CBPU_STALE
    init?(_ p: PageJSON) {
        guard case .object = p, let at = p["generatedAt"].ms else { return nil }
        self.p = p; self.at = at
    }
    var updatedNote: String? { fresh ? nil : W.t("cb.pu.upd", ["t": PanelsTime.hm(at)]) }
    var budget: Budget? { Budget(pulse: p) }
    var gptCredits: Double? { p["quota"]["gptBalance"]["credits"].double }
}

enum PuKind: Equatable {
    case shipped, stuck
    case park(to: String, dep: String?, who: String)
    case you(act: String, obj: String)
}

enum PanelsRules {
    /// cbPuKind：按关键字分类（和 tools/board-pulse/snapshot.py block_kind() 同一套，共用用例 block-kind-cases.json）
    static func kind(id: String, why: String) -> PuKind {
        func rx(_ p: String, _ s: String) -> Bool { s.range(of: p, options: .regularExpression) != nil }
        let dep = (matches("T-\\d{1,4}", in: why)).first { $0 != id }
        if rx("已(?:随\\s*v?\\d+(?:\\.\\d+){1,2}\\s*)?(?:上线|发布|发版|出正式版)|已在正式版", why) { return .shipped }
        if let dep, rx("并入|合入|合并到|合进", why) { return .park(to: "merged", dep: dep, who: "") }
        if let dep, rx("等|先|依赖|之后|完成后|待", why) { return .park(to: "dep", dep: dep, who: "") }
        let clause = why.split(whereSeparator: { "，,。；;\n".contains($0) }).map(String.init).first {
            rx("产品负责人|Owner|owner", $0) && rx("定稿|回复|答复|回话|试用|试一下|试试|真机验|确认|拍板|批复|批准|选定|挑选|决定", $0) && rx("等|待|经|请|需", $0)
        }
        if let c = clause {
            let act = rx("定稿", c) ? "finalize" : rx("回复|答复|回话", c) ? "reply" : rx("试|真机验", c) ? "try" : "decide"
            let obj = rx("图|设计", c) ? "design" : rx("原型", c) ? "proto" : rx("方案", c) ? "plan" : ""
            return .you(act: act, obj: obj)
        }
        if rx("接手|交给|转给|转交|改由|改为|移交|暂放|暂缓|按计划|搁置|排在", why) {
            let who = rx("(?i)本地\\s*Claude|Supervisor|Fable|Opus", why) ? "sup" : rx("(?i)开发|\\bdev\\b", why) ? "dev" : rx("(?i)运维|\\bops\\b", why) ? "ops" : ""
            return .park(to: "handed", dep: nil, who: who)
        }
        return .stuck
    }
    static func matches(_ p: String, in s: String) -> [String] {
        guard let re = try? NSRegularExpression(pattern: p) else { return [] }
        return re.matches(in: s, range: NSRange(s.startIndex..., in: s)).compactMap { Range($0.range, in: s).map { String(s[$0]) } }
    }
    /// 服务端算好的 blockedClass 优先（形状对才用）
    static func parseClass(_ k: PageJSON) -> PuKind? {
        switch k["k"].string {
        case "stuck": return .stuck
        case "shipped": return .shipped
        case "you": return .you(act: k["act"].text, obj: k["obj"].text)
        case "park": return .park(to: k["to"].text, dep: k["dep"].string, who: k["who"].text)
        default: return nil
        }
    }
    static func role(_ r: String) -> String { ["dev", "proto", "ops", "pm"].contains(r) ? r : "oth" }
    static func ask(_ id: String, act: String, obj: String) -> String {
        let a = ["finalize", "reply", "try", "decide"].contains(act) ? act : "decide"
        return W.t("cb.pu.ask." + a, ["id": id, "o": ["design", "proto", "plan"].contains(obj) ? W.t("cb.pu.obj." + obj) : ""])
    }
    static func parkWhy(_ k: PuKind) -> String {
        guard case .park(let to, let dep, let who) = k else { return "" }
        if to == "merged", let dep { return W.t("cb.pu.park.merged", ["id": dep]) }
        if to == "dep", let dep { return W.t("cb.pu.park.dep", ["id": dep]) }
        if ["sup", "dev", "ops"].contains(who) { return W.t("cb.pu.park.handedTo", ["who": W.t("cb.pu.r." + who)]) }
        return W.t("cb.pu.park.handed")
    }
}

struct PulseItem: Identifiable {
    var id: String { ticket }
    let ticket: String, title: String
    let at: Double?
    let kind: PuKind
    let role: String
}

struct PulseData {
    var running = 0, queued = 0
    var cap: Int?
    var blocked: [PulseItem] = [], asks: [PulseItem] = [], parked: [PulseItem] = []
    var waitingForYou = 0
    var releasing: [String] = []
    var nextTrain = ""
    var snap: PulseSnap?
    var lanes: PageJSON?
    var sysHead: String?
    var sysLevel: String?   // d（红）／ nil

    /// cbPuData：board＝/api/collab/board?project=all 的回包。
    init(board: PageJSON) {
        snap = PulseSnap(board["pulse"])
        let S = snap
        var X: [String: PageJSON] = [:]
        for x in S?.p["tickets"].array ?? [] { if let id = x["ticket"].string { X[id] = x } }
        let now = Date().timeIntervalSince1970 * 1000
        var run = 0, q = 0
        var blk: [PulseItem] = [], ask: [PulseItem] = [], park: [PulseItem] = []
        for tk in board["tickets"].array {
            let g = tk["column"].string ?? tk["state"].text
            if g == "dropped" || g == "done" { continue }
            if g == "wait" { waitingForYou += 1 }
            let lanes = tk["lanes"].array.filter { $0["state"].string != "dropped" }
            for l in lanes {
                if l["state"].string == "doing" {
                    let beat = l["heartbeatAt"].ms ?? l["startedAt"].ms ?? l["changedAt"].ms ?? 0
                    if now - beat <= 12 * 60_000 { run += 1 }
                } else if l["state"].string == "todo", l["pause"].isNull || l["pause"].bool == false { q += 1 }
            }
            let B = lanes.first { $0["state"].string == "blocked" }
            let stuckNote = tk["workload"]["stuck"].string
            if B != nil || (tk["blocked"].bool ?? false) || tk["workload"]["stuck"].bool == true || stuckNote != nil {
                let id = tk["id"].text, x = X[id]
                let why = (B?["note"].string).flatMap { $0.isEmpty ? nil : $0 } ?? stuckNote ?? ""
                let kind = PulseData.classify(tk: tk, id: id, why: why.isEmpty ? (x?["blockedWhy"].text ?? "") : why, x: x)
                let bc = x?["cards"].array.first { $0["status"].string == "blocked" }
                let item = PulseItem(ticket: id, title: tk["title"].text, at: B?["changedAt"].ms ?? x?["blockedSince"].ms, kind: kind, role: bc.flatMap { $0["role"].string }.map(PanelsRules.role) ?? "")
                switch kind { case .you: ask.append(item); case .park: park.append(item); case .stuck: blk.append(item); case .shipped: break }
            }
            if ["merge", "toProto", "toCanary", "canary", "integ", "toDev", "release"].contains(tk["step"].text) { releasing.append(tk["id"].text) }
        }
        let old: (PulseItem, PulseItem) -> Bool = { ($0.at ?? .infinity) < ($1.at ?? .infinity) }
        blocked = blk.sorted(by: old); asks = ask.sorted(by: old); parked = park.sorted(by: old)
        running = run; queued = q
        if let L = S?.fresh == true ? S?.p["lanes"] : nil, case .object = L {
            lanes = L
            if let r = L["running"].int { running = r; if let rd = L["ready"].int { queued = rd }; cap = L["target"].int ?? L["max"].int }
        }
        nextTrain = PulseData.nextTrainText()
        if S?.fresh == true, let sys = S?.p["system"], case .object = sys {
            let g = sys["gateway"]["state"].string
            if g == "down" { sysHead = W.t("cb.pu.gwDown"); sysLevel = "d" }
            else if g == "draining" { sysHead = W.t("cb.pu.gwDrain"); sysLevel = "d" }
            else if sys["board"]["state"].string == "down" { sysHead = W.t("cb.pu.sys.board") + " " + W.t("cb.pu.sys.down"); sysLevel = "d" }
        }
    }

    /// cbPuClass（已上线判断只认「已走到收尾步」；按版本号比较的那段留网页）
    static func classify(tk: PageJSON, id: String, why: String, x: PageJSON?) -> PuKind {
        if tk["step"].string == "close" { return .shipped }
        if let x, let k = PanelsRules.parseClass(x["blockedClass"]) { return k }
        if let d = tk["dependsOn"].array.first?.string { return .park(to: "dep", dep: d, who: "") }
        if tk["waitingOn"]["who"].string == "owner" { return .you(act: "decide", obj: "") }
        return PanelsRules.kind(id: id, why: why)
    }
    /// CBPU_TRAINS＝东京 7／13／19 点
    static func nextTrainText() -> String {
        let p = PanelsTime.parts(Date().timeIntervalSince1970 * 1000)
        let h = Double(p.hour ?? 0) + Double(p.minute ?? 0) / 60
        let n = [7, 13, 19].first { Double($0) > h } ?? 7
        return String(format: "%02d:00", n)
    }
}

// MARK: - 简报（brief.js）

struct DigestItem: Identifiable { let id: String; let ticket: String?; let cardId: String?; let text: String }
struct DigestGroup: Identifiable { var id: String { key }; let key: String; let items: [DigestItem] }
struct DigestProject: Identifiable { var id: String { key }; let key: String, label: String; let groups: [DigestGroup] }
struct DigestOption: Identifiable { var id: String { key }; let key: String, label: String }
struct DigestJudgment: Identifiable { var id: String { msgUid }; let msgUid: String; let ticket: String?; let why: String; let options: [DigestOption]; var answer: String? }

struct Digest {
    static let kinds = ["done", "advanced", "started", "waiting", "soon"]   // DGK
    let id: String
    let from: Double, to: Double
    let summary: String?
    let projects: [DigestProject]
    let judgments: [DigestJudgment]
    let totals: (done: Int, advanced: Int, lines: Int)

    init?(_ j: PageJSON) {
        guard case .array(let ps) = j["projects"] else { return nil }
        id = j["id"].text; from = j["from"].ms ?? 0; to = j["to"].ms ?? 0
        summary = j["prose"]["summary"].string.flatMap { $0.isEmpty ? nil : $0 }
        let pi = j["prose"]["items"]
        projects = ps.map { p in
            DigestProject(key: p["key"].text, label: p["label"].text, groups: Digest.kinds.compactMap { k in
                let L = p["groups"][k].array
                if L.isEmpty { return nil }
                return DigestGroup(key: k, items: L.map { f in DigestItem(id: f["id"].text, ticket: f["ticket"].string, cardId: f["cardId"].string, text: pi[f["id"].text].string ?? f["text"].text) })
            })
        }
        judgments = j["judgments"].array.map { m in
            let refs = ([m["ticket"].string].compactMap { $0 }) + m["refs"].array.compactMap { $0.string }
            return DigestJudgment(msgUid: m["msgUid"].text, ticket: refs.first { $0.range(of: "^T-\\d+$", options: .regularExpression) != nil },
                                  why: Digest.why(m["text"].text), options: m["options"].array.map { DigestOption(key: $0["key"].text, label: $0["label"].text) },
                                  answer: m["answer"]["optionKey"].string)
        }
        let T = j["totals"]
        totals = (T["done"].int ?? 0, T["advanced"].int ?? 0, T["linesDoing"].int ?? 0)
    }
    /// dgJWhy：去掉标记符号，取第一行有内容的（>12 字优先），截 80 字
    static func why(_ x: String) -> String {
        let cleaned = x.replacingOccurrences(of: "[*_`#>\\[\\]]", with: "", options: .regularExpression)
        let L = cleaned.split(separator: "\n").map { $0.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return String((L.first { $0.count > 12 } ?? L.first ?? "").prefix(80))
    }
    /// dgHm
    static func hm(_ ms: Double) -> String { PanelsTime.hmDay(ms) }
}

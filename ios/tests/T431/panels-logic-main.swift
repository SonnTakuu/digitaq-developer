import Foundation
func load(_ n: String) -> PageJSON { try! JSONDecoder().decode(PageJSON.self, from: FileManager.default.contents(atPath: "\(CommandLine.arguments[1])/\(n).json")!) }
let board = load("board"), usage = load("usage"), dg = load("digest")
let d = PulseData(board: board)
print("running", d.running, "queued", d.queued, "cap", d.cap as Any, "next", d.nextTrain, "waitForYou", d.waitingForYou, "sys", d.sysHead as Any)
print("blocked", d.blocked.map { $0.ticket }, "asks", d.asks.map { ($0.ticket, $0.kind) }, "parked", d.parked.map { ($0.ticket, PanelsRules.parkWhy($0.kind)) })
let rows = usage["rows"].array.map(AIRow.init)
for r in rows { print(r.name, "week", r.week as Any, "now", r.usableNow as Any, "5hfull", r.fiveHourFull, "back", r.back as Any) }
print("avg", Usage.avg(rows) as Any, "allOut", Usage.allOut(rows) as Any)
if let b = d.snap?.budget {
  let v = b.verdict(); print(v.kind, v.head, "|", v.sub, "|", v.hint ?? "")
  print(b.paceText); b.howLines.forEach { print(" -", $0) }; print(b.unitPools)
  let g = b.levels; print(g.L.map { ($0.cards.count, $0.held, pnN($0.need)) }, g.ops.cards.count)
}
if let dgs = Digest(dg) { print(dgs.projects.map { ($0.label, $0.groups.map { "\($0.key):\($0.items.count)" }) }, dgs.totals) }
print(PanelsRules.kind(id: "T-1", why: "等产品负责人回复：设计图定稿"), PanelsRules.kind(id: "T-1", why: "并入 T-9"), PanelsRules.kind(id: "T-1", why: "环境故障"), PanelsTime.hm(Date().timeIntervalSince1970*1000), pnN(0.0374), pnN(142), pnN(12.0))

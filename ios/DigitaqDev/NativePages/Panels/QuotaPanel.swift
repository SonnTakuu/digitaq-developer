// T-431 额度面板（T-252 改版后的样子，结构树 Q1–Q3）：
//   Q1 额度入口胶囊（圈＋百分比，窄了只留圈）  Q2 检查器（宽时尾侧栏，窄档退成面板）
//   Q3 List { 结论、合计条、五级、怎么算的、各账户 }
// 外观用 PageKit 的 KitBar／KitMiddleEllipsis／KitCapsule 同族组件和 DigitaqChatKit 的 KitColor。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

// Q1
struct QuotaEntry: View {
    let pct: Double?
    let action: () -> Void
    var body: some View {
        let label = pct.map { W.t("ai.avg", ["n": "\(Int($0.rounded()))"]) } ?? W.t("ai.title") + "：" + W.t("ai.unknown")
        Button(action: action) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { ring; Text(pct.map { "\(Int($0.rounded()))%" } ?? "?").font(.subheadline.weight(.semibold).monospacedDigit()) }
                ring
            }
            .padding(.horizontal, 12).frame(minWidth: KitChrome.capsuleHeight, minHeight: KitChrome.capsuleHeight)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: Capsule())
        .accessibilityLabel(label)
        .accessibilityIdentifier("panels.quota.entry")
    }
    private var ring: some View {
        let v = max(0, min(100, pct ?? 0)) / 100
        return ZStack {
            Circle().stroke(Color.secondary.opacity(0.25), lineWidth: 3)
            if v > 0 { Circle().trim(from: 0, to: v).stroke(KitColor.accentInk, style: StrokeStyle(lineWidth: 3, lineCap: .round)).rotationEffect(.degrees(-90)) }
        }
        .frame(width: 20, height: 20)
    }
}

// Q2／Q3
struct QuotaPanel: View {
    let usage: [AIRow]
    let budget: Budget?
    let snap: PulseSnap?

    var body: some View {
        List {
            if !hasRead {
                Section { Text(W.t("aiu.none")).foregroundStyle(.secondary) }
            } else {
                if let o = Usage.allOut(usage) { Section { Text(Usage.allOutText(o)).font(.subheadline.weight(.semibold)).foregroundStyle(KitColor.redInk).accessibilityIdentifier("panels.quota.allout") } }
                if let b = budget {
                    verdictSection(b)
                    totalSection(b)
                    levelsSection(b)
                    howSection(b)
                } else {
                    Section { Text(W.t("aiu.noBudget")).foregroundStyle(.secondary) }
                }
                poolsSections
            }
        }
        .accessibilityIdentifier("panels.quota.list")
    }

    private var hasRead: Bool { budget != nil || usage.contains { $0.wins() != nil } }

    // 结论（g-qv）
    @ViewBuilder private func verdictSection(_ b: Budget) -> some View {
        let v = b.verdict()
        let c = v.kind == .ok ? KitColor.greenInk : v.kind == .warn ? KitColor.orangeInk : KitColor.redInk
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Text(v.head).font(.headline).foregroundStyle(c)
                Text(v.sub).font(.subheadline)
                if let h = v.hint { Text(h).font(.subheadline).foregroundStyle(.secondary) }
            }
            .accessibilityElement(children: .combine)
        }
        .accessibilityIdentifier("panels.quota.verdict")
    }

    // 合计条（g-qbar：红＝保底、绿＝要用、蓝＝可再派）
    @ViewBuilder private func totalSection(_ b: Budget) -> some View {
        let C = b.capacity, pc = { (x: Double) in max(0, min(100, x / C * 100)) }
        let L = pc(b.remaining), Rs = pc(b.reserve)
        let Nd = min(pc(min(b.need, max(0, b.available))), max(0, L - Rs))
        let spare = b.available - b.need, sp = pnN(b.reservePct)
        Section {
            row(W.t("aiu.total"), W.t("aiu.totalS", ["r": pnN(b.remaining), "c": pnN(C), "p": "\(Int(b.remainingPct.rounded()))"]), bold: true)
            KitBar(segments: [.init(min(Rs, L) / 100, KitColor.redInk), .init(Nd / 100, KitColor.greenInk), .init(max(0, L - Rs - Nd) / 100, KitColor.accentInk)], height: 10)
                .accessibilityElement().accessibilityLabel(W.t("aiu.totalA", ["r": pnN(b.remaining), "sp": sp]))
            legend(KitColor.greenInk, W.t("aiu.lg.need", ["n": pnN(b.need)]))
            if spare > 0 { legend(KitColor.accentInk, W.t("aiu.lg.spare", ["n": pnN(spare)])) }
            legend(KitColor.redInk, W.t("aiu.lg.reserve", ["n": pnN(b.reserve), "sp": sp]))
        } footer: { Text(W.t("aiu.unit", ["pools": b.unitPools, "c": pnN(C)])) }
    }

    // 五级（g-qli：每级一个折叠行，里面是卡片列表）
    @ViewBuilder private func levelsSection(_ b: Budget) -> some View {
        let G = b.levels
        let n = G.L.reduce(0) { $0 + $1.cards.count } + G.ops.cards.count, held = G.L.reduce(0) { $0 + $1.held } + G.ops.held
        Section {
            row(W.t("aiu.work"), W.t("aiu.workS", ["n": "\(n)", "need": pnN(b.need)]), bold: true)
            ForEach(G.L, id: \.index) { g in level(g, name: W.t("aiu.lv.\(g.index!)"), num: "\(g.index! + 1)") }
            level(G.ops, name: W.t("aiu.lvOps"), num: "0")
        } footer: { Text(W.t("aiu.lvNote", ["n": "\(held)"])) }
    }

    @ViewBuilder private func level(_ g: Budget.Group, name: String, num: String) -> some View {
        let head = HStack(spacing: 8) {
            Text(num).font(.footnote.bold().monospacedDigit()).frame(width: 22, height: 22).background(Circle().fill(KitColor.accentInk.opacity(0.18)))
            Text(name).lineLimit(1)
            Spacer(minLength: 4)
            Text(g.cards.isEmpty ? W.t("aiu.lvNone") : W.t("aiu.cards", ["n": "\(g.cards.count)"]) + " · " + pnN(g.need)).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            if !g.cards.isEmpty {
                Text(g.held > 0 ? W.t("aiu.lvHeld", ["n": "\(g.held)"]) : W.t("aiu.lvGo")).font(.footnote)
                    .foregroundStyle(g.held > 0 ? KitColor.orangeInk : .secondary).lineLimit(1)
            }
        }
        if g.cards.isEmpty {
            head.accessibilityElement(children: .combine)
        } else {
            DisclosureGroup {
                ForEach(g.cards) { c in
                    HStack(alignment: .firstTextBaseline) {
                        Text(c.title).font(.subheadline).lineLimit(2)
                        Spacer(minLength: 6)
                        Text(statusText(c)).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            } label: { head }
        }
    }

    private func statusText(_ c: BudgetCard) -> String {
        if c.held { return W.t("aiu.held") }
        let k: [String: String] = ["running": "cb.pu.run", "blocked": "cb.pu.blk", "scheduled": "cb.pu.park", "todo": "cb.pu.queue", "ready": "cb.pu.queue", "triage": "cb.pu.why.triage", "review": "cb.rs.review"]
        return W.t(k[c.status] ?? "cb.pu.queue")
    }

    // 怎么算的（g-qhow）
    @ViewBuilder private func howSection(_ b: Budget) -> some View {
        Section {
            DisclosureGroup {
                ForEach(Array(b.howLines.enumerated()), id: \.offset) { _, l in Text(l).font(.subheadline).foregroundStyle(.secondary) }
            } label: { Text(W.t("aiu.how")).font(.headline) }
        }
    }

    // 各池各账户（g-qsec＋g-qa）
    @ViewBuilder private var poolsSections: some View {
        let P = budget?.j["pools"]
        let groups: [(key: String, rows: [AIRow])] = [("claude", usage.filter { $0.isClaude }), ("gpt", usage.filter { !$0.isClaude })]
            .filter { !$0.1.isEmpty || !(P?[$0.0].isNull ?? true) }
        ForEach(groups, id: \.key) { g in
            let p = P?[g.key]
            let n = p.flatMap { $0["accounts"].int } ?? g.rows.count
            let sm: String? = (p == nil || p!.isNull) ? nil : ((p!["remaining"].double ?? 0) > 0
                ? W.t(n > 1 ? "aiu.poolS" : "aiu.poolS1", ["n": "\(n)", "r": pnN(p!["remaining"].double ?? 0), "c": pnN(p!["capacity"].double ?? 0)]) : W.t("aiu.poolOut"))
            Section {
                row(W.t("aiu.pool." + g.key), sm ?? "", bold: true)
                ForEach(g.rows) { account($0) }
                if g.key == "gpt" { row(W.t("ai.bal"), snap?.gptCredits.map { Int($0).formatted() } ?? W.t("ai.unknown")) }
            } footer: { if g.key == "claude", g.rows.count > 1 { Text(W.t("aiu.h5note")) } }
        }
    }

    @ViewBuilder private func account(_ r: AIRow) -> some View {
        let p = r.week, out = p != nil && p! <= 0
        let f5 = p != nil && !out && r.fiveHourFull, b5 = f5 ? r.back : nil
        let w = (p == nil || out) ? 0 : max(0, min(100, p!))
        let notes = [r.weeklyReset.map { W.t("aiu.acct.reset", ["t": PanelsTime.dt($0 * 1000)]) },
                     r.fableUsedPct.map { W.t("aiu.acct.fable", ["n": "\(Int($0.rounded()))"]) },
                     f5 ? (b5 == nil ? W.t("ai.h5full0") : W.t("ai.h5full", ["t": PanelsTime.hmDay(b5! * 1000)])) : nil].compactMap { $0 }
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                KitMiddleEllipsis(r.name).font(.subheadline)
                Spacer(minLength: 4)
                Text(p == nil ? W.t("ai.unknown") : out ? W.t("ai.out") : W.t("ai.left", ["n": "\(Int(p!.rounded()))"]))
                    .font(.subheadline.monospacedDigit()).foregroundStyle(out ? KitColor.redInk : .primary).lineLimit(1).fixedSize()
            }
            KitBar(fraction: w / 100, color: KitColor.accentInk, height: 6).accessibilityHidden(true)
            if !notes.isEmpty { Text(notes.joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary) }
        }
        .accessibilityElement(children: .combine)
    }

    private func row(_ title: String, _ value: String, bold: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(bold ? .headline : .subheadline)
            Spacer(minLength: 8)
            Text(value).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.trailing)
        }
    }
    private func legend(_ c: Color, _ s: String) -> some View {
        HStack(spacing: 8) { Circle().fill(c).frame(width: 10, height: 10); Text(s).font(.footnote).foregroundStyle(.secondary) }
    }
}

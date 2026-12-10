// T-431 运行状况（结构树 P1–P3）：P1 一行摘要（按钮）、P2 弹层（窄档是面板，宽档贴着那一行弹出）、
// P3 List { 阻塞、待处理、在跑、…… } 。每节的取舍、字句照网页 pulse.js 的 cbPuBody／cbPuSaid／cbPuEta／cbPuQuota／cbPuSysH。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

private func pulseIcon(_ k: String) -> String {
    ["run": "arrow.triangle.2.circlepath", "queue": "tray.full", "send": "paperplane", "warn": "exclamationmark.triangle.fill", "wait": "hourglass", "noack": "bell.slash",
     "rdev": "chevron.left.forwardslash.chevron.right", "rproto": "pencil.and.ruler", "rops": "wrench.and.screwdriver", "rpm": "person.text.rectangle", "roth": "person", "chat": "text.bubble"][k] ?? "circle"
}

// P1
struct PulseRow: View {
    let d: PulseData
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                PulseDot(d: d)
                ViewThatFits(in: .horizontal) { counts(next: true); counts(next: false) }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 14).frame(minHeight: KitChrome.capsuleHeight)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: Capsule())
        .accessibilityLabel(W.t("cb.pu.title"))
        .accessibilityIdentifier("panels.pulse.row")
    }

    @ViewBuilder private func counts(next: Bool) -> some View {
        HStack(spacing: 10) {
            if let h = d.sysHead { Text(h).font(.subheadline.bold()).foregroundStyle(KitColor.redInk).lineLimit(1) }
            else if !d.blocked.isEmpty { Text(W.t("cb.pu.blkN", ["n": "\(d.blocked.count)"])).font(.subheadline.bold()).foregroundStyle(KitColor.orangeInk).lineLimit(1) }
            stat("run", d.cap.map { "\(d.running)／\($0)" } ?? "\(d.running)", d.cap.map { W.t("cb.pu.runCap", ["n": "\(d.running)", "w": "\($0)"]) } ?? W.t("cb.pu.run") + " \(d.running)")
            stat("queue", "\(d.queued)", W.t("cb.pu.queue") + " \(d.queued)")
            if next { stat("send", d.nextTrain, W.t("cb.pu.next") + " " + d.nextTrain) }
        }
        .fixedSize(horizontal: true, vertical: false)
    }
    private func stat(_ icon: String, _ text: String, _ label: String) -> some View {
        HStack(spacing: 4) { Image(systemName: pulseIcon(icon)).font(.footnote).foregroundStyle(.secondary); Text(text).font(.subheadline.monospacedDigit()) }
            .accessibilityElement(children: .ignore).accessibilityLabel(label)
    }
}

struct PulseDot: View {
    let d: PulseData
    var body: some View {
        if d.sysLevel != nil { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(KitColor.redInk) }
        else if !d.blocked.isEmpty { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(KitColor.orangeInk) }
        else { Circle().fill(KitColor.greenInk).frame(width: 10, height: 10) }
    }
}

// P2／P3
struct PulsePanel: View {
    let d: PulseData
    let board: PageJSON
    let openTicket: (String) -> Void
    let openWaiting: () -> Void
    @State private var parkOpen = false

    private var S: PulseSnap? { d.snap }
    private func tk(_ id: String) -> PageJSON? { board["tickets"].array.first { $0["id"].string == id } }

    var body: some View {
        List {
            if let h = d.sysHead {
                Section { Text(h).font(.subheadline.bold()).foregroundStyle(KitColor.redInk) }
            }
            // 阻塞：只放真出了问题的
            if !d.blocked.isEmpty {
                Section { ForEach(d.blocked) { o in ticketRow(o, top: nil, sub: [o.role.isEmpty ? nil : W.t("cb.pu.r." + o.role), since(o)].compactMap { $0 }.joined(separator: " · ")) } }
                header: { head("warn", "cb.pu.blk") }
            }
            // 待处理：他要做的事
            Section {
                ForEach(d.asks) { o in
                    if case .you(let act, let obj) = o.kind { ticketRow(o, top: PanelsRules.ask(o.ticket, act: act, obj: obj), sub: since(o)) }
                }
                if d.waitingForYou > 0 || d.asks.isEmpty {
                    Button(action: openWaiting) {
                        big("\(d.waitingForYou)", d.waitingForYou > 0 ? W.t("cb.pu.youN", ["n": ""]).trimmingCharacters(in: .whitespaces) : W.t("cb.pu.you0"), chevron: d.waitingForYou > 0)
                    }.buttonStyle(.plain).disabled(d.waitingForYou == 0)
                }
            } header: { head("wait", "cb.pu.you") }
            // 在跑
            Section {
                big(d.cap.map { "\(d.running)／" + W.t("cb.pu.cap", ["n": "\($0)"]) } ?? "\(d.running)", ([W.t("cb.pu.queue") + " \(d.queued)"] + (d.lanes?["doneLastHour"].int.map { [W.t("cb.pu.hour", ["n": "\($0)"])] } ?? [])).joined(separator: " · "))
                runDetail
                ForEach(whyLines, id: \.self) { Text($0).font(.footnote).foregroundStyle(.secondary) }
            } header: { head("run", "cb.pu.run") }
            if let S {
                said(S); eta(S)
            }
            Section {
                big(d.nextTrain, W.t("cb.pu.relN", ["n": "\(d.releasing.count)"]) + (d.releasing.isEmpty ? "" : " · " + d.releasing.joined(separator: " ")))
            } header: { head("send", "cb.pu.next") }
            if let S { quota(S); system(S) }
            // 暂缓：折叠、灰色，先只给个数
            if !d.parked.isEmpty {
                Section {
                    DisclosureGroup(isExpanded: $parkOpen) {
                        ForEach(d.parked) { o in ticketRow(o, top: nil, sub: [PanelsRules.parkWhy(o.kind), since(o)].filter { !$0.isEmpty }.joined(separator: " · ")) }
                    } label: {
                        HStack { Text(W.t("cb.pu.park")); Spacer(); KitCountBadge(d.parked.count) }
                    }
                }
                .foregroundStyle(.secondary)
            }
            Section {
                legend
            } header: { Text(W.t("cb.pu.legend")) }
        }
        .accessibilityIdentifier("panels.pulse.list")
    }

    // MARK: 小件

    private func head(_ icon: String, _ key: String, note: String? = nil) -> some View {
        HStack(spacing: 6) {
            Image(systemName: pulseIcon(icon))
            Text(W.t(key))
            if let note { Text(note).font(.caption).foregroundStyle(.secondary).textCase(nil) }
        }
        .font(.subheadline.weight(.semibold)).textCase(nil)
    }
    private func since(_ o: PulseItem) -> String { o.at.map { W.t("cb.pu.for", ["d": PanelsTime.dur(Date().timeIntervalSince1970 * 1000 - $0)]) } ?? "" }

    private func ticketRow(_ o: PulseItem, top: String?, sub: String) -> some View {
        Button { openTicket(o.ticket) } label: {
            VStack(alignment: .leading, spacing: 3) {
                if let top { Text(top).font(.footnote.bold()).foregroundStyle(KitColor.accentInk) }
                Text(o.ticket + " " + o.title).font(.subheadline.weight(.semibold)).lineLimit(2).multilineTextAlignment(.leading)
                if !sub.isEmpty { Text(sub).font(.footnote).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.leading) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("panels.pulse.ticket." + o.ticket)
    }

    private func big(_ number: String, _ caption: String, chevron: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(number).font(.title2.bold().monospacedDigit())
            Text(caption).font(.subheadline).foregroundStyle(.secondary)
            Spacer(minLength: 0)
            if chevron { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary) }
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder private var runDetail: some View {
        if let roles = d.lanes?["roles"].array, !roles.isEmpty {
            let shown = roles.filter { ($0["running"].int ?? 0) > 0 }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { ForEach(Array(shown.enumerated()), id: \.offset) { _, r in roleChip(r) } }
                VStack(alignment: .leading, spacing: 4) { ForEach(Array(shown.enumerated()), id: \.offset) { _, r in roleChip(r) } }
            }
        } else if d.running == 0 {
            Text(W.t("cb.pu.run0")).font(.footnote).foregroundStyle(.secondary)
        }
    }
    private func roleChip(_ r: PageJSON) -> some View {
        let k = PanelsRules.role(r["role"].text)
        return Label(W.t("cb.pu.r." + k) + " \(r["running"].int ?? 0)", systemImage: pulseIcon("r" + k)).font(.footnote).foregroundStyle(.secondary)
    }
    private var whyLines: [String] {
        guard let L = d.lanes else { return [] }
        var out: [String] = []
        if let nf = Optional(L["notFull"]), !nf.isNull { out.append(nf["reason"].string == "no_ready_work" ? W.t("cb.pu.idle") : W.t("cb.pu.limited")) }
        if let t = L["target"].int, let m = L["max"].int, t < m { out.append(W.t("cb.pu.narrow", ["w": "\(t)", "m": "\(m)"])) }
        return out
    }

    // MARK: 你最近的指示（cbPuSaid）
    @ViewBuilder private func said(_ S: PulseSnap) -> some View {
        let I = S.p["instructions"].array.filter { if case .object = $0 { return true }; return false }
        if !I.isEmpty {
            Section {
                ForEach(Array(I.enumerated()), id: \.offset) { _, x in
                    let k = ["reject", "request", "reply", "hold", "idea"].contains(x["kind"].text) ? x["kind"].text : "request"
                    let id = x["ticket"].string
                    let text = (W.t("cb.pu.k." + k)) + (id.map { " \($0)" } ?? "") + (x["text"].string.flatMap { $0.isEmpty ? nil : " 「\($0)」" } ?? "")
                    Button { if let id, tk(id) != nil { openTicket(id) } } label: {
                        HStack(alignment: .firstTextBaseline) {
                            Text(text).font(.subheadline).lineLimit(2).multilineTextAlignment(.leading)
                            Spacer(minLength: 6)
                            Text(instructionState(x)).font(.footnote).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.trailing)
                        }
                    }.buttonStyle(.plain)
                }
            } header: { head("chat", "cb.pu.said", note: S.updatedNote) }
        }
    }
    private func instructionState(_ x: PageJSON) -> String {
        let r = PanelsRules.role(x["role"].text)
        switch x["state"].string {
        case "waiting": return W.t("cb.pu.s.noack", ["d": PanelsTime.dur(Double(x["waitingMin"].int ?? 0) * 60_000)])
        case "running": return W.t("cb.pu.s.run", ["r": W.t("cb.pu.r." + r)])
        case "queued": return W.t("cb.pu.s.queue", ["n": x["queuePos"].int.map(String.init) ?? "?"])
        default: return W.t("cb.pu.s.ack")
        }
    }

    // MARK: 预计交付（cbPuTiming／cbPuEta）
    private struct Late { let byMin: Int; let median: Double }
    private func timing(_ x: PageJSON, at: Double) -> (owner: Double?, late: Late?) {
        var owner = x["ownerAt"].ms
        if owner != nil || x["noEta"].string == "blocked" { return (owner, nil) }
        var late: Late?, peak = 0.0
        let C = x["cards"].array
        for c in C {
            let start = c["startedAt"].ms, m = c["basis"]["medianMin"].double
            var eta = c["eta"].ms
            if c["status"].string == "running", let start, let m, m > 0 {
                eta = start + m * 60_000
                if at - start > 2 * m * 60_000 {
                    let byMin = Int(floor((at - eta!) / 60_000))
                    if late == nil || byMin > late!.byMin { late = Late(byMin: byMin, median: m) }
                }
            }
            peak = max(peak, eta ?? 0)
        }
        let allCovered = C.allSatisfy { $0["eta"].ms != nil || ($0["noEta"].string == "over_median" && $0["startedAt"].ms != nil && ($0["basis"]["medianMin"].double ?? 0) > 0) }
        if late == nil, x["noEta"].string == "over_median", peak > 0, allCovered {
            owner = peak
            if x["via"].string == "train" {
                let base = max(peak, at)
                let day = floor((base + 324e5) / 864e5) * 864e5 - 324e5
                owner = [7, 13, 19].map { day + Double($0) * 36e5 }.first { $0 >= base } ?? day + 864e5 + 7 * 36e5
            }
        }
        return (owner, late)
    }

    @ViewBuilder private func eta(_ S: PulseSnap) -> some View {
        let P = S.p, pz = P["paused"]
        let pt = pz["tickets"].array.compactMap { $0.string }, pp = pz["projects"].array.compactMap { $0.string }
        let rows: [(x: PageJSON, tk: PageJSON, o: Double?, late: Late?, k: PuKind?)] = P["tickets"].array.compactMap { x in
            guard let id = x["ticket"].string, let t = tk(id) else { return nil }
            let g = t["column"].string ?? t["state"].text
            if g == "done" || g == "dropped" || pt.contains(id) || pp.contains(t["project"].text) { return nil }
            let k: PuKind? = x["noEta"].string == "blocked" ? PulseData.classify(tk: t, id: id, why: x["blockedWhy"].text, x: x) : nil
            if k == .shipped { return nil }
            let q = timing(x, at: S.at)
            return (x, t, q.owner, q.late, k)
        }
        if !rows.isEmpty {
            let sorted = rows.sorted { a, b in
                let A = a.o != nil ? 0 : a.late != nil ? 1 : 2, B = b.o != nil ? 0 : b.late != nil ? 1 : 2
                if A != B { return A < B }
                if let ao = a.o, let bo = b.o, ao != bo { return ao < bo }
                return (a.late?.byMin ?? 0) > (b.late?.byMin ?? 0)
            }
            Section {
                ForEach(Array(sorted.prefix(12).enumerated()), id: \.offset) { _, o in etaRow(o) }
            } header: { head("queue", "cb.pu.eta", note: S.updatedNote) }
        }
    }
    private func etaRow(_ o: (x: PageJSON, tk: PageJSON, o: Double?, late: Late?, k: PuKind?)) -> some View {
        let x = o.x, id = o.tk["id"].text, C = x["cards"].array
        let run = C.first { $0["status"].string == "running" }, rdy = C.first { $0["status"].string == "ready" }, blk = C.first { $0["status"].string == "blocked" }
        let bk: PuKind? = (blk != nil && o.k != nil && o.k != .stuck) ? o.k : nil
        let right: (String, Color) = o.o.map { (W.t("cb.pu.at", ["t": PanelsTime.hm($0)]), Color.primary) }
            ?? o.late.map { (W.t("cb.pu.lateN", ["d": PanelsTime.dur(Double($0.byMin) * 60_000)]), KitColor.orangeInk) } ?? (W.t("cb.pu.noEta"), Color.secondary)
        var chip = ""
        if blk != nil && bk == nil { chip = W.t("cb.pu.why.blocked") + " · " + W.t("cb.pu.r." + PanelsRules.role(blk!["role"].text)) }
        else if case .you = bk { chip = W.t("cb.pu.you") }
        else if let run { chip = W.t("cb.pu.r." + PanelsRules.role(run["role"].text)) + " · " + W.t("cb.pu.st.run") }
        else if let rdy { chip = W.t("cb.pu.r." + PanelsRules.role(rdy["role"].text)) + " · " + W.t("cb.pu.st.queue", ["n": rdy["queuePos"].int.map(String.init) ?? "?"]) }
        var sub = ""
        if let bk { if case .you(let a, let ob) = bk { sub = PanelsRules.ask(id, act: a, obj: ob) } else { sub = PanelsRules.parkWhy(bk) } }
        else if x["noEta"].string == "blocked" { sub = W.t("cb.pu.why.blocked") }
        else if let late = o.late { sub = W.t("cb.pu.why.over", ["n": pnN(late.median)]) }
        else if let at = o.o { sub = x["via"].string == "train" ? W.t("cb.pu.via.train", ["t": PanelsTime.hm(at)]) : x["via"].string == "app" ? W.t("cb.pu.via.app") : "" }
        else { sub = W.t(["waiting_on_parent": "cb.pu.why.parent", "scheduled": "cb.pu.why.sched", "not_triaged": "cb.pu.why.triage", "no_history": "cb.pu.why.hist"][x["noEta"].text] ?? "cb.pu.noEta") }
        return Button { openTicket(id) } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(id + " " + o.tk["title"].text).font(.subheadline.weight(.semibold)).lineLimit(2).multilineTextAlignment(.leading)
                    Spacer(minLength: 6)
                    Text(right.0).font(.subheadline).foregroundStyle(right.1).lineLimit(1).fixedSize()
                }
                let line = [chip, sub].filter { !$0.isEmpty }.joined(separator: " · ")
                if !line.isEmpty { Text(line).font(.footnote).foregroundStyle(o.late != nil || (blk != nil && bk == nil) ? KitColor.orangeInk : .secondary).lineLimit(2).multilineTextAlignment(.leading) }
            }
        }.buttonStyle(.plain)
    }

    // MARK: 模型额度（cbPuQuota）
    @ViewBuilder private func quota(_ S: PulseSnap) -> some View {
        let Q = S.p["quota"], A = Q["accounts"].array
        if !A.isEmpty || !Q["gptBalance"].isNull {
            Section {
                ForEach(Array(A.enumerated()), id: \.offset) { _, a in
                    let ws = a["windows"].array.filter { $0["leftPct"].double != nil }
                    let m = ws.min { $0["leftPct"].double! < $1["leftPct"].double! }
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            KitMiddleEllipsis(a["name"].string ?? a["id"].text).font(.subheadline)
                            Spacer(minLength: 6)
                            Text(m.map(wtext) ?? W.t("cb.pu.q.none")).font(.subheadline).foregroundStyle(m == nil ? .secondary : .primary).lineLimit(1).fixedSize()
                        }
                        if let m {
                            let r = m["resetAt"].ms
                            let first = r.map { rr in W.t("cb.pu.q.reset", ["t": PanelsTime.hm(rr) + (rr - Date().timeIntervalSince1970 * 1000 > 864e5 ? " (" + PanelsTime.dt(rr).prefix(5).replacingOccurrences(of: "-", with: "/") + ")" : "")]) }
                            let rest = ws.filter { $0 != m }.map(wtext)
                            let line = ([first].compactMap { $0 } + rest).joined(separator: " · ")
                            if !line.isEmpty { Text(line).font(.footnote).foregroundStyle(.secondary) }
                        }
                    }
                }
                if let c = S.gptCredits { Text(W.t("cb.pu.q.bal", ["n": Int(c).formatted()])).font(.footnote).foregroundStyle(.secondary) }
            } header: { head("", "cb.pu.quota", note: S.updatedNote) }
        }
    }
    private func wtext(_ w: PageJSON) -> String {
        let n = "\(Int((w["leftPct"].double ?? 0).rounded()))"
        return w["key"].string == "5h" ? W.t("cb.pu.q.5h", ["n": n]) : w["key"].string == "fable_weekly" ? W.t("cb.pu.q.fable", ["n": n]) : W.t("cb.pu.q.week", ["n": n])
    }

    // MARK: 系统状态（cbPuSysH）
    @ViewBuilder private func system(_ S: PulseSnap) -> some View {
        let s = S.p["system"]
        if case .object = s {
            let bad = s["problems"].array.compactMap { $0.string }.filter { !s[$0].isNull && s[$0].bool != false }
            Section {
                Text(s["ok"].bool == true && bad.isEmpty ? W.t("cb.pu.sys.ok")
                     : (bad.map { k in
                         let st = s[k]["state"].text
                         return W.t("cb.pu.sys." + k) + " " + W.t("cb.pu.sys." + (st == "draining" ? "draining" : st == "stale" ? "stale" : "down"))
                     }.joined(separator: " · ").nonEmpty ?? W.t("cb.pu.q.none")))
                    .font(.subheadline).foregroundStyle(.secondary)
            } header: { head("", "cb.pu.sys", note: S.updatedNote) }
        }
    }

    // 图例
    private var legend: some View {
        let items: [(String, String)] = [("run", "cb.pu.run"), ("queue", "cb.pu.queue"), ("noack", "cb.pu.noack"), ("wait", "cb.pu.you"), ("send", "cb.pu.next"), ("warn", "cb.pu.blk"),
                                         ("rdev", "cb.pu.r.dev"), ("rproto", "cb.pu.r.proto"), ("rops", "cb.pu.r.ops"), ("rpm", "cb.pu.r.pm")]
        return FlowLayout(spacing: 12) {
            ForEach(items, id: \.0) { Label(W.t($0.1), systemImage: pulseIcon($0.0)).font(.footnote).foregroundStyle(.secondary) }
        }
    }
}

private extension String { var nonEmpty: String? { isEmpty ? nil : self } }

/// 横排放不下就折行（图例用）。
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, maxX: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > w { x = 0; y += rowH + spacing; rowH = 0 }
            x += s.width + spacing; rowH = max(rowH, s.height); maxX = max(maxX, x - spacing)
        }
        return CGSize(width: maxX, height: y + rowH)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX, x + s.width > bounds.maxX { x = bounds.minX; y += rowH + spacing; rowH = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing; rowH = max(rowH, s.height)
        }
    }
}

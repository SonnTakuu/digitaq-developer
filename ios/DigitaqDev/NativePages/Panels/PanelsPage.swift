// T-431 原生化·简报、运行状况与额度面板（结构树：kit-staging/handover/sdk-round-1206/Developer-简报、运行状况与额度面板/结构树.md）。
// 一页：NavigationStack { 简报页（B1）}，页头下面一行「运行状况行（P1）＋额度入口（Q1）」，点运行状况行出弹层（P2），点额度入口出检查器（Q2，窄档退成面板）。
// 开关 dq.native.page.panels（默认关＝网页版）。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct PanelsPage: View {
    let ctx: NativePageContext
    @State private var store: PanelsStore

    init(ctx: NativePageContext) {
        self.ctx = ctx
        _store = State(initialValue: PanelsStore(api: ctx.api))
    }

    var body: some View {
        PageStack(title: W.t("cb.page.digest")) {
            PanelsBody(ctx: ctx, store: store)
        }
    }
}

private struct PanelsBody: View {
    let ctx: NativePageContext
    let store: PanelsStore
    @Environment(\.pageTier) private var tier
    @State private var showPulse = false
    @State private var showQuota = false
    @AppStorage("dq.native.dgOpen") private var dgOpen = true

    /// 宽度够不够放一栏检查器：和网页 qSheet 同一个算法——检查器 400＋两侧留白 16，剩下的要 ≥280，不够改用面板（Duo 内屏竖 669 就是面板）。
    private var quotaAsSheet: Bool { tier.size.width < 400 + 16 + 280 }

    var body: some View {
        Group {
            switch store.phase {
            case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let m):
                ContentUnavailableView {
                    Label("没读到", systemImage: "exclamationmark.triangle")
                } description: { Text(m) } actions: {
                    Button(W.t("common.retry")) { Task { await store.load() } }.buttonStyle(.glass)
                }
            case .loaded: loaded
            }
        }
        .task {
            await store.load()
            while !Task.isCancelled {   // 网页每 60 秒刷一次额度，看板有变化就重读
                try? await Task.sleep(for: .seconds(60))
                if !Task.isCancelled { await store.refresh() }
            }
        }
    }

    @ViewBuilder private var loaded: some View {
        let d = store.pulse
        List {
            // Q1：运行状况那一行旁边独立的一颗额度；栏窄只留圈
            Section {
                HStack(spacing: 8) {
                    PulseRow(d: d) { showPulse = true }
                        .popover(isPresented: $showPulse, attachmentAnchor: .rect(.bounds), arrowEdge: .top) { pulseSheet(d) }
                    if store.showsQuota { QuotaEntry(pct: store.quotaPct) { showQuota = true } }
                }
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .listRowBackground(Color.clear)
            }
            DigestSections(store: store, ctx: ctx, open: $dgOpen)
        }
        .refreshable { await store.refresh() }
        .modifier(QuotaHost(isPresented: $showQuota, asSheet: quotaAsSheet) { quotaContent })
    }

    private var quotaContent: some View {
        NavigationStack {
            QuotaPanel(usage: store.usage, budget: store.budget, snap: PulseSnap(store.board["pulse"]))
                .navigationTitle(W.t("ai.title"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button(W.t("common.close"), systemImage: "xmark") { showQuota = false }.accessibilityIdentifier("panels.quota.close") } }
        }
    }

    // P2：窄档是整张面板，中宽档贴着那一行弹出（系统 popover 在紧凑宽度自动变面板）
    private func pulseSheet(_ d: PulseData) -> some View {
        NavigationStack {
            PulsePanel(d: d, board: store.board,
                       openTicket: { id in showPulse = false; ctx.openPage(.ticket, ["id": id], "/chat/list?ticket=\(id)") },
                       openWaiting: { showPulse = false; ctx.openWeb("/chat/list") })
                .navigationTitle(W.t("cb.pu.title"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { PulseDot(d: d) }
                    ToolbarItem(placement: .cancellationAction) { Button(W.t("common.close"), systemImage: "xmark") { showPulse = false }.accessibilityIdentifier("panels.pulse.close") }
                }
        }
        .frame(minWidth: 380, idealWidth: 440, minHeight: 520, idealHeight: 640)
        .presentationCompactAdaptation(.sheet)
    }
}

/// Q2：宽档尾侧栏（系统 .inspector），窄档退成底部面板。
private struct QuotaHost<Panel: View>: ViewModifier {
    @Binding var isPresented: Bool
    let asSheet: Bool
    @ViewBuilder let panel: () -> Panel
    func body(content: Content) -> some View {
        if asSheet {
            content.sheet(isPresented: $isPresented) { panel().presentationDetents([.medium, .large]) }
        } else {
            content.inspector(isPresented: $isPresented) { panel().inspectorColumnWidth(min: 320, ideal: 380, max: 440) }
        }
    }
}

// B2–B4：简报
private struct DigestSections: View {
    let store: PanelsStore
    let ctx: NativePageContext
    @Binding var open: Bool

    private var shown: Digest? { store.history?.viewing ?? (store.history == nil ? store.digest : nil) }

    var body: some View {
        if store.digestOff && store.history == nil {
            EmptyView()   // 网页：读不到就藏起整张卡
        } else {
            Section {
                DisclosureGroup(isExpanded: $open) {
                    controls
                    if let h = store.history, h.viewing == nil { historyRows(h) }
                    else if let d = shown { if let s = d.summary { Text(s).font(.subheadline) } }
                } label: {
                    HStack {
                        Text(W.t("dg.title")).font(.headline)
                        Spacer(minLength: 8)
                        Text(rangeText).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                .accessibilityIdentifier("panels.digest.fold")
            }
            if open, let d = shown {
                ForEach(d.projects) { p in projectSection(p) }
                if !d.judgments.isEmpty { judgments(d) }
                Section { Text(W.t("dg.total", ["a": "\(d.totals.done)", "b": "\(d.totals.advanced)", "c": "\(d.totals.lines)"])).font(.footnote).foregroundStyle(.secondary) }
                    .task(id: d.id) { await seenAfterDelay(d) }
            }
        }
    }

    private var rangeText: String {
        if let v = store.history?.viewing { return W.t("dg.rangeTo", ["a": Digest.hm(v.from), "b": Digest.hm(v.to)]) }
        if store.history != nil { return W.t("dg.hist") }
        guard let d = store.digest else { return "" }
        return store.range == .since ? W.t("dg.range", ["t": Digest.hm(d.from)]) : W.t("dg.rangeTo", ["a": Digest.hm(d.from), "b": Digest.hm(d.to)])
    }

    // 范围钮（今天／24 小时／按天回看；回看里是返回）
    @ViewBuilder private var controls: some View {
        HStack(spacing: 8) {
            if store.history != nil {
                Button { store.back() } label: { Label(W.t("dg.back"), systemImage: "chevron.left").lineLimit(1) }
                    .buttonStyle(.glass).accessibilityIdentifier("panels.digest.back")
            } else {
                rangeButton(W.t("dg.today"), .today)
                rangeButton(W.t("dg.h24"), .h24)
                Spacer(minLength: 4)
                Button { Task { await store.openHistory() } } label: { Text(W.t("dg.hist")).lineLimit(1) }
                    .buttonStyle(.glass).accessibilityIdentifier("panels.digest.hist")
            }
        }
        .buttonStyle(.borderless)
    }
    private func rangeButton(_ title: String, _ r: PanelsStore.Range) -> some View {
        let on = store.range == r
        return Button { Task { await store.setRange(r) } } label: { Text(title).lineLimit(1).fontWeight(on ? .semibold : .regular) }
            .buttonStyle(.glass).tint(on ? KitColor.accentFill : nil)
            .accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("panels.digest.range." + r.rawValue)
    }

    // 按天回看：日期列表／当天各份
    @ViewBuilder private func historyRows(_ h: PanelsStore.History) -> some View {
        if let day = h.day {
            if let items = h.items {
                if items.isEmpty { Text(W.t("dg.hist.none")).font(.subheadline).foregroundStyle(.secondary) }
                ForEach(Array(items.enumerated()), id: \.offset) { _, d in
                    Button { store.history?.viewing = d } label: {
                        HStack { Text(String(Digest.hm(d.to).suffix(5)) + " · " + W.t("dg.rangeTo", ["a": Digest.hm(d.from), "b": Digest.hm(d.to)])); Spacer(); Image(systemName: "chevron.right").font(.footnote) }
                    }.buttonStyle(.plain)
                }
            } else { ProgressView() }
            let _ = day
        } else if let days = h.days {
            if days.isEmpty { Text(W.t("dg.hist.none")).font(.subheadline).foregroundStyle(.secondary) }
            ForEach(days, id: \.self) { day in
                Button { Task { await store.openDay(day) } } label: { HStack { Text(day); Spacer(); Image(systemName: "chevron.right").font(.footnote) } }.buttonStyle(.plain)
            }
        } else { ProgressView() }
    }

    // B3：每项目一节、每类一组、每条一行（整行可点开工单）
    private func projectSection(_ p: DigestProject) -> some View {
        Section {
            if p.groups.isEmpty { Text(W.t("dg.none")).font(.subheadline).foregroundStyle(.secondary) }
            ForEach(p.groups) { g in
                Text(W.t("dg.g." + g.key)).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                ForEach(g.items) { f in
                    if let t = f.ticket {
                        Button { Task { await store.markSeen() }; ctx.openPage(.ticket, ["id": t], "/chat/list?ticket=\(t)") } label: {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(t).font(.footnote.bold().monospacedDigit()).padding(.horizontal, 8).padding(.vertical, 2).background(Capsule().fill(KitColor.accentInk.opacity(0.18)))
                                if let c = f.cardId { Text(c).font(.footnote.bold().monospacedDigit()).foregroundStyle(.secondary) }
                                Text(f.text).font(.subheadline).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }.buttonStyle(.plain).accessibilityIdentifier("panels.digest.item." + t)
                    } else { Text(f.text).font(.subheadline) }
                }
            }
        } header: { Text(p.label).font(.headline).textCase(nil) }
    }

    // B4：团队的判断（选项和主管对话里同一批）
    private func judgments(_ d: Digest) -> some View {
        Section {
            ForEach(d.judgments) { j in
                let a = store.answers[j.msgUid] ?? j.answer
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if let t = j.ticket { Text(t).font(.footnote.bold().monospacedDigit()).padding(.horizontal, 8).padding(.vertical, 2).background(Capsule().fill(KitColor.accentInk.opacity(0.18))) }
                        Text(j.why).font(.subheadline).lineLimit(3)
                    }
                    FlowLayout(spacing: 8) {
                        ForEach(Array(j.options.enumerated()), id: \.element.id) { i, o in
                            let on = a == o.key
                            Button { Task { await store.pick(j.msgUid, o.key) } } label: {
                                Label(o.label, systemImage: on ? "checkmark" : "circle").labelStyle(OptionLabel(showIcon: on)).lineLimit(1)
                            }
                            .buttonStyle(.glass).tint(on || (a == nil && i == 0) ? KitColor.accentFill : nil)
                            .disabled(a != nil && !on)
                        }
                        Button { ctx.openWeb("/chat/list") } label: { Text(W.t("sv.say")).lineLimit(1) }.buttonStyle(.glass)
                    }
                }
                .buttonStyle(.borderless)
            }
        } header: { Text(W.t("dg.judge", ["n": "\(d.judgments.count)"])).font(.headline).textCase(nil) }
    }

    private func seenAfterDelay(_ d: Digest) async {
        guard store.history == nil, store.range == .since, open else { return }
        try? await Task.sleep(for: .seconds(3))
        if !Task.isCancelled { await store.markSeen() }
    }
}

private struct OptionLabel: LabelStyle {
    let showIcon: Bool
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) { if showIcon { configuration.icon }; configuration.title }
    }
}

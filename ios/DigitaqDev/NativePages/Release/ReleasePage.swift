// T-431 版本页（rel）原生版，SwiftUI。结构对 结构树.md：
//   R1 页框（PageStack／PageSplit）  R2 外层 VStack  R3 三列（ViewThatFits：内容宽 ≥630 并排，否则上下叠）
//   R3.1 列头  R3.2 卡  R3.3 修复折叠（DisclosureGroup）  R4 版本栏（每产品下一版一行，点开 R5）
//   R5 版本详情（sheet）  R6 版本清单（台账，DisclosureGroup）  R7 拖卡到别的版本＝请 PM 加急／缓发（draggable／dropDestination）
// 另有「清单」看法（网页默认看法）：开发顺序＋待处理＋其余在办，列表＋详情两栏（PageSplit）。
// 外观只用 DigitaqPageKit／DigitaqChatKit 的共用件（kitPanel、KitChip、KitStageBar、KitProgressBar、PageStack／PageSplit）。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

private typealias PK = DigitaqChatKit.KitColor   // App 的 Shared/KitTokens 里还有一个同名的（Color 型），这里取共用包的

private struct RVKey: Identifiable { let id: String }

struct ReleasePage: View {
    let ctx: NativePageContext
    @State private var data: RVData?
    @State private var failure: String?
    @AppStorage("dq-rv-view") private var mode = "list"
    @State private var kept: [String: String] = (UserDefaults.standard.dictionary(forKey: "dq-rv-kept") as? [String: String]) ?? [:]
    @State private var sheet: RVKey?
    @State private var selection: RVTodoRow?
    @State private var busy: Set<String> = []
    @State private var notice: String?
    @State private var folds: [String: Bool] = [:]

    private var logic: RVLogic? {
        data.map { RVLogic(tickets: $0.board.tickets, products: $0.board.products, projects: $0.projects, kept: kept) }
    }
    private var refresh: PageAction { PageAction(id: "release.refresh", title: "刷新", systemImage: "arrow.clockwise") { Task { await reload() } } }

    var body: some View {
        Group {
            if let data, let logic {
                if mode == "cols" { cols(data, logic) } else { list(data, logic) }
            } else {
                PageStack(title: "版本", actions: [refresh]) {
                    if let failure {
                        ContentUnavailableView {
                            Label("没读到", systemImage: "exclamationmark.triangle")
                        } description: { Text(failure) } actions: {
                            Button("重试") { Task { await reload() } }.buttonStyle(.glass)
                        }
                    } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
                }
            }
        }
        .task { await reload() }
        .alert("没成功", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("好") { notice = nil }
        } message: { Text(notice ?? "") }
    }

    private func reload() async {
        do { data = try await RVData.load(ctx.api); failure = nil }
        catch let e as PageAPIError { if data == nil { failure = e.message.isEmpty ? e.code : e.message } }
        catch { if !(error is CancellationError), data == nil { failure = error.localizedDescription } }
    }

    private var modePicker: some View {
        Picker("版本页看法", selection: $mode) {
            Text("清单").tag("list")
            Text("按版本分栏").tag("cols")
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("release.mode")
    }

    private func openTicket(_ id: String) { ctx.openPage(.ticket, ["id": id], "/?ticket=\(id)") }

    // MARK: 写（POST /api/tickets/<id>/…，同网页）

    private func write(_ id: String, _ path: String, _ json: [String: Any]? = nil) {
        guard !busy.contains(id) else { return }
        busy.insert(id)
        Task {
            defer { busy.remove(id) }
            do { try await ctx.api.perform("POST", "/api/tickets/\(id)\(path)", json: json ?? [:]); await reload() }
            catch let e as PageAPIError { notice = e.message.isEmpty ? e.code : e.message }
            catch { notice = error.localizedDescription }
        }
    }
    private func ask(_ id: String, _ action: String) { write(id, "/release-request", ["action": action]) }
    private func keep(_ s: RVLogic.Suggestion) {
        kept[s.ticket.id] = s.to
        UserDefaults.standard.set(kept, forKey: "dq-rv-kept")
        notice = "好，继续等；再返工或再拖一倍才会再提"
    }

    // MARK: 清单看法（两栏）

    @ViewBuilder private func list(_ data: RVData, _ logic: RVLogic) -> some View {
        PageSplit(title: "版本", actions: [refresh], selection: $selection) {
            Section { modePicker }.listRowBackground(Color.clear).listRowInsets(.init(top: 4, leading: 0, bottom: 4, trailing: 0))
            if let todo = data.todo {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("你交代的 \(todo.total) 件还没办结 · 待处理 \(todo.pending.count + todo.steps.filter { $0.state == "pending" }.count) 件").font(.subheadline.weight(.semibold))
                        Text("共 \(todo.stepsTotal) 步 · 已完成 \(todo.stepsDone) 步 · 预计终点 \(todo.endAt.map { RVText.when($0, dayOnly: true) } ?? "预估暂缺")")
                            .font(.footnote).foregroundStyle(.secondary)
                        KitProgressBar(todo.stepsTotal == 0 ? 0 : Double(todo.stepsDone) / Double(todo.stepsTotal))
                    }
                }
                todoSection("待处理", "\(todo.pending.count) 件", todo.pending, todo.etaOk)
                todoSection("开发顺序 1–\(todo.stepsTotal)", "完成 \(todo.stepsDone) 步", todo.steps, todo.etaOk)
                todoSection("其余在办", "\(todo.rest.count) 件 · 按预计完成先后", todo.rest, todo.etaOk)
                Section {
                    Text(todo.etaOk ? "数据截至 \(todo.asof ?? "")。预计时间由排程程序每 10 分钟算一次，这里只读不改。" : "预估暂缺：排程表暂时读不到或已过期，工单和状态仍是最新的。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            } else {
                Section { Text(data.todoFailed ? "清单暂时读不到，稍后再试。" : "正在读取清单…").foregroundStyle(.secondary) }
            }
        } detail: { row in
            TodoDetail(row: row, logic: logic, ok: data.todo?.etaOk ?? false, open: openTicket)
        } empty: {
            ContentUnavailableView("选一项看详情", systemImage: "list.bullet.rectangle")
        }
        .refreshable { await reload() }
    }

    @ViewBuilder private func todoSection(_ title: String, _ sub: String, _ rows: [RVTodoRow], _ ok: Bool) -> some View {
        if !rows.isEmpty {
            Section {
                ForEach(rows, id: \.self) { r in
                    if (r.ids ?? (r.id.map { [$0] } ?? [])).isEmpty { TodoRowView(row: r, logic: nil, ok: ok) }
                    else { NavigationLink(value: r) { TodoRowView(row: r, logic: logic, ok: ok) }.accessibilityIdentifier("release.todo.\(r.step.map(String.init) ?? r.id ?? "")") }
                }
            } header: { HStack { Text(title); Text(sub).font(.caption).foregroundStyle(.secondary) } }
        }
    }

    // MARK: 按版本分栏看法

    @ViewBuilder private func cols(_ data: RVData, _ logic: RVLogic) -> some View {
        let P = logic.projects.filter { logic.rel($0.id) != nil }
        let all = P.count != 1
        let one = P.count == 1 ? P[0] : nil
        let R1 = one.flatMap { logic.rel($0.id) }
        PageStack(title: "版本", actions: [refresh]) {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {   // R2
                    modePicker
                    Text(R1.map { "版本号按发版规则自动排，不用设置：\(one!.name) 现在正式版 \($0.cur)，下一版就是 \($0.seq[0])，再下一版 \($0.seq[1])；\($0.seq[2]) 只在你指定大改时才有。PM 只管哪张卡排进哪一版 · 按住新功能卡拖到别的版本，就是请 PM 缓发或加急"
                        } ?? "版本号按发版规则自动排，不用设置：每个产品的下一版＝新号 0.2.(n+1)、再下一版 0.2.(n+2)；下一大版本只在你指定大改时才有。PM 只管哪张卡排进哪一版 · 按住新功能卡拖到别的版本，就是请 PM 缓发或加急")
                        .font(.footnote).foregroundStyle(.secondary)
                    if P.contains(where: { logic.rel($0.id)?.stale == true }) {
                        Text("正式版本号这会儿读不到，用的是上次读到的").font(.footnote).foregroundStyle(.secondary)
                    }
                    versionBar(logic)   // R4
                    ForEach(logic.hotTickets(P)) { t in
                        VStack(alignment: .leading, spacing: 6) {
                            card(t, logic, inColumn: true)
                            Text("完全用不了的问题：只修这一个，修好马上单独发，不等 \(logic.rel(t.project)?.seq[0] ?? "")").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    ViewThatFits(in: .horizontal) {   // R3
                        HStack(alignment: .top, spacing: 12) { ForEach(0..<3, id: \.self) { column($0, P, all, logic).frame(minWidth: 202, idealWidth: 202, maxWidth: .infinity, alignment: .top) } }
                        VStack(alignment: .leading, spacing: 12) { ForEach(0..<3, id: \.self) { column($0, P, all, logic) } }
                    }
                    ledger(logic)   // R6
                }
                .padding(.horizontal, KitChrome.margin).padding(.bottom, 24)
            }
            .refreshable { await reload() }
            .sheet(item: $sheet) { key in
                if let row = logic.row(key.id) {
                    RVSheet(row: row, logic: logic, take: { write($0, "/release-suggest/accept") }, undo: { write($0, "/release-suggest/undo") },
                            keep: keep, open: { id in sheet = nil; openTicket(id) })
                        .presentationDetents([.medium, .large])
                        .presentationDragIndicator(.visible)
                }
            }
        }
    }

    // R4：版本栏
    @ViewBuilder private func versionBar(_ logic: RVLogic) -> some View {
        let rows = logic.rows()
        if !rows.isEmpty {
            VStack(spacing: 8) {
                ForEach(rows) { r in
                    Button { sheet = RVKey(id: r.key) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Circle().fill(projectColor(r.project, logic)).frame(width: 9, height: 9)
                                Text(r.name).font(.subheadline.weight(.semibold))
                                Spacer(minLength: 6)
                                Text("\(r.pct)%").font(.subheadline.weight(.semibold).monospacedDigit())
                                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
                            }
                            KitProgressBar(Double(r.pct) / 100)
                            Text(flags(r, logic)).font(.caption).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.leading)
                        }
                        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                        .kitPanel()
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("release.row.\(r.key)")
                }
            }
        }
    }

    private func flags(_ r: RVRow, _ logic: RVLogic) -> String {
        let you = r.tickets.filter { $0.g == "wait" }.count
        let bl = r.tickets.filter(logic.stuck)
        var parts: [String] = []
        if you > 0 { parts.append("待处理 \(you)") }
        parts += bl.map { "\($0.id) 阻塞" }
        return (parts.isEmpty ? (r.pct >= 100 ? "已就绪" : "正常推进") : parts.joined(separator: "　")) + " · " + logic.pkg(r.project, r.version)
    }

    private func projectColor(_ p: String, _ logic: RVLogic) -> Color {
        let pal = [PK.av2a, PK.av3a, PK.av1a, PK.av4a, PK.av6a]
        return Color(uiColor: pal[(logic.projects.firstIndex { $0.id == p } ?? 0) % pal.count])
    }

    // R3.1 列
    @ViewBuilder private func column(_ i: Int, _ P: [RVProject], _ all: Bool, _ logic: RVLogic) -> some View {
        let tone = [PK.accentInk, PK.orangeInk, PK.av4a].map { Color(uiColor: $0) }[i]
        let secs = P.map { (p: $0, L: logic.shownIn($0.id, slot: i)) }
        let n = secs.reduce(0) { $0 + $1.L.count }
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Circle().fill(tone).frame(width: 9, height: 9)
                if P.count == 1, let R = logic.rel(P[0].id) {
                    Text(R.seq[i]).font(.headline.monospacedDigit())
                    Text(RVText.slot[i] + (i == 2 ? " · 你指定大改才有" : "")).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                } else {
                    Text(RVText.slot[i]).font(.headline)
                    if i == 2 { Text("你指定大改才有").font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer(minLength: 0)
                KitCountBadge(n)
            }
            .accessibilityElement(children: .combine)
            ForEach(secs, id: \.p.id) { s in section(i, s.p, s.L, all, logic) }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .kitPanel()
        .accessibilityIdentifier("release.col.\(i)")
    }

    // R3 里一个产品的一段
    @ViewBuilder private func section(_ i: Int, _ p: RVProject, _ L: [RVTicket], _ all: Bool, _ logic: RVLogic) -> some View {
        let R = logic.rel(p.id)!
        let v = R.seq[i]
        let M = logic.members(p.id, v)
        let fixes = L.filter(logic.isFix)
        VStack(alignment: .leading, spacing: 8) {
            if all {
                HStack(spacing: 6) {
                    Circle().fill(projectColor(p.id, logic)).frame(width: 8, height: 8)
                    Text(p.name + " " + v).font(.subheadline.weight(.semibold))
                    if i == 0 { Text("现在正式版 \(R.cur)").font(.caption).foregroundStyle(.secondary) }
                }
            }
            if i == 0 && !M.isEmpty {
                Button { sheet = RVKey(id: p.id) } label: {
                    HStack(spacing: 8) {
                        Text("这一版进度").font(.footnote)
                        KitProgressBar(Double(logic.pct(M)) / 100)
                        Text("\(logic.pct(M))%").font(.footnote.weight(.semibold).monospacedDigit())
                    }
                }.buttonStyle(.plain)
                Text(logic.pkg(p.id, v)).font(.caption).foregroundStyle(.secondary)
            } else {
                Text(M.isEmpty ? "还没排卡" : "\(M.count) 张 · \(logic.pkg(p.id, v))").font(.caption).foregroundStyle(.secondary)
            }
            if !fixes.isEmpty {   // R3.3
                DisclosureGroup(isExpanded: Binding(get: { folds["\(p.id)|\(v)"] ?? false }, set: { folds["\(p.id)|\(v)"] = $0 })) {
                    VStack(spacing: 8) { ForEach(fixes) { card($0, logic, inColumn: true) } }.padding(.top, 6)
                } label: {
                    HStack(spacing: 8) {
                        KitChip("修复", tint: Color(uiColor: PK.orangeInk))
                        Text("本版修复 \(fixes.count) 项").font(.subheadline.weight(.semibold))
                        Spacer(minLength: 0)
                        Text("\(logic.pct(fixes))%").font(.footnote.monospacedDigit())
                    }
                }
                .accessibilityIdentifier("release.fix.\(p.id).\(v)")
            }
            ForEach(L.filter { !logic.isFix($0) }) { card($0, logic, inColumn: true) }
        }
        .dropDestination(for: String.self) { ids, _ in   // R7
            guard let id = ids.first, let t = logic.tickets.first(where: { $0.id == id }), t.project == p.id, logic.canMove(t) else { return false }
            let asked = logic.status(t) == "asked"
            if asked && v == t.release { ask(id, "cancel"); return true }
            if v != logic.shown(t) && v != t.release { ask(id, (R.seq.firstIndex(of: v) ?? 0) < logic.idx(t) ? "urgent" : "defer"); return true }
            return false
        }
    }

    // R3.2 卡
    @ViewBuilder private func card(_ t: RVTicket, _ logic: RVLogic, inColumn: Bool) -> some View {
        TicketCard(t: t, logic: logic, inColumn: inColumn, open: openTicket,
                   ask: ask, take: { write($0, "/release-suggest/accept") }, undo: { write($0, "/release-suggest/undo") }, keep: keep)
            .modifier(DragIf(enabled: logic.canMove(t), id: t.id))
    }

    // R6 台账
    @ViewBuilder private func ledger(_ logic: RVLogic) -> some View {
        let P = logic.products.filter { x in logic.projects.contains { $0.id == x.id } }
        if !P.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(P, id: \.id) { x in
                    let G = logic.ledgerGroups(x)
                    let firstOld = G.firstIndex { !$0.isNew }
                    let m: String? = {
                        guard let i = firstOld else { return nil }
                        var m = G[i].version
                        if x.era != "new", let lv = RVLogic.v(x.prodVersion), let mv = RVLogic.v(m), RVLogic.cmp(lv, mv) > 0 { m = x.prodVersion! }
                        return m
                    }()
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 6) {
                            Circle().fill(projectColor(x.id, logic)).frame(width: 8, height: 8)
                            Text(logic.projectName(x.id)).font(.subheadline.weight(.semibold))
                            Text(x.prodVersion.map { "现在正式版 \($0)" } ?? "还没有正式版").font(.caption).foregroundStyle(.secondary)
                        }
                        if G.isEmpty { Text("还没排卡").font(.caption).foregroundStyle(.secondary) }
                        ForEach(Array(G.enumerated()), id: \.element.id) { j, g in
                            if j == firstOld, j > 0, let m { Text("以下是旧版本号（到 \(m) 为止）").font(.caption).foregroundStyle(.secondary).padding(.top, 4) }
                            ledgerGroup(x, g, logic)
                        }
                    }
                    .padding(12).frame(maxWidth: .infinity, alignment: .leading).kitPanel()
                    .accessibilityIdentifier("release.ledger.\(x.id)")
                }
            }
        }
    }

    @ViewBuilder private func ledgerGroup(_ x: RVProduct, _ g: RVLogic.LedgerGroup, _ logic: RVLogic) -> some View {
        let key = x.id + "|" + g.version
        let states = g.tickets.map(logic.ledgerState)
        let done = (!g.tickets.isEmpty && !states.contains("run") && !states.contains("plan")) || (g.tickets.isEmpty && x.prodVersion == g.version)
        DisclosureGroup(isExpanded: Binding(get: { folds[key] ?? !done }, set: { folds[key] = $0 })) {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(g.tickets) { t in
                    Button { openTicket(t.id) } label: {
                        HStack(spacing: 8) {
                            ledgerIcon(logic.ledgerState(t))
                            Text(t.id).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            Text(t.title).font(.subheadline).lineLimit(2).multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                        }
                    }.buttonStyle(.plain)
                }
            }.padding(.top, 4)
        } label: {
            HStack(spacing: 8) {
                Text(g.version + (x.prodVersion == g.version ? " · 现在正式版" : "")).font(.subheadline.weight(.semibold).monospacedDigit())
                Spacer(minLength: 0)
                if g.tickets.isEmpty { Text("还没排卡").font(.caption).foregroundStyle(.secondary) }
                ForEach(["live", "run", "plan"], id: \.self) { s in
                    let n = states.filter { $0 == s }.count
                    if n > 0 { HStack(spacing: 2) { ledgerIcon(s); Text("\(n)").font(.caption.monospacedDigit()) } }
                }
            }
        }
        .accessibilityIdentifier("release.ledger.\(key)")
    }

    private func ledgerIcon(_ s: String) -> some View {
        let (name, c): (String, UIColor) = s == "live" ? ("checkmark.circle", PK.greenInk) : s == "run" ? ("arrow.triangle.2.circlepath", PK.accentInk) : ("hourglass", PK.orangeInk)
        return Image(systemName: name).font(.footnote).foregroundStyle(Color(uiColor: c)).accessibilityLabel(s == "live" ? "已上线" : s == "run" ? "进行中" : "排好没开始")
    }
}

/// 能挪的单才可拖（修复、紧急补丁不可拖）。
private struct DragIf: ViewModifier {
    let enabled: Bool; let id: String
    func body(content: Content) -> some View { if enabled { content.draggable(id) } else { content } }
}

// MARK: 卡（首页看板卡的版本页样子：类型／版本胶囊、五段进度、现在、请求行）

private struct TicketCard: View {
    let t: RVTicket
    let logic: RVLogic
    let inColumn: Bool
    let open: (String) -> Void
    let ask: (String, String) -> Void
    let take: (String) -> Void
    let undo: (String) -> Void
    let keep: (RVLogic.Suggestion) -> Void

    var body: some View {
        let info = logic.info(t)
        let st = logic.status(t)
        let sug = logic.suggestion(t)
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                chips(st, sug != nil)
                Spacer(minLength: 0)
                Text(t.id).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            }
            Text(t.title).font(.subheadline.weight(.semibold)).lineLimit(3).multilineTextAlignment(.leading)
            if let info {
                KitStageBar(info.stages.map { .init(weight: $0.weight, fill: $0.fill) }, percent: info.pct,
                            label: "进度 \(info.pct)%，在\(RVText.stageName[info.stageKey] ?? "")")
                nowLine(info)
            }
            if let sug {
                Text("\(sug.why)延到 \(sug.to)，这一版马上到 \(sug.after)%。").font(.footnote)
                HStack(spacing: 8) {
                    KitCapsule("延到下一版") { take(t.id) }
                    KitCapsule("继续等") { keep(sug) }
                }
            } else if let line = requestLine(st) {
                Text(line).font(.footnote).foregroundStyle(.secondary)
                if let b = button(st) { KitCapsule(b.0) { b.1() } }
            } else if let b = button(st) {
                Text(effect()).font(.footnote).foregroundStyle(.secondary)
                KitCapsule(b.0) { b.1() }
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .kitPanel()
        .contentShape(RoundedRectangle(cornerRadius: KitShape.card, style: .continuous))
        .onTapGesture { open(t.id) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("release.card.\(t.id)")
    }

    @ViewBuilder private func chips(_ st: String, _ hasSug: Bool) -> some View {
        let fix = logic.isFix(t)
        KitChip(fix ? "修复" : t.type == "change" ? "修改" : "新功能", tint: Color(uiColor: fix ? PK.orangeInk : PK.accentInk))
        if let rl = t.release {
            if logic.carried(t) { KitChip("顺延自 \(rl)", tint: Color(uiColor: PK.orangeInk)) }
            else if logic.hot(t) { KitChip("紧急补丁 \(rl)", tint: Color(uiColor: PK.redInk)) }
            else if !inColumn { KitChip(rl) }
        }
        if t.appBuild == true && t.g != "done" { KitChip("出 App 包") }
        if inColumn { KitChip(t.g == "wait" ? "待处理" : t.g == "queue" ? "排队中" : t.g == "done" ? "已结单" : "进行中", tint: Color(uiColor: t.g == "wait" ? PK.orangeInk : PK.ink2Ink)) }
        if t.g != "done" {
            switch st {
            case "asked": KitChip("已请求 · PM 安排中", tint: Color(uiColor: PK.orangeInk))
            case "took": KitChip("已延", tint: Color(uiColor: PK.greenInk))
            case "moved": KitChip(logic.idx(t) >= 0 && logic.idx(t) < logic.idx(t, t.releaseFrom) ? "已加急" : "已缓发", tint: Color(uiColor: PK.greenInk))
            default: if hasSug { KitChip("在拖这一版", tint: Color(uiColor: PK.orangeInk)) }
            }
        }
    }

    private func nowLine(_ i: RVInfo) -> some View {
        var s = t.g == "done" ? "已结单" : t.g == "queue" ? "排队中" : RVText.stepName[t.step ?? ""] ?? (t.step ?? "")
        if t.g == "wait" { s += " · 待你处理" }
        if let w = t.workload?.text, !w.isEmpty { s += " · " + w }
        if logic.stuck(t) { s += " · 阻塞" + (t.workload?.stuck.map { $0.isEmpty ? "" : " " + $0 } ?? "") }
        if i.rework { s += " · 返工中" }
        return Text(s).font(.caption).foregroundStyle(.secondary).lineLimit(2)
    }

    private func requestLine(_ st: String) -> String? {
        let r = t.releaseRequest
        let note = (r?.note).flatMap { $0.isEmpty ? nil : " · PM：\($0)" } ?? ""
        switch st {
        case "asked": return (r?.action == "urgent" ? "已请求加急进 \(logic.shown(t) ?? "")" : "已请求缓发到 \(logic.shown(t) ?? "")") + " · PM 调整后生效"
        case "took": return "已延到 \(t.release ?? "") · 原定 \(t.releaseFrom ?? "")"
        case "moved": return (logic.idx(t) >= 0 && logic.idx(t) < logic.idx(t, t.releaseFrom) ? "已加急" : "已缓发") + " · 原定 \(t.releaseFrom ?? "")" + note
        case "refused": return "PM 没改，还在 \(t.release ?? "")" + note
        default: return nil
        }
    }

    private func button(_ st: String) -> (String, () -> Void)? {
        guard let R = logic.rel(t.project) else { return nil }
        let i = logic.idx(t)
        if st == "asked" { return ("撤回", { ask(t.id, "cancel") }) }
        if st == "took" { return ("改回", { undo(t.id) }) }
        guard logic.canMove(t) else { return nil }
        if st == "moved", let f = t.releaseFrom {
            let j = logic.idx(t, f)
            if j >= 0 && j != i { return ("改回", { ask(t.id, j < i ? "urgent" : "defer") }) }
        }
        if i == 0 { return R.seq.count > 1 && (logic.info(t)?.pct ?? 0) < 100 ? ("缓发", { ask(t.id, "defer") }) : nil }
        return ("加急", { ask(t.id, "urgent") })
    }

    private func effect() -> String {
        guard let R = logic.rel(t.project) else { return "" }
        let L = logic.members(t.project, R.seq[0]), now = logic.pct(L)
        if t.release == R.seq[0] {
            let n = logic.pct(L.filter { $0.id != t.id })
            return n > now ? "缓发它，这一版马上到 \(n)%" : "缓发它，这一版的进度不会更快"
        }
        return "加急进 \(R.seq[0])，这一版会是 \(logic.pct(L + [t]))%"
    }
}

// MARK: R5 版本详情

private struct RVSheet: View {
    let row: RVRow
    let logic: RVLogic
    let take: (String) -> Void
    let undo: (String) -> Void
    let keep: (RVLogic.Suggestion) -> Void
    let open: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var fixOpen = false

    var body: some View {
        let sug = logic.suggestionOf(row.project)
        let fx = row.tickets.filter(logic.isFix)
        let ft = row.tickets.filter { !logic.isFix($0) }.sorted { (logic.info($0)?.pct ?? 0) > (logic.info($1)?.pct ?? 0) }
        let moved = logic.tickets.filter { $0.project == row.project && logic.alive($0) && logic.status($0) == "took" && $0.releaseFrom == row.version }
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .firstTextBaseline) {
                            Text("\(row.pct)%").font(.title2.weight(.bold).monospacedDigit())
                            Text(flagText).font(.footnote).foregroundStyle(.secondary)
                        }
                        KitProgressBar(Double(row.pct) / 100)
                        Text("待满足的发布条件：" + need).font(.footnote)
                    }
                }
                if let sug {
                    Section {
                        Text("\(sug.why)延到 \(sug.to)，这一版马上到 \(sug.after)%。").font(.footnote)
                        HStack { KitCapsule("延到下一版") { take(sug.ticket.id) }; KitCapsule("继续等") { keep(sug) } }
                    }
                }
                ForEach(moved) { t in
                    Section {
                        Text("\(t.id) 已延到 \(t.release ?? "") · 原定 \(row.version)").font(.footnote)
                        KitCapsule("改回") { undo(t.id) }
                    }
                }
                Section {
                    if !fx.isEmpty {
                        DisclosureGroup(isExpanded: $fixOpen) {
                            ForEach(fx) { tkRow($0) }
                        } label: {
                            HStack { KitChip("修复", tint: Color(uiColor: PK.orangeInk)); Text("本版修复 \(fx.count) 项").font(.subheadline.weight(.semibold)); Spacer(); Text("\(logic.pct(fx))%").font(.footnote.monospacedDigit()) }
                        }
                    }
                    ForEach(ft) { tkRow($0) }
                }
            }
            .navigationTitle(row.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } } }
        }
        .accessibilityIdentifier("release.sheet")
    }

    private func tkRow(_ t: RVTicket) -> some View {
        Button { open(t.id) } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack { Text(t.id).font(.caption.monospacedDigit()).foregroundStyle(.secondary); Text(t.title).font(.subheadline.weight(.semibold)).lineLimit(2).multilineTextAlignment(.leading) }
                if let i = logic.info(t) {
                    KitStageBar(i.stages.map { .init(weight: $0.weight, fill: $0.fill) }, percent: i.pct, label: "进度 \(i.pct)%")
                    Text((t.g == "queue" ? "排队中" : RVText.stepName[t.step ?? ""] ?? "") + (t.workload?.text.map { $0.isEmpty ? "" : " · " + $0 } ?? "") + (logic.stuck(t) ? " · 阻塞" : ""))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }.buttonStyle(.plain)
    }

    private var flagText: String {
        let you = row.tickets.filter { $0.g == "wait" }.count
        let bl = row.tickets.filter(logic.stuck)
        var p: [String] = []
        if you > 0 { p.append("待处理 \(you)") }
        p += bl.map { "\($0.id) 阻塞" }
        return (p.isEmpty ? (row.pct >= 100 ? "已就绪" : "正常推进") : p.joined(separator: "　")) + " · " + logic.pkg(row.project, row.version)
    }

    private var need: String {
        var c: [String: Int] = [:]
        for t in row.tickets {
            if t.g == "wait" { c["you", default: 0] += 1 }
            else if let k = logic.info(t)?.stageKey { c[k == "proto" ? "plan" : k, default: 0] += 1 }
        }
        let names: [(String, String)] = [("plan", "项在出方案"), ("build", "项在制作"), ("check", "项待合并发布"), ("ship", "项待发布"), ("you", "项待审阅")]
        let p = names.compactMap { n in c[n.0].map { "\($0) \(n.1)" } }
        return p.isEmpty ? "已满足发布条件" : p.joined(separator: " ")
    }
}

// MARK: 清单的行与详情

private struct TodoRowView: View {
    let row: RVTodoRow
    let logic: RVLogic?
    let ok: Bool
    var body: some View {
        let r = RVText.right(row, ok: ok)
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).foregroundStyle(tint).frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text((row.step.map { (row.cont == true ? "第 \($0) 步续 " : "第 \($0) 步 ") } ?? "") + row.title + ((row.ids?.count ?? 0) > 1 ? "（共 \(row.ids!.count) 张）" : ""))
                    .font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(meta).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                if !r.note.isEmpty { Text(r.note).font(.caption).foregroundStyle(r.late ? Color(uiColor: PK.redInk) : .secondary).lineLimit(2) }
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 2) {
                Text(RVText.todoState[row.state] ?? row.state).font(.caption.weight(.medium)).foregroundStyle(tint)
                if !r.when.isEmpty { Text(r.when).font(.caption).foregroundStyle(.secondary) }
                if r.late { Text("延迟").font(.caption).foregroundStyle(Color(uiColor: PK.redInk)) }
            }
        }
        .accessibilityElement(children: .combine)
    }
    private var meta: String {
        let ids = row.ids ?? (row.id.map { [$0] } ?? [])
        let idt = ids.count > 2 ? "\(ids.first!)～\(ids.last!.dropFirst(2))" : ids.joined(separator: "、")
        let P = Array(NSOrderedSet(array: (row.projects ?? (row.project.map { [$0] } ?? [])).map { logic?.projectName($0) ?? $0 })).compactMap { $0 as? String }.joined(separator: "／")
        let V = row.releases ?? (row.release.map { [$0] } ?? [])
        return [idt, P + (V.isEmpty ? "" : " " + (V.count > 1 ? "\(V.first!)～\(V.last!)" : V[0]))].filter { !$0.isEmpty }.joined(separator: " · ")
    }
    private var icon: String {
        switch row.state { case "completed": "checkmark.circle"; case "running": "arrow.triangle.2.circlepath"; case "queued": "hourglass"; case "pending-release": "paperplane"; case "blocked": "exclamationmark.octagon"; default: "person.crop.circle.badge.questionmark" }
    }
    private var tint: Color {
        Color(uiColor: row.state == "completed" ? PK.greenInk : row.state == "blocked" ? PK.redInk : row.state == "pending" ? PK.orangeInk : PK.accentInk)
    }
}

private struct TodoDetail: View {
    let row: RVTodoRow
    let logic: RVLogic
    let ok: Bool
    let open: (String) -> Void
    var body: some View {
        let ids = row.ids ?? (row.id.map { [$0] } ?? [])
        let tks = ids.compactMap { id in logic.tickets.first { $0.id == id } }
        let r = RVText.right(row, ok: ok)
        List {
            Section { TodoRowView(row: row, logic: logic, ok: ok) }
            if !r.note.isEmpty || !r.when.isEmpty {
                Section("预计") {
                    if !r.when.isEmpty { Text(r.when) }
                    if !r.note.isEmpty { Text(r.note).foregroundStyle(r.late ? Color(uiColor: PK.redInk) : .secondary) }
                }
            }
            Section("工单") {
                ForEach(ids, id: \.self) { id in
                    let t = tks.first { $0.id == id }
                    Button { open(id) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack { Text(id).font(.caption.monospacedDigit()).foregroundStyle(.secondary); Text(t?.title ?? "").font(.subheadline.weight(.semibold)).lineLimit(2) }
                            if let t, let i = logic.info(t) {
                                KitStageBar(i.stages.map { .init(weight: $0.weight, fill: $0.fill) }, percent: i.pct, label: "进度 \(i.pct)%")
                                Text((t.release.map { "\(logic.projectName(t.project)) \($0) · " } ?? "") + (t.g == "queue" ? "排队中" : RVText.stepName[t.step ?? ""] ?? "")).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }.buttonStyle(.plain)
                }
            }
        }
        .navigationTitle((row.step.map { "第 \($0) 步" } ?? row.id ?? "") )
        .navigationBarTitleDisplayMode(.inline)
    }
}

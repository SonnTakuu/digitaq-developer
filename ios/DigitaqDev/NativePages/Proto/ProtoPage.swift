// 原型页（T-431，开关 proto）：原型列表（打磨对话）→ 打开一个原型看设计稿结构、走查记录（方案、验收、检查、定案）。
// 结构和叫法与网页同一套：原型＝打磨对话，设计稿＝容器—组件树，走查记录＝提交后出的方案（各档图、要／不要、验收条目）。
// 外壳用 DigitaqPageKit 的 PageSplit（窄档一列推入、中宽档两栏），数据走 ctx.api（与网页同后端同登录）。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct ProtoPage: View {
    let ctx: NativePageContext
    @State private var advisors: [Advisor]?
    @State private var failure: String?
    @State private var selection: String?

    var body: some View {
        PageSplit(title: "原型", actions: [
            PageAction(id: "proto.refresh", title: "刷新", systemImage: "arrow.clockwise") { Task { await load() } },
        ], selection: $selection) {
            rows
        } detail: { id in
            if let a = advisors?.first(where: { $0.id == id }) { ProtoDetail(ctx: ctx, advisor: a) }
        } empty: {
            ContentUnavailableView("选一个原型", systemImage: "square.on.square.dashed", description: Text("左边选一个，看它的设计稿结构和走查记录。"))
        }
        .task { await load(); openRequested() }
        .refreshable { await load() }
    }

    @ViewBuilder private var rows: some View {
        if let advisors {
            let live = advisors.filter { !$0.archived }, old = advisors.filter { $0.archived }
            if advisors.isEmpty {
                ContentUnavailableView("还没有原型", systemImage: "square.on.square.dashed", description: Text("工单走到原型步骤、或在网页版新建原型后，会出现在这里。"))
            }
            if !live.isEmpty { Section("进行中") { ForEach(live) { ProtoRow(advisor: $0) } } }
            if !old.isEmpty { Section("已归档") { ForEach(old) { ProtoRow(advisor: $0) } } }
        } else if let failure {
            ContentUnavailableView {
                Label("没读到", systemImage: "exclamationmark.triangle")
            } description: { Text(failure) } actions: {
                Button("重试") { Task { await load() } }.buttonStyle(.glass)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity)
        }
    }

    @MainActor private func load() async {
        do {
            let all = try await ctx.api.get("/api/collab/adv", as: AdvList.self).advisors
            advisors = all.filter { $0.kind == "polish" }.sorted { ($0.createdAt ?? "") > ($1.createdAt ?? "") }
            failure = nil
        } catch let e as PageAPIError { if advisors == nil { failure = e.message.isEmpty ? e.code : e.message } }
        catch { if advisors == nil, !(error is CancellationError) { failure = error.localizedDescription } }
    }

    /// 网页地址 `#proto/<对话 id>` 或参数 id：进来就打开那一个。
    private func openRequested() {
        guard selection == nil, let id = ctx.params["id"], advisors?.contains(where: { $0.id == id }) == true else { return }
        selection = id
    }
}

private struct ProtoRow: View {
    let advisor: Advisor
    var body: some View {
        NavigationLink(value: advisor.id) {
            VStack(alignment: .leading, spacing: 4) {
                Text(advisor.name).font(.body).lineLimit(2)
                HStack(spacing: 8) {
                    if let t = advisor.ticket { Label(t, systemImage: "ticket").labelStyle(.titleAndIcon) }
                    if let s = advisor.ticketState { Text(Self.ticketState[s] ?? s) }
                    if let at = ProtoFormat.time(advisor.createdAt) { Text(at) }
                }
                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .padding(.vertical, 2)
        }
        .accessibilityIdentifier("proto.row.\(advisor.id)")
    }
    static let ticketState = ["run": "进行中", "done": "已完成", "hold": "搁置", "wait": "等待"]
}

// MARK: 打开一个原型

private struct ProtoDetail: View {
    let ctx: NativePageContext
    let advisor: Advisor
    enum Tab: String, CaseIterable { case structure = "结构", record = "走查记录" }
    @State private var tab: Tab = .structure

    var body: some View {
        PageLoad({ try await Self.read(ctx.api, advisor.id) }) { bundle, reload in
            List {
                Section {
                    Picker("看什么", selection: $tab) { ForEach(Tab.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("proto.tab")
                }
                .listRowBackground(Color.clear).listRowInsets(.init())
                if bundle.doc == nil {
                    ContentUnavailableView("还没有设计稿", systemImage: "doc.badge.clock",
                                           description: Text("这条打磨对话还没存过设计稿；在网页版新建原型，或在对话里让 agent 搭。"))
                } else if tab == .structure {
                    ProtoStructure(bundle: bundle)
                } else {
                    ProtoRecord(ctx: ctx, advisorID: advisor.id, bundle: bundle, reload: reload)
                }
            }
        }
        .navigationTitle(advisor.name)
        .navigationBarTitleDisplayMode(.inline)
        .id(advisor.id)
    }

    static func read(_ api: PageAPI, _ id: String) async throws -> ProtoBundle {
        let base = "/api/collab/adv/\(id)/doc"
        async let doc = api.get(base, as: DocReply.self)
        async let plan = try? api.get(base + "/plan", as: PlanReply.self)
        async let check = try? api.get(base + "/check", as: CheckReply.self)
        async let catalog = try? api.get("/kit-catalog.json", as: ProtoKitCatalog.self)
        let d = try await doc.doc
        let p = await plan, c = await check, k = await catalog
        return ProtoBundle(doc: d, plan: p?.plan, older: p?.older ?? [], check: c?.check?.warnings ?? [], kitNames: k?.names ?? [:])
    }
}

// MARK: 结构（设计稿的容器—组件树）

private struct ProtoStructure: View {
    let bundle: ProtoBundle
    private struct Line: Identifiable { let node: DocNode; let depth: Int; var id: String { node.id } }

    var body: some View {
        if let doc = bundle.doc {
            Section {
                LabeledContent("版本", value: "第 \(doc.rev) 版") 
                if let by = doc.by { LabeledContent("最后改的", value: by == "agent" ? "Agent" : "Owner") }
                LabeledContent("组件数", value: "\(lines(doc.root).count) 块")
            } header: { Text(doc.title ?? "设计稿") }
            Section("页面结构") {
                ForEach(lines(doc.root)) { l in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(name(l.node)).font(.subheadline.weight(l.node.c?.isEmpty == false ? .semibold : .regular))
                        if let d = detail(l.node) { Text(d).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                        Spacer(minLength: 0)
                        if let n = l.node.c?.count, n > 0 { KitCountBadge(n) }
                    }
                    .padding(.leading, CGFloat(l.depth) * 14)
                }
            }
            if let notes = doc.notes, !notes.isEmpty {
                Section("批注（\(notes.count)）") {
                    ForEach(notes) { n in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(n.text ?? "").strikethrough(n.done == true).foregroundStyle(n.done == true ? .secondary : .primary)
                            Text([n.by == "agent" ? "Agent" : "Owner", n.node.map { "在 \($0)" }, n.done == true ? "已处理" : nil].compactMap { $0 }.joined(separator: " · "))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func lines(_ root: DocNode?) -> [Line] {
        var out: [Line] = []
        func walk(_ n: DocNode, _ d: Int) { out.append(Line(node: n, depth: d)); n.c?.forEach { walk($0, d + 1) } }
        if let root { walk(root, 0) }
        return out
    }
    private func name(_ n: DocNode) -> String { ProtoFormat.containers[n.t] ?? bundle.kitNames[n.t] ?? n.t }
    private func detail(_ n: DocNode) -> String? {
        var parts: [String] = []
        if let t = n.p?["text"]?.text ?? n.p?["title"]?.text, !t.isEmpty { parts.append("「\(t)」") }
        if case .array(let tiers)? = n.p?["tiers"] { parts.append("仅" + tiers.compactMap { $0.text.flatMap { ProtoFormat.tiers[$0] } }.joined(separator: "、")) }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }
}

// MARK: 走查记录（提交后出的方案：改动、各档图要／不要、验收条目、检查、定案）

private struct ProtoRecord: View {
    let ctx: NativePageContext
    let advisorID: String
    let bundle: ProtoBundle
    let reload: @MainActor () async -> Void
    @State private var failure: String?

    var body: some View {
        if let failure { Section { Label(failure, systemImage: "exclamationmark.triangle").foregroundStyle(.red) } }
        if let plan = bundle.plan {
            Section {
                LabeledContent("状态", value: plan.stateLabel)
                if let at = ProtoFormat.time(plan.at) { LabeledContent("提交于", value: at) }
                if let e = plan.error { Text(e).font(.caption).foregroundStyle(.red) }
            } header: { Text("第 \(plan.ver ?? plan.n) 版方案") }
            if let lines = plan.lines, !lines.isEmpty {
                Section("改动清单（\(lines.count)）") { ForEach(lines, id: \.self) { Text($0).font(.subheadline) } }
            }
            if let items = plan.items, !items.isEmpty {
                ForEach(items) { item in
                    Section {
                        if let pair = item.images?["light"]?.pair ?? item.images?["dark"]?.pair {
                            PageImage(api: ctx.api, path: "/api/collab/files/\(pair)", contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: KitShape.card, style: .continuous))
                                .frame(maxHeight: 260)
                                .accessibilityLabel("\(item.name ?? item.key)改前改后并排图")
                        }
                        pickRow(plan, item)
                    } header: { Text("\(item.name ?? item.key) · \(item.dims ?? "")") }
                }
            }
            if let accept = plan.accept, !accept.isEmpty {
                Section("验收条目（\(accept.filter { $0.checked == true }.count)/\(accept.count)）") {
                    ForEach(accept) { a in
                        Toggle(isOn: Binding(get: { a.checked == true }, set: { v in write("/api/collab/adv/\(advisorID)/doc/plan/accept", ["n": plan.n, "item": a.id, "checked": v]) })) {
                            Text(a.text).font(.subheadline)
                        }
                    }
                }
            }
            if let comps = plan.components, !comps.isEmpty {
                Section("用到的素材库组件") {
                    ForEach(comps) { c in
                        HStack { Text(c.name ?? c.id); Spacer(); Text(c.id).font(.caption).foregroundStyle(.secondary); if let n = c.count { KitCountBadge(n) } }
                    }
                }
            }
        } else {
            Section { ContentUnavailableView("还没提交过", systemImage: "list.bullet.clipboard", description: Text("设计器里点「提交」后，会出一份方案（各档图、验收条目），记在这里。")) }
        }
        if !bundle.check.isEmpty {
            Section("显示检查（\(bundle.check.count)）") {
                ForEach(bundle.check, id: \.self) { w in
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(w.message).font(.subheadline)
                            if let t = w.tier { Text(ProtoFormat.tierName(t)).font(.caption).foregroundStyle(.secondary) }
                        }
                    } icon: {
                        Image(systemName: w.severity == "error" ? "xmark.octagon.fill" : "exclamationmark.triangle.fill")
                            .foregroundStyle((w.severity == "error" ? KitColor.redInk : KitColor.orangeInk))
                    }
                }
            }
        }
        if let ds = bundle.doc?.decisions, !ds.isEmpty {
            Section("定案记录") {
                ForEach(Array(ds.enumerated()), id: \.offset) { _, d in
                    VStack(alignment: .leading, spacing: 4) {
                        Text("第 \(d.n ?? 0) 版方案 · \(d.result == "decided" ? "已定案" : (d.result ?? ""))").font(.subheadline.weight(.semibold))
                        ForEach((d.picks ?? [:]).keys.sorted(), id: \.self) { k in
                            let yes = d.picks?[k] == true
                            Label("\(ProtoFormat.tierName(k))：\(yes ? "要" : "不要")\(d.reasons?[k].map { "（\($0)）" } ?? "")",
                                  systemImage: yes ? "checkmark.circle" : "xmark.circle").font(.caption)
                        }
                        Text([ProtoFormat.time(d.at), d.via == "designer" ? "在设计器里点的" : "在看板上点的"].compactMap { $0 }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
        }
        if !bundle.older.isEmpty {
            Section("更早的方案") {
                ForEach(bundle.older, id: \.n) { p in
                    LabeledContent("第 \(p.ver ?? p.n) 版", value: "\(p.stateLabel) · \(p.lines?.count ?? 0) 处改动")
                }
            }
        }
    }

    @ViewBuilder private func pickRow(_ plan: Plan, _ item: PlanItem) -> some View {
        let pick = plan.picks?[item.key]
        HStack(spacing: 10) {
            if plan.state == "ready" {
                KitCapsule("要", icon: pick == true ? "checkmark.circle.fill" : "checkmark.circle") { choose(plan, item, true) }
                KitCapsule("不要", icon: pick == false ? "xmark.circle.fill" : "xmark.circle") { choose(plan, item, false) }
            }
            Spacer(minLength: 0)
            Text(pick == nil ? "还没选" : pick == true ? "要" : "不要" + (plan.reasons?[item.key].map { "：\($0)" } ?? ""))
                .font(.subheadline).foregroundStyle(.secondary)
        }
        .buttonStyle(.glass)
    }

    private func choose(_ plan: Plan, _ item: PlanItem, _ yes: Bool) {
        write("/api/collab/adv/\(advisorID)/doc/plan/pick", ["n": plan.n, "key": item.key, "pick": yes])
    }

    private func write(_ path: String, _ body: [String: Any]) {
        Task { @MainActor in
            do { try await ctx.api.perform("POST", path, json: body); failure = nil }
            catch let e as PageAPIError { failure = "没存上：" + (e.message.isEmpty ? e.code : e.message) }
            catch { failure = "没存上：\(error.localizedDescription)" }
            await reload()
        }
    }
}

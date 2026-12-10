// 看板首页（T-431 原生版，开关 board 后面）：工单分组列表（待处理／进行中／已结单）、筛选（项目、类型、分组）、搜索、点开工单。
// 结构和叫法同网页 board-home.js：三组按状态分，排队的在「进行中」里；每张工单一行：类型、编号、项目、标题、当前步骤与在等谁、六段进度、最新消息。
// 容器用 DigitaqPageKit 的 PageSplit（窄档一列推入，中宽档列表＋详情），外观用 KitTag／KitSegmentBar／KitCountBadge。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct BoardPage: View {
    let ctx: NativePageContext
    @State private var data: BoardData?
    @State private var failure: String?
    @State private var selection: String?
    @State private var query = ""
    @State private var group: BGroup?
    @State private var project: String?
    @State private var type: String?

    var body: some View {
        PageSplit(title: "看板", actions: [filterAction], selection: $selection, search: $query, searchPrompt: "搜索工单",
                  rows: { rows }, detail: { id in detail(id) }, empty: {
                      ContentUnavailableView("选一张工单", systemImage: "square.stack.3d.up", description: Text("左边点开一张，这里看它的全部情况"))
                  })
        .task { await load() }
        .refreshable { await load() }
    }

    // MARK: 读

    @MainActor private func load() async {
        do { data = try await BoardData.load(ctx.api); failure = nil }
        catch let e as PageAPIError { if data == nil { failure = e.message.isEmpty ? e.code : e.message } }
        catch { if !(error is CancellationError), data == nil { failure = error.localizedDescription } }
    }

    // MARK: 列表

    @ViewBuilder private var rows: some View {
        if let data {
            Section {
                Picker("分组", selection: $group) {
                    Text("全部").tag(BGroup?.none)
                    ForEach(BGroup.allCases) { Text($0.title).tag(BGroup?.some($0)) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("board.group")
                .listRowBackground(Color.clear)
            }
            let shown = filtered(data)
            ForEach(BGroup.allCases.filter { group == nil || group == $0 }) { g in
                let list = sorted(shown.filter { $0.group == g }, in: g)
                Section {
                    if list.isEmpty {
                        Text(emptyText(g)).font(.subheadline).foregroundStyle(.secondary)
                    }
                    ForEach(list) { t in
                        NavigationLink(value: t.id) { BoardRow(ticket: t, data: data) }
                            .accessibilityIdentifier("board.row.\(t.id)")
                    }
                } header: {
                    HStack(spacing: 8) {
                        Label(g.title, systemImage: g.systemImage)
                        KitCountBadge(list.count)
                    }
                    .font(.subheadline.weight(.semibold)).textCase(nil)
                    .accessibilityIdentifier("board.section.\(g.rawValue)")
                }
            }
        } else if let failure {
            ContentUnavailableView {
                Label("没读到", systemImage: "exclamationmark.triangle")
            } description: { Text(failure) } actions: {
                Button("重试") { self.failure = nil; Task { await load() } }.buttonStyle(.glass)
            }
            .listRowBackground(Color.clear)
        } else {
            ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
        }
    }

    private func emptyText(_ g: BGroup) -> String {
        if !query.isEmpty || project != nil || type != nil { return "没有符合条件的工单" }
        switch g { case .wait: return "没有待处理的事"; case .run: return "没有在办的事"; case .done: return "还没有已结单的工单" }
    }

    private func filtered(_ d: BoardData) -> [BTicket] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return d.board.tickets.filter { t in
            (project == nil || t.project == project)
            && (type == nil || t.typeName == type)
            && (q.isEmpty || [t.id, t.title, d.projectName(t.project), d.boot.stepName(t.step), t.waitingOn?.note, t.lastMessage?.text]
                .compactMap { $0?.lowercased() }.contains { $0.contains(q) })
        }
    }

    /// 同网页 cbColList：待处理等得久的在前；进行中正在做的在前、再按最近动静；已结单按结单时间新的在前。
    private func sorted(_ list: [BTicket], in g: BGroup) -> [BTicket] {
        switch g {
        case .wait: list.sorted { (BTime.date($0.stepSince) ?? .distantFuture) < (BTime.date($1.stepSince) ?? .distantFuture) }
        case .run: list.sorted { ($0.isDoing ? 1 : 0, $0.recent) > ($1.isDoing ? 1 : 0, $1.recent) }
        case .done: list.sorted { (BTime.date($0.closedAt) ?? .distantPast) > (BTime.date($1.closedAt) ?? .distantPast) }
        }
    }

    // MARK: 筛选（顶栏一颗圆钮，点开系统菜单）

    private var filterAction: PageAction {
        let projects = data?.boot.projects ?? []
        let active = project != nil || type != nil
        return PageAction(id: "board.filter", title: "筛选", systemImage: active ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle") {
            Picker("项目", selection: $project) {
                Text("全部项目").tag(String?.none)
                ForEach(projects) { Text($0.name).tag(String?.some($0.id)) }
            }
            Picker("类型", selection: $type) {
                Text("全部类型").tag(String?.none)
                ForEach(["Feature", "Bug", "Task", "Decision", "Release", "Policy"], id: \.self) { Text($0).tag(String?.some($0)) }
            }
        }
    }

    @ViewBuilder private func detail(_ id: String) -> some View {
        TicketDetailView(ctx: ctx, id: id, boot: data?.boot).id(id)
    }
}

// MARK: 一行

struct BoardRow: View {
    let ticket: BTicket
    let data: BoardData

    var body: some View {
        let g = ticket.group
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                if let name = ticket.typeName { KitTag(name, tint: BoardStyle.typeTint(ticket.type)) }
                Text(ticket.id).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                if let p = data.projectName(ticket.project) { KitTag(p, tint: BoardStyle.projectTint(ticket.project)) }
                Spacer(minLength: 0)
                if (ticket.unread ?? 0) > 0 {
                    Circle().fill(Color(uiColor: DigitaqChatKit.KitColor.accentInk)).frame(width: 8, height: 8).accessibilityLabel("未读")
                }
            }
            Text(ticket.title ?? ticket.id).font(.body.weight(.semibold)).lineLimit(3)
            Text(BoardStyle.statusLine(ticket, boot: data.boot)).font(.subheadline).foregroundStyle(BoardStyle.statusTint(ticket)).lineLimit(2)
            if g != .done { KitSegmentBar(ticket.segments, tint: BoardStyle.groupTint(g)) }
            if let m = ticket.lastMessage?.text, !m.isEmpty {
                Text(m).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            }
        }
        .padding(.vertical, 4)
    }
}

enum BoardStyle {
    static func typeTint(_ type: String?) -> UIColor {
        switch type {
        case "bug": DigitaqChatKit.KitColor.redInk
        case "feature": DigitaqChatKit.KitColor.accentInk
        case "decide", "rule": DigitaqChatKit.KitColor.av4a
        case "release": DigitaqChatKit.KitColor.greenInk
        default: DigitaqChatKit.KitColor.ink2Ink
        }
    }
    static func projectTint(_ id: String?) -> UIColor {
        let palette = [DigitaqChatKit.KitColor.av2a, DigitaqChatKit.KitColor.av1a, DigitaqChatKit.KitColor.av3a, DigitaqChatKit.KitColor.av4a, DigitaqChatKit.KitColor.av5a, DigitaqChatKit.KitColor.av6a, DigitaqChatKit.KitColor.av7a]
        return palette[(id ?? "").unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) % 9973 } % palette.count]
    }
    static func groupTint(_ g: BGroup) -> UIColor {
        switch g { case .wait: DigitaqChatKit.KitColor.orangeInk; case .run: DigitaqChatKit.KitColor.accentInk; case .done: DigitaqChatKit.KitColor.greenInk }
    }
    static func statusTint(_ t: BTicket) -> Color {
        t.group == .wait ? Color(uiColor: DigitaqChatKit.KitColor.orangeInk) : t.blocked == true ? Color(uiColor: DigitaqChatKit.KitColor.redInk) : .secondary
    }

    /// 当前步骤＋在等谁（网页 cbNow／cbWho）。
    static func statusLine(_ t: BTicket, boot: BootReply) -> String {
        let step = t.group == .done ? "已结单" : t.isQueued ? "排队中" : boot.stepName(t.step)
        var who: String
        switch t.group {
        case .wait: who = "待处理 · 已等待 \(BTime.span(t.stepSince) ?? "—")"
        case .done: who = BTime.monthDay(t.closedAt).map { "\($0) 结单" } ?? ""
        case .run:
            if t.isQueued { who = "" }
            else if t.blocked == true { who = "阻塞" }
            else if t.isDoing { who = "\(BWho.name(t.waitingOn?.who, pm: boot.pmName))执行中" }
            else { who = "待 \(BWho.name(t.waitingOn?.who, pm: boot.pmName))处理" }
        }
        return [step, who].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

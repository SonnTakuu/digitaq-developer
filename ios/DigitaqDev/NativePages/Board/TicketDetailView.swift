// 点开一张工单（看板首页的详情）：读 /api/collab/tickets/:id。只读——答卡、发话还在网页里（页尾有「在网页里处理」）。
// 内容照网页工单窗口的顺序：标题与状态、要你做什么（待处理卡）、我的理解与要求、全部步骤、执行线、消息。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct TicketDetailView: View {
    let ctx: NativePageContext
    let id: String
    let boot: BootReply?
    @State private var reply: TicketDetailReply?
    @State private var failure: String?

    var body: some View {
        Group {
            if let reply { content(reply) }
            else if let failure {
                ContentUnavailableView {
                    Label("没读到", systemImage: "exclamationmark.triangle")
                } description: { Text(failure) } actions: {
                    Button("重试") { self.failure = nil; Task { await load() } }.buttonStyle(.glass)
                }
            } else { ProgressView() }
        }
        .navigationTitle(id)
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    @MainActor private func load() async {
        do { reply = try await ctx.api.get("/api/collab/tickets/\(id)"); failure = nil }
        catch let e as PageAPIError { failure = e.status == 404 ? "这一项已经不在了。" : (e.message.isEmpty ? e.code : e.message) }
        catch { if !(error is CancellationError) { failure = error.localizedDescription } }
    }

    private func content(_ r: TicketDetailReply) -> some View {
        let t = r.ticket
        let pm = boot?.pmName
        let pending = r.cards.filter { $0.state == "pending" }
        return List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        if let n = t.typeName { KitTag(n, tint: BoardStyle.typeTint(t.type)) }
                        if let p = boot?.projects.first(where: { $0.id == t.project })?.name { KitTag(p, tint: BoardStyle.projectTint(t.project)) }
                        KitTag(t.group.title, tint: BoardStyle.groupTint(t.group))
                    }
                    Text(t.title ?? t.id).font(.title3.weight(.semibold))
                    if let boot { Text(BoardStyle.statusLine(t, boot: boot)).font(.subheadline).foregroundStyle(BoardStyle.statusTint(t)) }
                    if let note = t.waitingOn?.note, !note.isEmpty { Text(note).font(.subheadline).foregroundStyle(.secondary) }
                    if t.group != .done { KitSegmentBar(t.segments, tint: BoardStyle.groupTint(t.group)) }
                }
                .padding(.vertical, 4)
            }

            if !pending.isEmpty {
                Section("要你做什么") {
                    ForEach(pending) { c in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(c.todo ?? "").font(.body)
                            Button("在网页里处理", systemImage: "arrow.up.right") { ctx.openWeb("/?card=\(c.id)&ticket=\(t.id)") }
                                .buttonStyle(.glass)
                                .accessibilityIdentifier("ticket.openWeb.\(c.id)")
                        }
                        .padding(.vertical, 2)
                    }
                }
            }

            if let u = t.understanding, !u.isEmpty {
                Section("我的理解") { Text(u) }
            }
            if let said = t.said, !said.isEmpty {
                Section("你说过") { ForEach(said, id: \.self) { Text($0) } }
            }
            if let asks = t.asks, !asks.isEmpty {
                Section("要求") {
                    ForEach(asks, id: \.n) { a in
                        Label(a.text ?? "", systemImage: a.state == "done" ? "checkmark.circle.fill" : "circle")
                    }
                }
            }

            if let steps = t.steps, !steps.isEmpty {
                Section("全部步骤") {
                    ForEach(steps, id: \.key) { s in
                        HStack(spacing: 10) {
                            Image(systemName: s.state == "done" ? "checkmark.circle.fill" : s.state == "cur" ? "circle.inset.filled" : "circle")
                                .foregroundStyle(s.state == "todo" || s.state == "skipped" ? Color.secondary : Color(uiColor: DigitaqChatKit.KitColor.accentInk))
                            Text(s.name ?? boot?.stepName(s.key) ?? s.key)
                                .foregroundStyle(s.state == "skipped" ? .secondary : .primary)
                                .strikethrough(s.state == "skipped")
                            Spacer(minLength: 0)
                            if s.state == "cur" { Text("当前").font(.footnote).foregroundStyle(.secondary) }
                            else if let o = s.owners?.first { Text(BWho.name(o, pm: pm)).font(.footnote).foregroundStyle(.secondary) }
                        }
                    }
                }
            }

            if let lanes = t.lanes?.filter({ $0.state != "dropped" }), !lanes.isEmpty {
                Section("执行线") {
                    ForEach(lanes, id: \.title) { l in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(l.title ?? "")
                            Text(l.stateName + (l.note.map { $0.isEmpty ? "" : " · \($0)" } ?? "")).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
            }

            Section("消息") {
                if r.messages.isEmpty { Text("还没有消息。").foregroundStyle(.secondary) }
                ForEach(r.messages.sorted { ($0.at ?? "") > ($1.at ?? "") }) { m in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            if m.unread == true { Circle().fill(Color(uiColor: DigitaqChatKit.KitColor.accentInk)).frame(width: 8, height: 8).accessibilityLabel("未读") }
                            Text(BTime.span(m.at).map { "\($0)前" } ?? "").font(.footnote).foregroundStyle(.secondary)
                        }
                        Text(m.text ?? "")
                    }
                }
            }

            Section {
                Button("在网页里打开", systemImage: "safari") { ctx.openWeb("/?ticket=\(t.id)") }
                    .accessibilityIdentifier("ticket.openWeb")
            }
        }
    }
}

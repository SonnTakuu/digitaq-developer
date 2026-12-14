// 工单窗口（T-431，原生页，开关 dq.native.page.ticket 后面）。
// 结构和叫法同网页（frontend/pages/ticket-window.js、board-home.js cbPage）：
// 窗口头＝大标题（NavigationStack，多行，往下滚收成一行）＋标签行（ViewThatFits）＋关闭；正文＝List 的编号小节；留言条＝safeAreaInset(bottom)。
// 系统容器：PageStack（NavigationStack）、List／Section／DisclosureGroup、safeAreaInset、ViewThatFits、ContentUnavailableView。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct TicketPage: View {
    let ctx: NativePageContext
    @State private var model: TicketModel

    init(ctx: NativePageContext) {
        self.ctx = ctx
        _model = State(initialValue: TicketModel(ticketId: ctx.params["ticket"] ?? "", api: ctx.api))
    }

    private var title: String {
        guard let b = model.bundle else { return model.ticketId }
        return Self.pendingCard(b.detail)?.todo ?? b.detail.ticket.title
    }

    static func pendingCard(_ d: TicketDetail) -> TCard? { d.cards.first(where: \.pending) }

    var body: some View {
        PageStack(title: title) {
            Group {
                switch model.phase {
                case .loading:
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                case .failed(let message):
                    ContentUnavailableView {
                        Label("没读到", systemImage: "exclamationmark.triangle")
                    } description: { Text(message) } actions: {
                        Button("重试") { Task { await model.load() } }.buttonStyle(.glass)
                    }
                case .loaded(let b):
                    TicketBody(model: model, bundle: b, ctx: ctx)
                }
            }
            .navigationSubtitle(model.ticketId)
        }
        .task { await model.load() }
        .overlay(alignment: .bottom) { ToastBar(model: model) }
    }
}

private struct ToastBar: View {
    let model: TicketModel
    var body: some View {
        if let t = model.toast {
            Text(t).font(.subheadline).padding(.horizontal, 16).padding(.vertical, 10)
                .glassEffect(.regular, in: Capsule())
                .padding(.bottom, 96)
                .transition(.opacity)
                .task(id: t) { try? await Task.sleep(for: .seconds(3)); model.toast = nil }
                .accessibilityIdentifier("ticket.toast")
        }
    }
}

// MARK: 正文

private struct TicketBody: View {
    let model: TicketModel
    let bundle: TicketBundle
    let ctx: NativePageContext

    private var detail: TicketDetail { bundle.detail }
    private var t: TTicket { detail.ticket }
    private var pending: TCard? { TicketPage.pendingCard(detail) }
    private var held: TCard? { detail.cards.first { $0.state == "held" } }
    private var lastAnswered: TCard? { detail.cards.filter { $0.state == "answered" }.max { ($0.answer?.at ?? "") < ($1.answer?.at ?? "") } }
    private var pmName: String { bundle.boot.pmName ?? TL.pmName }

    var body: some View {
        List {
            Section { header }.listRowBackground(Color.clear).listRowInsets(.init(top: 0, leading: 16, bottom: 4, trailing: 16))
            if let c = pending {
                CardSections(card: c, ticket: t, model: model, ctx: ctx)
            } else if let c = held {
                Section {
                    Label("留言已送达，待对接人处理", systemImage: "bubble.left")
                    if let action = c.hold?.decision, action == "pass" || action == "fix" {
                        Text("所选操作：\(action == "pass" ? TL.pass : TL.needsChanges)").font(.subheadline).foregroundStyle(.secondary)
                    }
                    if let text = c.hold?.text, !text.isEmpty { Text(text).font(.subheadline) }
                    ForEach(c.reply?.items ?? []) { item in
                        if let pick = c.hold?.picks?[item.key] { Text(item.q + " · " + (pick ? TL.yes : TL.no)) }
                    }
                    if let option = c.reply?.options?.first(where: { $0.key == c.hold?.choice }) { Text(option.title) }
                }
            } else if let c = lastAnswered {
                Section { AnsweredRow(card: c) }
            }
            Section {
                if pending != nil {
                    DisclosureGroup(TL.allTicket) { allTicket }.accessibilityIdentifier("ticket.all")
                } else { allTicket }
            }
        }
        .refreshable { await model.load() }
        .safeAreaInset(edge: .bottom) {
            if t.state != "dropped" { SayBar(model: model, informal: pending != nil) }
        }
        .accessibilityIdentifier("ticket.page")
    }

    // 窗口头下面：标签行、原标题（有动作标题时）、所在位置
    @ViewBuilder private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            ChipRow(chips: chips)
            if pending != nil { Text(t.title).font(.subheadline).foregroundStyle(.secondary) }
            if !t.place.isEmpty { Text(t.place).font(.footnote).foregroundStyle(.secondary) }
        }
    }

    private var chips: [Chip] {
        var out: [Chip] = []
        if let c = pending { out.append(Chip(TL.kind(c.kind), "tray.full", DigitaqChatKit.KitColor.orangeInk)) }
        if let ty = TL.type(t.type) { out.append(Chip(ty, nil, DigitaqChatKit.KitColor.accentInk)) }
        if let c = pending { if let w = TL.since(c.issuedAt) { out.append(Chip("已等待 \(w)", "clock", nil)) } }
        else { out.append(Chip(TL.group(t.group), nil, TL.groupTint(t.group))) }
        return out
    }

    // 这张工单的全部情况
    @ViewBuilder private var allTicket: some View {
        nowBlock
        if !detail.messages.isEmpty { block(TL.msgs) { ForEach(detail.messages) { MessageRow(m: $0) } } }
        block(TL.steps) { StepsBlock(ticket: t) }
        if !t.lanes.isEmpty { block(TL.lanes) { ForEach(t.lanes) { LaneRow(lane: $0) } } }
        block(TL.where_) { channels }
        if !t.said.isEmpty { block(TL.said) { ForEach(Array(t.said.enumerated()), id: \.offset) { Quote(text: $1) } } }
        block("\(pmName) 的理解") {
            Text(t.understanding ?? "").font(.body)
            ForEach(Array(t.added.enumerated()), id: \.offset) { _, x in HStack(alignment: .firstTextBaseline) { KitTag(TL.added); Text(x) } }
        }
        let mine = detail.lines.filter { $0.who == "owner" && $0.recalledAt == nil }.sorted { ($0.at ?? "") < ($1.at ?? "") }
        if !mine.isEmpty { block(TL.notes) { ForEach(mine) { Quote(text: $0.text ?? "", foot: TL.ago($0.at)) } } }
        let pm = detail.lines.filter { $0.who == "pm" && $0.recalledAt == nil }.sorted { ($0.at ?? "") < ($1.at ?? "") }
        if !pm.isEmpty { block(TL.pmLines) { ForEach(pm) { Quote(text: $0.text ?? "", foot: TL.ago($0.at)) } } }
    }

    private func block<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 4)
    }

    private var nowBlock: some View {
        let step = t.state == "done" ? "已结单" : t.state == "dropped" ? "已撤下" : (t.steps.first { $0.key == t.step }?.name ?? "")
        return VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(TL.now).font(.footnote).foregroundStyle(.secondary)
                Text(step).font(.headline)
                Spacer()
                KitTag(TL.group(t.group), tint: TL.groupTint(t.group))
            }
            if let n = t.nextNote, !n.isEmpty { Text(n).font(.subheadline) }
            if let w = t.waitingOn, let note = w.note, !note.isEmpty { Text(note).font(.subheadline).foregroundStyle(.secondary) }
        }
    }

    @ViewBuilder private var channels: some View {
        let names = Dictionary(uniqueKeysWithValues: (bundle.boot.channels ?? []).map { ($0.key, $0.name ?? $0.key) })
        let on = t.reach.filter { $0.value.state == "on" }.map { names[$0.key] ?? $0.key }.sorted()
        if on.isEmpty { Text(TL.nowhere).foregroundStyle(.secondary) }
        else { HStack { ForEach(on, id: \.self) { KitTag($0, tint: DigitaqChatKit.KitColor.greenInk) } } }
    }
}

// MARK: 标签行（ViewThatFits：全排 → 前两个＋「+n」→ 只留第一个＋「+n」）

struct Chip: Identifiable {
    let id = UUID()
    let text: String, icon: String?, tint: UIColor?
    init(_ text: String, _ icon: String?, _ tint: UIColor?) { self.text = text; self.icon = icon; self.tint = tint }
}

private struct ChipRow: View {
    let chips: [Chip]
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack { ForEach(chips) { KitTag($0.text, icon: $0.icon, tint: $0.tint) } }
            if chips.count > 2 { HStack { ForEach(chips.prefix(2)) { KitTag($0.text, icon: $0.icon, tint: $0.tint) }; more(2) } }
            HStack { ForEach(chips.prefix(1)) { KitTag($0.text, icon: $0.icon, tint: $0.tint) }; if chips.count > 1 { more(1) } }
        }
    }
    private func more(_ k: Int) -> some View {
        Menu {
            ForEach(chips.dropFirst(k)) { Text($0.text) }
        } label: { KitTag("+\(chips.count - k)") }
    }
}

// MARK: 卡片小节

private struct NumberedHeader: View {
    let n: Int, title: String
    var body: some View {
        HStack(spacing: 8) {
            Text("\(n)").font(.caption.bold().monospacedDigit()).frame(width: 22, height: 22)
                .background(Circle().fill(Color(uiColor: DigitaqChatKit.KitColor.accentInk).opacity(0.18)))
            Text(title).font(.headline).foregroundStyle(.primary)
        }
        .textCase(nil)
    }
}

private struct CardSections: View {
    let card: TCard
    let ticket: TTicket
    let model: TicketModel
    let ctx: NativePageContext

    private var unblock: Bool { card.kind == "unblock" }

    var body: some View {
        Section { todoBody } header: { NumberedHeader(n: 1, title: TL.todo) }
        Section { seeBody } header: { NumberedHeader(n: 2, title: unblock ? TL.seeUnblock : TL.see) }
        Section { tryBody } header: { NumberedHeader(n: 3, title: unblock ? TL.tryUnblock : TL.tryIt) }
        if let nv = card.notVerified, nv != "无" {
            Section { Text(nv) } header: { Text("没验到").textCase(nil) }
        }
        Section { CardReply(card: card, model: model, ctx: ctx) } header: { NumberedHeader(n: 4, title: TL.reply) }
        if !card.more.isEmpty {
            Section {
                ForEach(Array(card.more.enumerated()), id: \.offset) { _, pair in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(pair.first ?? "").font(.subheadline.bold())
                        Text(pair.count > 1 ? pair[1] : "").font(.body)
                    }
                }
            } header: { Text(TL.more).textCase(nil) }
        }
    }

    @ViewBuilder private var todoBody: some View {
        Text(card.todo).font(.body)
        if let n = card.ifNot, !n.isEmpty { Text(TL.ifNot + n).font(.subheadline).foregroundStyle(.secondary) }
    }

    @ViewBuilder private var seeBody: some View {
        if let text = card.see?.text, !text.isEmpty { Text(text) }
        if let path = card.see?.path, !path.isEmpty {
            Label(path.joined(separator: " › "), systemImage: "location").font(.subheadline).foregroundStyle(.secondary)
        }
        ForEach(card.see?.images ?? []) { img in
            VStack(alignment: .leading, spacing: 4) {
                PageAuthImage(api: ctx.api, path: "/api/collab/files/\(img.fileId)")
                    .clipShape(RoundedRectangle(cornerRadius: KitShape.card - 8, style: .continuous))
                if let c = img.caption, !c.isEmpty { Text(c).font(.footnote).foregroundStyle(.secondary) }
            }
        }
        if let r = card.see?.report, !r.isEmpty {
            Text((try? AttributedString(markdown: r, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(r)).font(.callout)
        }
    }

    @ViewBuilder private var tryBody: some View {
        if let steps = card.tryIt?.steps, !steps.isEmpty {
            ForEach(Array(steps.enumerated()), id: \.offset) { i, s in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(i + 1). \(s.do)")
                    if let e = s.expect, !e.isEmpty { Text(TL.expect + e).font(.subheadline).foregroundStyle(.secondary) }
                }
            }
        } else {
            Text(card.tryIt?.none ?? TL.tryNone)
        }
    }
}

// MARK: 怎么回

private struct CardReply: View {
    let card: TCard
    let model: TicketModel
    let ctx: NativePageContext
    @State private var fixing = false
    @State private var text = ""
    @State private var pick: String?
    @State private var picks: [String: Bool] = [:]
    @FocusState private var focus: Bool

    private var mode: String { card.reply?.mode ?? "pass" }
    private var hasChoices: Bool { mode == "choice" || mode == "yesno" }
    private var okTitle: String {
        mode == "done" ? TL.done : mode == "close" ? TL.close : card.kind == "dev" ? TL.approve : TL.pass
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch mode {
            case "choice": options
            case "yesno": items
            case "upload", "brand": webOnly
            default: EmptyView()
            }
            if mode != "upload" && mode != "brand" {
                if fixing {
                    TextField(TL.fixPlaceholder, text: $text, axis: .vertical).lineLimit(1...5).focused($focus)
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                        .accessibilityIdentifier("ticket.reply.text")
                }
                buttons
            }
        }
        .padding(.vertical, 4)
    }

    private var options: some View {
        VStack(spacing: 8) {
            ForEach(card.reply?.options ?? []) { o in
                Button { pick = o.key } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(o.title).font(.body.weight(.semibold))
                            if let s = o.sub, !s.isEmpty { Text(s).font(.footnote).foregroundStyle(.secondary) }
                        }
                        Spacer()
                        if o.rec == true { KitTag(TL.rec, tint: DigitaqChatKit.KitColor.accentInk) }
                        Image(systemName: pick == o.key ? "checkmark.circle.fill" : "circle").foregroundStyle(pick == o.key ? Color(uiColor: DigitaqChatKit.KitColor.accentInk) : .secondary)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 10).frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .glassEffect(pick == o.key ? .regular.tint(Color(uiColor: DigitaqChatKit.KitColor.accentFill).opacity(0.25)) : .regular, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .accessibilityIdentifier("ticket.opt.\(o.key)")
            }
        }
    }

    private var items: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(card.reply?.items ?? []) { i in
                VStack(alignment: .leading, spacing: 6) {
                    Text(i.q)
                    HStack(spacing: 8) {
                        ForEach([true, false], id: \.self) { v in
                            Button(v ? TL.yes : TL.no) { picks[i.key] = v }
                                .buttonStyle(.glass)
                                .tint(picks[i.key] == v ? Color(uiColor: DigitaqChatKit.KitColor.accentFill) : nil)
                                .accessibilityIdentifier("ticket.yn.\(i.key).\(v ? "y" : "n")")
                        }
                        if let r = i.rec { Text("\(TL.rec)：\(r ? TL.yes : TL.no)").font(.footnote).foregroundStyle(.secondary) }
                    }
                }
            }
        }
    }

    private var webOnly: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(mode == "upload" ? "这张卡要上传文件，在网页版里回复。" : "这张卡在网页版里回复。").foregroundStyle(.secondary)
            KitCapsule("在网页版打开", icon: "safari") { ctx.openWeb("/?ticket=\(card.ticket)&nativeOff=1") }
        }
    }

    private var hasWords: Bool { fixing && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private var buttons: some View {
        HStack(spacing: 8) {
            Button(hasChoices ? TL.say : TL.fix) {
                fixing.toggle(); if fixing { focus = true }
            }
            .buttonStyle(.glass).tint(fixing ? Color(uiColor: DigitaqChatKit.KitColor.accentFill) : nil)
            .accessibilityIdentifier("ticket.reply.fix")
            Spacer(minLength: 0)
            Button { Task { await submit() } } label: {
                Label(hasWords ? TL.sendLabel : (mode == "choice" || mode == "yesno" ? TL.pick : okTitle), systemImage: "checkmark")
            }
            .buttonStyle(.glassProminent)
            .disabled(model.sending || !canSubmit)
            .accessibilityIdentifier("ticket.reply.ok")
        }
    }

    private var canSubmit: Bool {
        if fixing && !hasChoices { return hasWords }
        if hasWords { return true }
        if mode == "choice" { return pick != nil }
        if mode == "yesno" { return !picks.isEmpty }
        return !fixing
    }

    private func submit() async {
        guard canSubmit, !model.sending else { return }
        let said = hasWords
        let ok: Bool? = said ? (hasChoices ? nil : false) : (mode != "yesno" || !picks.values.contains(false))
        let done = await model.reply(card: card, ok: ok, text: said ? text : nil,
                                     choice: mode == "choice" ? pick : nil, picks: mode == "yesno" ? picks : nil)
        if done && ok == true && !said { ctx.close() }
    }

}

private struct AnsweredRow: View {
    let card: TCard
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: card.answer?.ok == true ? "checkmark.circle.fill" : "arrow.uturn.backward.circle.fill")
                .foregroundStyle(Color(uiColor: card.answer?.ok == true ? DigitaqChatKit.KitColor.greenInk : DigitaqChatKit.KitColor.orangeInk)).font(.title3)
            VStack(alignment: .leading, spacing: 2) {
                Text(TL.kind(card.kind) + " " + TL.answered).font(.headline)
                if let t = card.answer?.text, !t.isEmpty { Text(t).font(.subheadline) }
                Text(TL.ago(card.answer?.at)).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

// MARK: 全部情况里的块

private struct MessageRow: View {
    let m: TMessage
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                if m.unread == true { Circle().fill(Color(uiColor: DigitaqChatKit.KitColor.accentInk)).frame(width: 8, height: 8) }
                Text(m.text)
            }
            Text(TL.ago(m.at)).font(.footnote).foregroundStyle(.secondary)
        }
    }
}

private struct Quote: View {
    let text: String
    var foot: String = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text)
            if !foot.isEmpty { Text(foot).font(.footnote).foregroundStyle(.secondary) }
        }
        .padding(.leading, 12)
        .overlay(alignment: .leading) { Capsule().fill(Color.secondary.opacity(0.4)).frame(width: 3) }
    }
}

private struct StepsBlock: View {
    let ticket: TTicket
    @State private var all = false
    var body: some View {
        let segs = TL.seg(ticket)
        VStack(alignment: .leading, spacing: 8) {
            KitSegmentBar(segs.map(\.state))
                .accessibilityLabel("共六段，已完成 \(segs.filter { $0.state == .done }.count) 段")
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 0) { ForEach(Array(segs.enumerated()), id: \.offset) { Text($1.name).font(.caption2).frame(maxWidth: .infinity).foregroundStyle($1.state == .current ? Color.primary : .secondary) } }
                Text(segs.first { $0.state == .current }?.name ?? "").font(.caption)
            }
            DisclosureGroup(TL.allSteps, isExpanded: $all) {
                ForEach(ticket.steps) { s in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: s.state == "done" ? "checkmark.circle.fill" : s.state == "cur" ? "circle.inset.filled" : s.state == "skipped" ? "minus.circle" : "circle")
                            .foregroundStyle(s.state == "done" ? Color(uiColor: DigitaqChatKit.KitColor.greenInk) : s.state == "cur" ? Color(uiColor: DigitaqChatKit.KitColor.accentInk) : .secondary)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.name ?? s.key).fontWeight(s.state == "cur" ? .bold : .regular)
                            if s.state != "todo", let sm = s.summary, !sm.isEmpty { Text(sm).font(.footnote).foregroundStyle(.secondary) }
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }
}

private struct LaneRow: View {
    let lane: TLane
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(lane.title).font(.body.weight(.semibold))
                Spacer()
                KitTag(TL.lane(lane.state), tint: lane.state == "blocked" ? DigitaqChatKit.KitColor.redInk : lane.state == "done" ? DigitaqChatKit.KitColor.greenInk : DigitaqChatKit.KitColor.accentInk)
            }
            HStack(spacing: 8) {
                if let a = lane.assignee, !a.isEmpty { Label(a, systemImage: "person").labelStyle(.titleAndIcon) }
                if lane.state == "doing", let d = TL.since(lane.startedAt) { Text("已 \(d)") }
                if let n = lane.queueAhead { Text("前面还有 \(n) 项") }
                if let h = TL.since(lane.heartbeatAt), lane.state == "doing" { Text("\(h)前更新") }
            }
            .font(.footnote).foregroundStyle(.secondary)
            if let n = lane.note, !n.isEmpty { Text(n).font(.subheadline) }
        }
        .padding(.vertical, 2)
    }
}

// MARK: 留言条（safeAreaInset(bottom)）

private struct SayBar: View {
    let model: TicketModel
    let informal: Bool
    @State private var text = ""
    @FocusState private var focus: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if informal { Text(TL.informal).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 16) }
            HStack(spacing: 8) {
                TextField(TL.sayPlaceholder, text: $text, axis: .vertical)
                    .lineLimit(1...5).focused($focus)
                    .padding(.horizontal, 16).frame(minHeight: KitChrome.capsuleHeight)
                    .glassEffect(.regular, in: RoundedRectangle(cornerRadius: KitChrome.capsuleHeight / 2, style: .continuous))
                    .accessibilityIdentifier("ticket.say.text")
                Button {
                    let x = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !x.isEmpty else { return }
                    Task { if await model.say(x) { text = ""; focus = false } }
                } label: {
                    Image(systemName: "arrow.up").font(.system(size: KitChrome.buttonSymbolSize, weight: .semibold))
                        .frame(width: KitChrome.capsuleHeight, height: KitChrome.capsuleHeight)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.tint(Color(uiColor: DigitaqChatKit.KitColor.accentFill)).interactive(), in: Circle())
                .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.sending)
                .accessibilityLabel(TL.sendLabel)
                .accessibilityIdentifier("ticket.say.send")
            }
            .padding(.horizontal, 12)
        }
        .padding(.vertical, 8)
    }
}

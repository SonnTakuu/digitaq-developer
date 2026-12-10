// 动态页（F1）：待处理／已处理两组（读看板），其下是动态记录（按天分组，卡片事件可展开）。结构和叫法同网页。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct FeedData: Sendable {
    let board: Board
    let feed: FeedPage
}

struct FeedView: View {
    let ctx: NativePageContext
    let project: String
    let data: FeedData
    let reload: @MainActor () async -> Void

    @State private var extra: [FeedItem] = []
    @State private var more: Bool?
    @State private var next: Int?
    @State private var loadingMore = false
    @State private var moreFailed = false
    @State private var at = "todo"
    @Environment(\.pageTier) private var tier

    private var items: [FeedItem] { data.feed.items + extra }
    private var hasMore: Bool { more ?? data.feed.more ?? false }

    var body: some View {
        let n = Notices.rows(board: data.board, project: project)
        ScrollViewReader { proxy in
            List {
                noticeSection(id: "todo", title: "待处理", rows: n.todo.filter { !$0.isInfo }, info: n.todo.filter(\.isInfo),
                              empty: "暂无待处理事项。", icon: "checkmark.circle", note: nil)
                noticeSection(id: "done", title: "已处理", rows: n.done, info: [], empty: "近 14 天暂无已处理事项。", icon: "tray",
                              note: "显示处理方式及时间，保留 14 天。")
                logSection
            }
            .listStyle(.insetGrouped)
            .safeAreaInset(edge: .top, spacing: 0) { jumpBar(todo: n.todo.count, proxy: proxy) }
        }
    }

    // MARK: 固定条（待处理｜已处理）

    private func jumpBar(todo: Int, proxy: ScrollViewProxy) -> some View {
        HStack(spacing: KitChrome.gapBetweenGroups) {
            HStack(spacing: KitChrome.gapInGroup) {
                KitCapsule("待处理", icon: "tray", tint: at == "todo" ? DevTint.accent : nil) { jump("todo", proxy) }
                    .overlay(alignment: .topTrailing) { if todo > 0 { KitCountBadge(min(todo, 99)).offset(x: 6, y: -6) } }
                KitCapsule("已处理", icon: "checkmark.circle", tint: at == "done" ? DevTint.accent : nil) { jump("done", proxy) }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, KitChrome.margin).padding(.vertical, KitChrome.gapInGroup)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func jump(_ k: String, _ proxy: ScrollViewProxy) {
        at = k
        withAnimation(.snappy) { proxy.scrollTo("fdng-\(k)", anchor: .top) }
    }

    // MARK: 待处理／已处理

    @ViewBuilder
    private func noticeSection(id: String, title: String, rows: [NoticeRow], info: [NoticeRow], empty: String, icon: String, note: String?) -> some View {
        Section {
            if rows.isEmpty && info.isEmpty {
                ContentUnavailableView(empty, systemImage: icon).listRowBackground(Color.clear)
            }
            ForEach(rows) { row in NoticeRowView(row: row) { open(row) } }
            if !info.isEmpty {
                Text("结果通知 · \(info.count)").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                    .listRowBackground(Color.clear).listRowSeparator(.hidden)
                ForEach(info) { row in NoticeRowView(row: row) { open(row) } }
            }
        } header: {
            Text(title).id("fdng-\(id)")
        } footer: {
            if let note { Text(note) }
        }
    }

    private func open(_ row: NoticeRow) {
        if let t = row.ticket { ctx.openWeb("/?ticket=\(t)") }
    }

    // MARK: 动态记录

    @ViewBuilder
    private var logSection: some View {
        Section {
            Text("保留最近 14 天的看板操作记录。记录不发送通知，不计入未读数。").font(.footnote).foregroundStyle(.secondary)
                .listRowBackground(Color.clear)
        }
        ForEach(days, id: \.key) { day in
            Section(Fmt.dayName(day.date)) { ForEach(day.items) { FeedRow(item: $0, ctx: ctx) } }
        }
        Section {
            if items.isEmpty {
                Text("此期间暂无记录。").foregroundStyle(.secondary).frame(maxWidth: .infinity).listRowBackground(Color.clear)
            } else if hasMore {
                HStack {
                    Spacer()
                    KitCapsule(moreFailed ? "再试一次" : "查看更早的记录") { Task { await loadMore() } }.disabled(loadingMore)
                    Spacer()
                }.listRowBackground(Color.clear)
            }
        }
    }

    private struct Day { let key: String; let date: Date; let items: [FeedItem] }
    private var days: [Day] {
        var out: [Day] = []
        for x in items {
            let k = Fmt.cal.startOfDay(for: x.date).description
            if let i = out.indices.last, out[i].key == k { out[i] = Day(key: k, date: out[i].date, items: out[i].items + [x]) }
            else { out.append(Day(key: k, date: x.date, items: [x])) }
        }
        return out
    }

    @MainActor private func loadMore() async {
        guard !loadingMore, let cursor = next ?? data.feed.next else { return }
        loadingMore = true; moreFailed = false
        defer { loadingMore = false }
        var q = [URLQueryItem(name: "limit", value: "40"), URLQueryItem(name: "before", value: String(cursor))]
        if project != "all" { q.append(URLQueryItem(name: "project", value: project)) }
        do {
            let p: FeedPage = try await ctx.api.get("/api/collab/feed", query: q)
            let have = Set(items.map(\.id))
            extra += p.items.filter { !have.contains($0.id) }
            more = p.more ?? false; next = p.next
        } catch { moreFailed = true }
    }
}

/// 一行待处理／已处理（素材库 ui.list-row＋ui.badge）：号码、类型、时间；标题；一句话；右边状态。
private struct NoticeRowView: View {
    let row: NoticeRow
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        if let t = row.ticket { KitTagBadge(Fmt.nb(t), tint: DigitaqChatKit.KitColor.accentInk) }
                        KitTagBadge(row.label)
                        Text(Fmt.when(row.at)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Text(row.title).font(.headline).lineLimit(2)
                    Text(row.isDone ? "\(row.how ?? "") · \(Fmt.when(row.doneAt ?? row.at))" : row.text)
                        .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                }
                Spacer(minLength: 4)
                if row.isDone { KitTagBadge("已处理", icon: "checkmark", tint: DigitaqChatKit.KitColor.greenInk) }
                else if row.isInfo { KitTagBadge("打开即处理", icon: "eye", tint: DigitaqChatKit.KitColor.accentInk) }
                else { KitTagBadge("待回复", icon: "clock", tint: DigitaqChatKit.KitColor.orangeInk) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("feed.notice.\(row.id)")
    }
}

/// 动态记录一行：时间·谁·做了什么·号码；有正文或卡片的可展开。
private struct FeedRow: View {
    let item: FeedItem
    let ctx: NativePageContext
    @State private var open = false

    private var detail: String? {
        if let c = item.cardFull {
            var s = c.todo ?? ""
            if let i = c.ifNot, !i.isEmpty { s += "\n" + i }
            if let a = c.answer { s += "\n\n你的回答：" + ((a.ok == false ? "退回：" : "") + (a.text ?? "通过")) } else if c.state == "pending" { s += "\n\n待回复。" }
            return s.isEmpty ? nil : s
        }
        return item.body
    }
    private var chips: [(String, String)] {
        var o: [(String, String)] = []
        if let t = item.ticket { o.append((t, t)) }
        if let c = item.card { o.append((c, item.ticket ?? c)) }
        else if let i = item.idea { o.append((i, i)) }
        return o
    }

    var body: some View {
        let head = VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Fmt.hm(item.date)).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                (Text(item.whoName ?? item.who ?? "").bold().foregroundStyle(who) + Text(" ") + Text(Fmt.nb(item.text)))
                    .font(.subheadline)
            }
            if !chips.isEmpty {
                HStack(spacing: 6) {
                    ForEach(chips, id: \.0) { c in
                        Button { ctx.openWeb("/?ticket=\(c.1)") } label: { KitTagBadge(Fmt.nb(c.0), tint: DigitaqChatKit.KitColor.accentInk) }
                            .buttonStyle(.plain)
                    }
                }
            }
        }
        if let d = detail {
            DisclosureGroup(isExpanded: $open) { Text(d).font(.subheadline).foregroundStyle(.secondary).textSelection(.enabled) } label: { head }
        } else { head }
    }

    private var who: Color {
        switch item.who {
        case "owner": Color(uiColor: DigitaqChatKit.KitColor.accentInk)
        case "pm": Color(uiColor: DigitaqChatKit.KitColor.av4a)
        case "dev": Color(uiColor: DigitaqChatKit.KitColor.av3a)
        case "ops": Color(uiColor: DigitaqChatKit.KitColor.av1a)
        default: .secondary
        }
    }
}

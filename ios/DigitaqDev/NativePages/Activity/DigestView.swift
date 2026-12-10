// 总结页（F2）：进度简报卡（离开期间）。范围键今天／近 24 小时，按天回看，折叠头，判断行选项键。结构和叫法同网页 ui.digest-card。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct DigestView: View {
    let ctx: NativePageContext
    enum Nav: Hashable { case main, days, day(String), item(String, Int) }
    @State private var range = "since"
    @State private var nav: Nav = .main
    @AppStorage("dq.native.dg.open") private var open = true

    var body: some View {
        ScrollView {
            VStack(spacing: KitChrome.gapBetweenGroups) {
                header
                if open { content }
            }
            .padding(KitChrome.margin)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
    }

    private var header: some View {
        Button { open.toggle() } label: {
            HStack {
                Text("离开期间").font(.headline)
                Spacer()
                Image(systemName: "chevron.down").rotationEffect(.degrees(open ? 0 : -90)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 16).frame(minHeight: KitChrome.capsuleHeight + 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .kitPanel()
        .accessibilityIdentifier("digest.fold")
    }

    @ViewBuilder
    private var content: some View {
        VStack(alignment: .leading, spacing: 12) {
            controls
            switch nav {
            case .main:
                PageLoad({ [api = ctx.api, range] in try await api.get("/api/digest", query: [.init(name: "range", value: range)], as: ActivityDigest.self) }) { d, reload in
                    DigestBody(digest: d, ctx: ctx, range: nil, markSeen: true, reload: reload)
                }.id(range)
            case .days:
                PageLoad({ [api = ctx.api] in try await api.get("/api/digest/history/days", as: DigestDays.self) }) { r, _ in
                    if r.days.isEmpty { Text("还没有留下记录的日期").foregroundStyle(.secondary) }
                    ForEach(r.days, id: \.self) { d in navRow(d) { nav = .day(d) } }
                }
            case .day(let day):
                PageLoad({ [api = ctx.api] in try await api.get("/api/digest/history", query: [.init(name: "day", value: day)], as: ActivityDigestHistory.self) }) { r, _ in
                    if r.items.isEmpty { Text("还没有留下记录的日期").foregroundStyle(.secondary) }
                    ForEach(Array(r.items.enumerated()), id: \.offset) { i, d in
                        navRow("\(Fmt.dg(d.seenAt?.date ?? d.to.date).suffix(5)) · \(Fmt.dg(d.from.date)) 到 \(Fmt.dg(d.to.date))") { nav = .item(day, i) }
                    }
                }
            case .item(let day, let i):
                PageLoad({ [api = ctx.api] in try await api.get("/api/digest/history", query: [.init(name: "day", value: day)], as: ActivityDigestHistory.self) }) { r, reload in
                    if r.items.indices.contains(i) { DigestBody(digest: r.items[i], ctx: ctx, range: "hist", markSeen: false, reload: reload) }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 120, alignment: .topLeading)
        .kitPanel()
    }

    private var controls: some View {
        HStack(spacing: KitChrome.gapInGroup) {
            if nav == .main {
                KitCapsule("今天", tint: range == "today" ? DevTint.accent : nil) { range = range == "today" ? "since" : "today" }
                KitCapsule("近 24 小时", tint: range == "24h" ? DevTint.accent : nil) { range = range == "24h" ? "since" : "24h" }
                Spacer(minLength: 0)
                KitCapsule("按天回看", icon: "calendar") { nav = .days }
            } else {
                KitCapsule("返回", icon: "chevron.left") {
                    switch nav { case .item(let d, _): nav = .day(d); case .day: nav = .days; default: nav = .main }
                }
                Spacer(minLength: 0)
            }
        }
    }

    private func navRow(_ title: String, _ go: @escaping () -> Void) -> some View {
        Button(action: go) {
            HStack { Text(title).font(.subheadline); Spacer(); Image(systemName: "chevron.right").foregroundStyle(.secondary) }
                .padding(.vertical, 8).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
}

private struct DigestBody: View {
    let digest: ActivityDigest
    let ctx: NativePageContext
    let range: String?
    let markSeen: Bool
    let reload: @MainActor () async -> Void
    @State private var picked: [String: String] = [:]
    @State private var pickError: String?

    private static let groups: [(String, String)] = [("done", "完成"), ("advanced", "推进了"), ("started", "新开工"), ("waiting", "阻塞 · 待处理"), ("soon", "很快会好")]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(range == "hist" ? "\(Fmt.dg(digest.from.date)) 到 \(Fmt.dg(digest.to.date))" : "\(Fmt.dg(digest.from.date)) 到现在")
                .font(.footnote).foregroundStyle(.secondary)
            if let s = digest.prose?.summary, !s.isEmpty { Text(s).font(.subheadline) }
            ForEach(digest.projects) { p in project(p) }
            if let j = digest.judgments, !j.isEmpty { judgments(j) }
            let t = digest.totals
            Text("离开期间完成 \(t?.done ?? 0) 项、推进 \(t?.advanced ?? 0) 项，当前 \(t?.linesDoing ?? 0) 条执行线运行中")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: digest.id) {
            guard markSeen else { return }
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { try? await ctx.api.perform("POST", "/api/digest/seen", json: ["id": digest.id]) }
        }
    }

    @ViewBuilder
    private func project(_ p: ActivityDigestProject) -> some View {
        let shown = Self.groups.filter { !(p.groups?[$0.0] ?? []).isEmpty }
        VStack(alignment: .leading, spacing: 8) {
            Text(p.label).font(.headline)
            if shown.isEmpty { Text("没有变化").font(.subheadline).foregroundStyle(.secondary) }
            ForEach(shown, id: \.0) { key, name in
                VStack(alignment: .leading, spacing: 4) {
                    Text(name).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    ForEach(p.groups?[key] ?? []) { f in fact(f) }
                }
            }
        }
    }

    @ViewBuilder
    private func fact(_ f: DigestFact) -> some View {
        let text = digest.prose?.items?[f.id] ?? f.text ?? ""
        if let t = f.ticket {
            Button { ctx.openWeb("/?ticket=\(t)") } label: {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    KitTagBadge(Fmt.nb(t), tint: DigitaqChatKit.KitColor.accentInk)
                    if let c = f.cardId { KitTagBadge(c) }
                    Text(text).font(.subheadline).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                }.contentShape(Rectangle())
            }.buttonStyle(.plain)
        } else { Text(text).font(.subheadline) }
    }

    private func judgments(_ list: [ActivityDigestJudgment]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("团队做的判断 · \(list.count) 条").font(.headline)
            ForEach(list) { j in
                let answered = picked[j.msgUid] ?? j.answer?.optionKey
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        if let t = ([j.ticket] + (j.refs ?? []).map(Optional.some)).compactMap({ $0 }).first(where: { $0.range(of: #"^T-\d+$"#, options: .regularExpression) != nil }) {
                            KitTagBadge(Fmt.nb(t), tint: DigitaqChatKit.KitColor.accentInk)
                        }
                        Text(why(j.text)).font(.subheadline).lineLimit(2)
                    }
                    ActivityFlowLayout {
                        ForEach(Array((j.options ?? []).enumerated()), id: \.element.key) { i, o in
                            let on = answered == o.key
                            Button { Task { await pick(j, o) } } label: {
                                HStack(spacing: 4) { if on { Image(systemName: "checkmark") }; Text(o.label).lineLimit(1) }
                                    .font(.subheadline).padding(.horizontal, 14).frame(minHeight: KitChrome.capsuleHeight)
                            }
                            .buttonStyle(.glass).tint(on || (answered == nil && i == 0) ? Color(uiColor: DigitaqChatKit.KitColor.accentFill) : nil)
                            .disabled(answered != nil && !on)
                        }
                    }
                }
            }
            if let pickError { Text(pickError).font(.footnote).foregroundStyle(Color(uiColor: DigitaqChatKit.KitColor.redInk)) }
        }
    }

    private func why(_ x: String?) -> String {
        let lines = (x ?? "").replacingOccurrences(of: #"[*_`#>\[\]]"#, with: "", options: .regularExpression)
            .split(separator: "\n").map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ") }.filter { !$0.isEmpty }
        return String((lines.first { $0.count > 12 } ?? lines.first ?? "").prefix(80))
    }

    @MainActor private func pick(_ j: ActivityDigestJudgment, _ o: ActivityDigestOption) async {
        pickError = nil
        do {
            try await ctx.api.perform("POST", "/api/collab/sv/\(j.msgUid)/pick", json: ["optionKey": o.key])
            picked[j.msgUid] = o.key
        } catch let e as PageAPIError { pickError = e.message.isEmpty ? e.code : e.message; await reload() }
        catch { pickError = error.localizedDescription }
    }
}

/// 选项键一行放不下就折行。
private struct ActivityFlowLayout: Layout {
    var spacing: CGFloat = KitChrome.gapInGroup
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { arrange(proposal.width ?? .infinity, subviews).size }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let r = arrange(bounds.width, subviews)
        for (i, f) in r.frames.enumerated() { subviews[i].place(at: CGPoint(x: bounds.minX + f.minX, y: bounds.minY + f.minY), proposal: ProposedViewSize(f.size)) }
    }
    private func arrange(_ width: CGFloat, _ subs: Subviews) -> (size: CGSize, frames: [CGRect]) {
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, maxW: CGFloat = 0
        var frames: [CGRect] = []
        for s in subs {
            let sz = s.sizeThatFits(.unspecified)
            if x > 0 && x + sz.width > width { x = 0; y += rowH + spacing; rowH = 0 }
            frames.append(CGRect(origin: CGPoint(x: x, y: y), size: sz))
            x += sz.width + spacing; rowH = max(rowH, sz.height); maxW = max(maxW, x - spacing)
        }
        return (CGSize(width: maxW, height: y + rowH), frames)
    }
}

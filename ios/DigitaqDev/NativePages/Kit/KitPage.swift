// 素材库页（原生版，T-431）。结构树 K1–K5：NavigationStack＋.searchable＋分段（素材卡｜名称表）＋五区胶囊＋组跳转＋卡格／名称表＋详情 sheet。
// 数据：和网页同一份 /kit-catalog.json（经 PageAPI，同一后端）。
// 没做原生版的：设计规范阅读（?kitdoc=，走 openWeb）、详情的调参／预设／「请 Supervisor 改」、相关规则。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct KitPage: View {
    let ctx: NativePageContext
    var body: some View {
        PageStack(title: KitWords.t("title")) {
            PageLoad({ try await ctx.api.get("/kit-catalog.json", as: KitCatalog.self) }) { catalog, _ in
                KitBrowser(catalog: catalog, ctx: ctx)
            }
        }
    }
}

private struct KitBrowser: View {
    let catalog: KitCatalog
    let ctx: NativePageContext
    @Environment(\.pageTier) private var tier
    @State private var query = ""
    @State private var zone: String
    @State private var names: Bool
    @State private var openID: String?
    private let by: [String: KitEntry]

    init(catalog: KitCatalog, ctx: NativePageContext) {
        self.catalog = catalog; self.ctx = ctx; by = catalog.by
        let z = ctx.params["kitzone"] ?? "part"
        _zone = State(initialValue: KitZones.all.contains { $0.id == z } ? z : "part")
        _names = State(initialValue: ctx.params["kitview"] == "names")
        _openID = State(initialValue: ctx.params["kit"].flatMap { catalog.by[$0] != nil ? $0 : nil })
    }

    private var searching: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty }
    private var matched: [KitEntry] { catalog.entries.filter { $0.matches(query) } }
    private var sampled: Int { catalog.entries.filter { KitSamples.has($0.id) }.count }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14, pinnedViews: []) {
                    Text(KitWords.t("sub", ["n": "\(catalog.entries.count)", "m": "\(sampled)"]))
                        .font(.footnote).foregroundStyle(.secondary)
                    Picker(KitWords.t("view"), selection: $names) {
                        Text(KitWords.t("view.cards")).tag(false)
                        Text(KitWords.t("view.names")).tag(true)
                    }
                    .pickerStyle(.segmented)
                    if names { namesBody } else {
                        zoneBar
                        cardsBody(proxy)
                    }
                }
                .padding(.horizontal, KitChrome.margin).padding(.bottom, 24)
            }
        }
        .searchable(text: $query, prompt: KitWords.t("search"))
        .sheet(isPresented: Binding(get: { openID != nil }, set: { if !$0 { openID = nil } })) {
            if let id = openID, let e = by[id] {
                KitDetail(entry: e, by: by, ctx: ctx, open: { openID = $0 }, close: { openID = nil })
            }
        }
    }

    // MARK: 五区胶囊（K3）

    private var zoneBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            GlassEffectContainer {
                HStack(spacing: KitChrome.gapInGroup) {
                    ForEach(KitZones.all, id: \.id) { z in
                        let on = !searching && zone == z.id
                        Button { zone = z.id } label: {
                            HStack(spacing: 6) {
                                Text(KitWords.t(z.word)).lineLimit(1)
                                KitCountBadge(catalog.entries.filter { $0.zone == z.id }.count)
                            }
                            .font(.subheadline).padding(.horizontal, 14).frame(minHeight: KitChrome.capsuleHeight)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(on ? .regular.tint(Color(uiColor: DigitaqChatKit.KitColor.accentFill)).interactive() : .regular.interactive(), in: Capsule())
                        .accessibilityAddTraits(on ? .isSelected : [])
                        .accessibilityIdentifier("kit.zone.\(z.id)")
                    }
                }
            }
        }
        .scrollClipDisabled()
    }

    // MARK: 素材卡（K4）

    @ViewBuilder private func cardsBody(_ proxy: ScrollViewProxy) -> some View {
        if matched.isEmpty {
            Text(KitWords.t("none")).foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 40)
        } else if searching {
            ForEach(KitZones.all, id: \.id) { z in
                let rows = matched.filter { $0.zone == z.id }
                if !rows.isEmpty { section(id: z.id, title: KitWords.t(z.word), rows: rows) }
            }
        } else {
            let rows = catalog.entries.filter { $0.zone == zone }
            let groups = (catalog.groups[zone] ?? []).map { g in (g, rows.filter { $0.group == g.id }) }.filter { !$0.1.isEmpty }
            if groups.isEmpty {
                section(id: zone, title: nil, rows: rows)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: KitChrome.gapInGroup) {
                        ForEach(groups, id: \.0.id) { g, r in
                            KitCapsule("\(g.name.local) \(r.count)") { withAnimation { proxy.scrollTo("kit-zone-\(g.id)", anchor: .top) } }
                        }
                    }
                }
                .scrollClipDisabled()
                ForEach(groups, id: \.0.id) { g, r in section(id: g.id, title: "\(g.name.local)  \(r.count)", rows: r) }
            }
        }
    }

    private func section(id: String, title: String?, rows: [KitEntry]) -> some View {
        let rank = { (e: KitEntry) in KitZones.top.firstIndex(of: e.id) ?? 99 }
        let withSample = rows.filter { KitSamples.has($0.id) }.sorted { rank($0) < rank($1) }
        let textOnly = rows.filter { !KitSamples.has($0.id) }
        return VStack(alignment: .leading, spacing: 10) {
            if let title { Text(title).font(.headline).padding(.top, 6) }
            if !withSample.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 158), spacing: 10)], spacing: 10) {
                    ForEach(withSample) { e in
                        Button { openID = e.id } label: {
                            VStack(alignment: .leading, spacing: 0) {
                                KitStage(id: e.id, height: 118).allowsHitTesting(false).accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e.name.local).font(.subheadline.bold()).lineLimit(1)
                                    if KitWords.lang != "en" { Text(e.name.en).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                                    Text(e.id).font(.caption2.monospaced()).foregroundStyle(.tertiary).lineLimit(1)
                                }
                                .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .kitPanel(radius: KitShape.card)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("kit.card.\(e.id)")
                    }
                }
            }
            if !textOnly.isEmpty {
                if !withSample.isEmpty && title == nil || searching {
                    Text(KitWords.t("textOnly", ["n": "\(textOnly.count)"])).font(.footnote).foregroundStyle(.secondary)
                }
                VStack(spacing: 0) {
                    ForEach(textOnly) { e in
                        Button { openID = e.id } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e.name.local).font(.subheadline)
                                    if KitWords.lang != "en" { Text(e.name.en).font(.caption).foregroundStyle(.secondary) }
                                }
                                Spacer(minLength: 8)
                                Text(e.id).font(.caption2.monospaced()).foregroundStyle(.tertiary).lineLimit(1)
                            }
                            .padding(.horizontal, 14).padding(.vertical, 10).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if e.id != textOnly.last?.id { Divider().padding(.leading, 14) }
                    }
                }
                .kitPanel(radius: KitShape.card)
            }
        }
        .id("kit-zone-\(id)")
    }

    // MARK: 名称表（K4）

    @ViewBuilder private var namesBody: some View {
        if matched.isEmpty {
            Text(KitWords.t("none")).foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 40)
        } else {
            Text(KitWords.t("nn", ["n": "\(matched.count)"])).font(.footnote).foregroundStyle(.secondary)
            let wide = tier.width != .narrow
            VStack(spacing: 0) {
                if wide {
                    HStack(spacing: 8) { ForEach(["en", "zh", "ja", "al", "id"], id: \.self) { Text(KitWords.t("th.\($0)")).frame(maxWidth: .infinity, alignment: .leading) } }
                        .font(.caption.bold()).foregroundStyle(.secondary).padding(.horizontal, 14).padding(.vertical, 8)
                    Divider()
                }
                ForEach(matched) { e in
                    Button { openID = e.id } label: {
                        let al = (e.aliases ?? []).joined(separator: " / ")
                        Group {
                            if wide {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text(e.name.en).bold().frame(maxWidth: .infinity, alignment: .leading)
                                    Text(e.name.zh).frame(maxWidth: .infinity, alignment: .leading)
                                    Text(e.name.ja).frame(maxWidth: .infinity, alignment: .leading)
                                    Text(al.isEmpty ? "—" : al).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                                    Text(e.id).font(.caption.monospaced()).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                                }
                            } else {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e.name.en).bold()
                                    Text("\(e.name.zh) · \(e.name.ja)").foregroundStyle(.secondary)
                                    if !al.isEmpty { Text(al).foregroundStyle(.secondary) }
                                    Text(e.id).font(.caption.monospaced()).foregroundStyle(.tertiary)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                        .font(.subheadline).padding(.horizontal, 14).padding(.vertical, 10).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("kit.name.\(e.id)")
                    if e.id != matched.last?.id { Divider().padding(.leading, 14) }
                }
            }
            .kitPanel(radius: KitShape.card)
        }
    }
}

// MARK: 详情（K5）

private struct KitDetail: View {
    let entry: KitEntry
    let by: [String: KitEntry]
    let ctx: NativePageContext
    let open: (String) -> Void
    let close: () -> Void
    @State private var dark = false
    @State private var disabled = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    let names = [entry.name.en, entry.name.zh, entry.name.ja].reduce(into: [String]()) { if !$1.isEmpty && !$0.contains($1) { $0.append($1) } }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(names.joined(separator: " · ") + " · " + entry.id).font(.footnote).foregroundStyle(.secondary)
                        if let al = entry.aliases, !al.isEmpty { Text(KitWords.t("alias", ["a": al.joined(separator: " / ")])).font(.footnote).foregroundStyle(.secondary) }
                    }
                    if KitSamples.has(entry.id) {
                        KitStage(id: entry.id, dark: dark, disabled: disabled, height: 200)
                        VStack(spacing: 0) {
                            Toggle(KitWords.t("dark"), isOn: $dark).padding(.horizontal, 14).frame(minHeight: 48)
                            Divider().padding(.leading, 14)
                            Toggle(KitWords.t("dis"), isOn: $disabled).padding(.horizontal, 14).frame(minHeight: 48)
                        }
                        .kitPanel(radius: KitShape.card)
                    }
                    block(KitWords.t("use")) { Text(entry.purpose) }
                    if let parts = entry.composedOf, !parts.isEmpty {
                        block(KitWords.t(entry.tier == "assembly" ? "parts" : "structure")) {
                            FlowRow {
                                ForEach(parts, id: \.self) { id in
                                    if let p = by[id] { KitCapsule(p.name.local) { open(id) } }
                                }
                            }
                        }
                    }
                    if let u = entry.usedIn { block(KitWords.t("usedIn")) { Text(u) } }
                    if let f = entry.fixed, !f.isEmpty { block(KitWords.t("fixed")) { bullets(f) } }
                    if let f = entry.editable, !f.isEmpty { block(KitWords.t("editable")) { bullets(f) } }
                    if let u = entry.usage { block(KitWords.t("usage")) { Text(u).font(.footnote.monospaced()) } }
                    block(KitWords.t("where")) { Text(entry.platforms.joined(separator: " · ") + (entry.products.isEmpty ? "" : " | " + entry.products.joined(separator: " · "))) }
                }
                .padding(KitChrome.margin)
            }
            .navigationTitle(entry.name.local).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(KitWords.t("close"), systemImage: "xmark", action: close).accessibilityIdentifier("kit.detail.close") } }
        }
        .presentationDetents([.large])
    }

    private func block<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.headline)
            content().font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    private func bullets(_ a: [String]) -> some View {
        VStack(alignment: .leading, spacing: 4) { ForEach(a, id: \.self) { Text("• " + $0) } }
    }
}

/// 自动换行的一排（系统 Layout）。
private struct FlowRow: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { arrange(proposal.width ?? 320, subviews).size }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (i, f) in arrange(bounds.width, subviews).frames.enumerated() { subviews[i].place(at: CGPoint(x: bounds.minX + f.minX, y: bounds.minY + f.minY), proposal: .unspecified) }
    }
    private func arrange(_ width: CGFloat, _ subviews: Subviews) -> (size: CGSize, frames: [CGRect]) {
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, frames: [CGRect] = [], maxX: CGFloat = 0
        for s in subviews {
            let sz = s.sizeThatFits(.unspecified)
            if x > 0 && x + sz.width > width { x = 0; y += rowH + KitChrome.gapInGroup; rowH = 0 }
            frames.append(CGRect(origin: CGPoint(x: x, y: y), size: sz))
            x += sz.width + KitChrome.gapInGroup; rowH = max(rowH, sz.height); maxX = max(maxX, x)
        }
        return (CGSize(width: maxX, height: y + rowH), frames)
    }
}

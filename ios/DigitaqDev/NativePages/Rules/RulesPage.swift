// 规则库页（T-431，结构树 Developer-规则库页 R1–R5）。只读：规则目录＋正文／图解阅读＋页内搜索＋选段请 Supervisor 改。
// 数据：/api/collab/rules、/rules/<file>、/rules/<file>/guide、/rules-guide-assets/…（与网页同一份）。用词取实例设置 zh 字典 rl.*。
// 容器：PageSplit（窄＝单栏推入，宽＝目录＋阅读两栏）；正文用 ChatKit 的 MarkdownBlocks，图用 PageKit 的 KitFigure。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct RuleItem: Decodable, Hashable, Identifiable, Sendable {
    let file: String
    let name: String?
    let mtime: String
    var id: String { file }
    var title: String { name ?? String(file.dropLast(3)) }
}

struct RuleList: Decodable, Sendable { let items: [RuleItem] }

struct RuleDoc: Decodable, Sendable {
    struct Guide: Decodable, Sendable { let has: Bool; let stale: Bool?; let mtime: String? }
    struct Design: Decodable, Sendable { let text: String }
    struct Row: Decodable, Sendable, Hashable { let date: String; let what: String; let status: String? }
    let file: String
    let mtime: String
    let text: String
    let guide: Guide?
    let design: Design?
    let recent: [Row]?
    /// 原文＝正文＋（设计规范页）素材库的设计规范，同网页 rulMd。
    var source: String { text + (design.map { "\n\n" + $0.text } ?? "") }
}

struct RuleGuide: Decodable, Sendable { let file: String; let text: String }

enum RuleWords {
    static let title = "规则库"
    static let sub = "只读。显示的就是各 agent 读到的同一份规则文件，文件一改，刷新就能看到。"
    static let search = "在本页搜索"
    static let none = "没有可显示的规则"
    static let noneSub = "规则目录没有设置或里面没有 .md 文件。"
    static let pick = "选规则"
    static let ask = "让 Supervisor 改这条"
    static let draft = "请改这条："
    static let nohit = "没有"
    static let recent = "最近改动"
    static let stale = "图解待更新"
    static let viewGuide = "图解", viewText = "原文"

    static func when(_ iso: String) -> String {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let g = ISO8601DateFormatter()
        guard let d = f.date(from: iso) ?? g.date(from: iso) else { return iso }
        let o = DateFormatter(); o.locale = Locale(identifier: "zh_CN"); o.timeZone = TimeZone(identifier: "Asia/Tokyo")
        o.dateFormat = "yyyy/MM/dd HH:mm"; return o.string(from: d)
    }

    static func encode(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? s }

    /// 图解里的图地址（assets/<名>/<文件>，可能已被百分号编码）→ 后端图片接口，同网页 rulPicSrc。
    static func picPath(_ u: String) -> String {
        let rel = u.hasPrefix("assets/") ? String(u.dropFirst(7)) : u
        return "/api/collab/rules-guide-assets/" + rel.split(separator: "/", omittingEmptySubsequences: false).map { encode(String($0).removingPercentEncoding ?? String($0)) }.joined(separator: "/")
    }
}

struct RulesPage: View {
    let ctx: NativePageContext
    @State private var selection: String?
    @State private var started = false

    var body: some View {
        PageLoad({ try await ctx.api.get("/api/collab/rules", as: RuleList.self) }) { list, _ in
            if list.items.isEmpty {
                PageStack(title: RuleWords.title) {
                    ContentUnavailableView(RuleWords.none, systemImage: "book", description: Text(RuleWords.noneSub))
                }
            } else {
                PageSplit(title: RuleWords.title, selection: $selection) {
                    Section { ForEach(list.items) { r in
                        NavigationLink(value: r.file) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.title).font(.body.weight(.semibold)).lineLimit(2)
                                Text(RuleWords.when(r.mtime)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    } } footer: { Text(RuleWords.sub).font(.footnote) }
                } detail: { file in
                    RuleDetail(ctx: ctx, file: file, mention: ctx.params["mention"], wantText: ctx.params["view"] == "text")
                        .id(file)
                } empty: {
                    ContentUnavailableView(RuleWords.pick, systemImage: "book")
                }
                .onAppear {
                    guard !started else { return }
                    started = true
                    let want = ctx.params["rule"]
                    // 宽档默认选第一份（同网页）；窄档（单栏）不替他推入。
                    selection = list.items.contains { $0.file == want } ? want : (ctx.params["mention"] != nil ? list.items.first?.file : nil)
                }
            }
        }
    }
}

private struct RuleDetail: View {
    let ctx: NativePageContext
    let file: String
    let mention: String?
    let wantText: Bool

    @State private var doc: RuleDoc?
    @State private var guide: RuleGuide?
    @State private var failed = false
    @State private var showGuide = true
    @State private var query = ""
    @State private var cur = 0
    @State private var draft: String?
    @Environment(\.pageTier) private var tier

    private var guided: Bool { showGuide && doc?.guide?.has == true && guide != nil }
    private var bodyText: String { guided ? (guide?.text ?? "") : (doc?.source ?? "") }
    private var hits: [Int] { MarkdownBlocks.hits(in: bodyText, query: query, figures: guided) }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let doc {
                    VStack(alignment: .leading, spacing: 14) {
                        Text("\(doc.file) · 最后修改 \(RuleWords.when(doc.mtime))").font(.footnote).foregroundStyle(.secondary)
                        if doc.guide?.has == true { switchRow(doc) }
                        MarkdownBlocks(text: bodyText, paragraph: paragraph, highlight: query,
                                       currentBlock: hits.indices.contains(cur) ? hits[cur] : nil,
                                       figure: guided ? figure : nil, spacing: 10)
                            .textSelection(.enabled)
                        if let rows = doc.recent, !rows.isEmpty { recent(rows) }
                    }
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .padding(16)
                } else if failed {
                    ContentUnavailableView {
                        Label("没取到规则", systemImage: "exclamationmark.triangle")
                    } description: { Text("稍后再试一次。") } actions: {
                        Button("再试一次") { Task { await load() } }.buttonStyle(.glass)
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 200)
                }
            }
            .navigationTitle(doc.map { _ in file.replacingOccurrences(of: ".md", with: "") } ?? file)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .automatic), prompt: RuleWords.search)
            .toolbar { findBar(proxy) }
            .onChange(of: query) { cur = 0; jump(proxy) }
            .onChange(of: guided) { cur = 0 }
        }
        .task(id: file) { await load(); await poll() }
        .sheet(isPresented: Binding(get: { draft != nil }, set: { if !$0 { draft = nil } })) { DraftSheet(text: draft ?? "") }
    }

    // MARK: 零件

    private func switchRow(_ doc: RuleDoc) -> some View {
        HStack(spacing: 10) {
            Picker("查看方式", selection: $showGuide) {
                Text(RuleWords.viewGuide).tag(true); Text(RuleWords.viewText).tag(false)
            }.pickerStyle(.segmented).frame(maxWidth: 220)
            if doc.guide?.stale == true { KitCapsule(RuleWords.stale, icon: "clock.badge.exclamationmark") {}.allowsHitTesting(false) }
        }
    }

    private func recent(_ rows: [RuleDoc.Row]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(RuleWords.recent).font(.headline)
            ForEach(rows, id: \.self) { r in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(r.date).font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                    Text(r.what).font(.subheadline).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if let s = r.status, !s.isEmpty { Text(s).font(.caption).foregroundStyle(.secondary) }
                }
            }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading).kitPanel()
    }

    /// 选字后编辑菜单里加「让 Supervisor 改这条」（同网页选区键；草稿带《规则名》和引用）。
    private func paragraph(_ a: AttributedString) -> AnyView {
        AnyView(SelectableMessageText(text: a, conv: "rules", messageID: file, seq: 0, actionTitle: RuleWords.ask, actionIcon: "pencil.line") { q in
            draft = "《\(file.replacingOccurrences(of: ".md", with: ""))》\n" + q.text.split(separator: "\n", omittingEmptySubsequences: false).map { "> " + $0 }.joined(separator: "\n") + "\n\n" + RuleWords.draft
        })
    }

    private func figure(_ light: String, _ dark: String?, _ alt: String, _ cap: String) -> AnyView {
        AnyView(KitFigure(api: ctx.api, light: RuleWords.picPath(light), dark: dark.map(RuleWords.picPath), alt: alt, caption: cap))
    }

    @ToolbarContentBuilder private func findBar(_ proxy: ScrollViewProxy) -> some ToolbarContent {
        if !query.trimmingCharacters(in: .whitespaces).isEmpty {
            ToolbarItemGroup(placement: .bottomBar) {
                Text(hits.isEmpty ? RuleWords.nohit : "\(cur + 1) / \(hits.count)").font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                Spacer()
                Button("上一处", systemImage: "chevron.up") { step(-1, proxy) }.disabled(hits.isEmpty)
                Button("下一处", systemImage: "chevron.down") { step(1, proxy) }.disabled(hits.isEmpty)
            }
        }
    }

    private func step(_ d: Int, _ proxy: ScrollViewProxy) {
        guard !hits.isEmpty else { return }
        cur = (cur + d + hits.count) % hits.count
        jump(proxy)
    }

    private func jump(_ proxy: ScrollViewProxy) {
        guard hits.indices.contains(cur) else { return }
        let id = "md-\(hits[cur])"
        withAnimation(.snappy) { proxy.scrollTo(id, anchor: .top) }
    }

    // MARK: 读取

    private func load() async {
        do {
            let d: RuleDoc = try await ctx.api.get("/api/collab/rules/" + RuleWords.encode(file))
            doc = d; failed = false
            if wantText { showGuide = false }
            if let m = mention, query.isEmpty { query = m }
            if d.guide?.has == true { guide = try? await ctx.api.get("/api/collab/rules/" + RuleWords.encode(file) + "/guide") }
        } catch { if doc == nil { failed = true } }
    }

    /// 文件可能改了：30 秒再读一次，文字变了才换（同网页）。
    private func poll() async {
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(30))
            guard let r: RuleDoc = try? await ctx.api.get("/api/collab/rules/" + RuleWords.encode(file)) else { continue }
            if r.mtime != doc?.mtime || r.guide?.mtime != doc?.guide?.mtime {
                doc = r
                if r.guide?.has == true { guide = try? await ctx.api.get("/api/collab/rules/" + RuleWords.encode(file) + "/guide") }
            }
        }
    }
}

/// 请 Supervisor 改的草稿：原生版还没有对话页，先把草稿给他看并可复制，去 Supervisor 的对话里粘贴发送。
private struct DraftSheet: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    @State private var copied = false
    var body: some View {
        NavigationStack {
            ScrollView { Text(text).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(16) }
                .navigationTitle(RuleWords.ask).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("关闭", systemImage: "xmark") { dismiss() } }
                    ToolbarItem(placement: .primaryAction) {
                        Button(copied ? "已复制" : "复制草稿", systemImage: copied ? "checkmark" : "doc.on.doc") { UIPasteboard.general.string = text; copied = true }
                    }
                }
        }
        .presentationDetents([.medium, .large])
    }
}

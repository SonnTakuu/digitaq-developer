// T-431 弹层组（Developer）：灵感列表为底，上面叠四个弹层。节点编号照 kit-staging/handover/sdk-round-1206/Developer-弹层组/结构树.md。
// P1 灵感详情：宽档 .inspector，窄档 .sheet；动作 Menu（放一边／恢复／做成工单／不要了，不要了先过 confirmationDialog）
// P2 新建：Menu（和助手聊／新项目）→ .alert 带输入框（取消／建立，空名时「建立」置灰）
// P3 输入条：输入 T／C／I 号时，字后的灰字提示标题与「回车打开」（overlay，不量位置）；回车＝打开该工单
// P4 通知条：safeAreaInset(.bottom)，通知没开时出（开启通知／去设置／×）
// 数据：与网页同一份 /api/collab/ideas、/api/collab/board、/api/chat/conversations；用词取自网页字典 zh。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI
import UserNotifications

// MARK: 数据

struct OvIdea: Decodable, Identifiable, Hashable {
    let id: String
    var title: String?
    var text: String?
    var said: [String]?
    var state: String
    var unread: Int?
    var tickets: [String]?

    var heading: String { (title?.isEmpty == false ? title : text) ?? id }
    var isDropped: Bool { state == "dropped" }
    var stateText: String {
        switch state {
        case "asked": "先放着"
        case "dropped": "已拿掉"
        case "talking": (unread ?? 0) > 0 ? "PM 有建议了" : "聊着"
        default: "先记着，不着急"
        }
    }
}

struct OvIdeasReply: Decodable { var ideas: [OvIdea]; var droppedIdeas: [OvIdea]? }
struct OvTicket: Decodable { let id: String; var title: String? }
struct OvBoard: Decodable { var tickets: [OvTicket]? }
struct OvIdeaReply: Decodable { var idea: OvIdea? }
struct OvData: Sendable { var ideas: [OvIdea]; var dropped: [OvIdea]; var tickets: [OvTicket] }
extension OvIdea: @unchecked Sendable {}
extension OvTicket: @unchecked Sendable {}

/// P3.1 找号：T／C／I 加数字（全角、横线、前导 0 都认），照网页 jbNorm／jbKey。只做工单（T）和灵感（I）。
func ovFindKey(_ raw: String) -> (kind: Character, n: Int)? {
    guard !raw.isEmpty, raw.count <= 24, !raw.contains("\n") else { return nil }
    let s = raw.precomposedStringWithCompatibilityMapping.lowercased().filter { !$0.isWhitespace && !"-‐‑–—−".contains($0) }
    guard let k = s.first, "tci".contains(k), let n = Int(s.dropFirst()), n > 0, s.dropFirst().allSatisfy(\.isNumber) else { return nil }
    return (k, n)
}

func ovKey(_ id: String) -> (Character, Int)? {
    let s = id.lowercased().filter { $0 != "-" }
    guard let k = s.first, let n = Int(s.dropFirst()) else { return nil }
    return (k, n)
}

// MARK: 页

struct OverlaysPage: View {
    let ctx: NativePageContext
    @State private var reloadTick = 0

    var body: some View {
        PageStack(title: "灵感") {
            PageLoad({ [api = ctx.api] in try await OverlaysPage.load(api) }) { data, reload in
                OvBody(ctx: ctx, data: data, reload: reload)
            }
            .id(reloadTick)
        }
    }

    static func load(_ api: PageAPI) async throws -> OvData {
        async let i: OvIdeasReply = api.get("/api/collab/ideas")
        async let b: OvBoard? = try? await api.get("/api/collab/board", query: [URLQueryItem(name: "project", value: "all")])
        let ideas = try await i
        return OvData(ideas: ideas.ideas.filter { !$0.isDropped }, dropped: ideas.droppedIdeas ?? ideas.ideas.filter(\.isDropped),
                      tickets: (await b)?.tickets ?? [])
    }
}

private struct OvBody: View {
    let ctx: NativePageContext
    let data: OvData
    let reload: @MainActor () async -> Void
    @Environment(\.pageTier) private var tier
    @State private var picked: OvIdea?
    @State private var newProjectAsk = false
    @State private var newProjectName = ""
    @State private var draft = ""
    @State private var toast: String?
    @State private var busy = false

    var body: some View {
        List {
            if data.ideas.isEmpty {
                ContentUnavailableView("还没有灵感", systemImage: "lightbulb", description: Text("你随口说的事先记在这里，不进开发、不着急。在下面输入就能记一条。"))
                    .listRowBackground(Color.clear)
            }
            Section {
                ForEach(data.ideas) { idea in row(idea) }
            }
            if !data.dropped.isEmpty {
                Section("拿掉的") { ForEach(data.dropped) { idea in row(idea) } }
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button { ctx.openWeb("/") } label: { Label("和助手聊", systemImage: "sparkles") }
                    Button { newProjectName = ""; newProjectAsk = true } label: {
                        Label("新项目（开发团队）", systemImage: "square.grid.2x2")
                        Text("和 PM 的一条对话线，带看板")
                    }
                } label: { Image(systemName: "plus") }
                .accessibilityLabel("新建").accessibilityIdentifier("ov.new")
            }
        }
        // P2 新项目框
        .alert("新项目", isPresented: $newProjectAsk) {
            TextField("项目名称", text: $newProjectName)
            Button("取消", role: .cancel) {}
            Button("建立") { createProject() }.disabled(newProjectName.trimmingCharacters(in: .whitespaces).isEmpty)
        } message: { Text("在这里和 PM 说需求；看板显示这个项目的卡。") }
        // P1 灵感详情：窄档 sheet，宽档 inspector
        .sheet(item: tier.usesStack ? $picked : .constant(nil)) { idea in
            OvIdeaDetail(idea: idea, api: ctx.api, close: { picked = nil }, done: { msg in picked = nil; flash(msg); Task { await reload() } })
                .presentationDetents([.medium, .large])
        }
        .inspector(isPresented: Binding(get: { !tier.usesStack && picked != nil }, set: { if !$0 { picked = nil } })) {
            if let idea = picked {
                OvIdeaDetail(idea: idea, api: ctx.api, close: { picked = nil }, done: { msg in picked = nil; flash(msg); Task { await reload() } })
                    .inspectorColumnWidth(min: 320, ideal: 380, max: 460)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: KitChrome.gapInGroup) {
            VStack(spacing: KitChrome.gapInGroup) {
                if let toast { Text(toast).font(.subheadline).padding(.horizontal, 14).frame(minHeight: KitChrome.capsuleHeight).kitPanel(radius: KitChrome.capsuleHeight / 2) }
                OvNoticeBanner()
                OvInputBar(text: $draft, tickets: data.tickets, ideas: data.ideas, onOpenTicket: { openTicket($0) }, onSend: sendIdea)
            }
            .padding(.horizontal, 12).padding(.bottom, 4)
        }
    }

    private func row(_ idea: OvIdea) -> some View {
        Button { picked = idea } label: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(idea.heading).lineLimit(2).foregroundStyle(.primary)
                    Text(idea.stateText).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if let n = idea.unread, n > 0 { KitCountBadge(n) }
            }
        }
        .accessibilityIdentifier("ov.idea.\(idea.id)")
    }

    private func flash(_ s: String) {
        toast = s
        Task { try? await Task.sleep(for: .seconds(3)); if toast == s { toast = nil } }
    }

    private func openTicket(_ t: OvTicket) { ctx.openPage(.ticket, ["id": t.id], "/") }

    private func createProject() {
        let name = newProjectName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }
        Task {
            do {
                try await ctx.api.perform("POST", "/api/chat/conversations", json: ["type": "project", "title": name])
                flash("已建好项目「\(name)」")
                await reload()
            } catch let e as PageAPIError { flash(e.message.isEmpty ? e.code : e.message) } catch { flash(error.localizedDescription) }
        }
    }

    private func sendIdea() {
        let tx = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !tx.isEmpty, !busy else { return }
        if tx.count > 2000 { flash("太长了，灵感不超过 2000 字"); return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let _: OvIdeaReply = try await ctx.api.send("POST", "/api/collab/ideas", json: ["clientId": "n-" + UUID().uuidString.prefix(12).lowercased(), "text": tx])
                draft = ""; flash("已记下这条灵感"); await reload()
            } catch let e as PageAPIError { flash(e.message.isEmpty ? e.code : e.message) } catch { flash(error.localizedDescription) }
        }
    }
}

// MARK: P1 灵感详情

private struct OvIdeaDetail: View {
    let idea: OvIdea
    let api: PageAPI
    let close: () -> Void
    let done: (String) -> Void
    @State private var confirmDrop = false
    @State private var error: String?
    @State private var working = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(idea.stateText).font(.footnote).foregroundStyle(.secondary)
                    Text(idea.heading).font(.title3.weight(.semibold))
                    if let said = idea.said, !said.isEmpty {
                        VStack(alignment: .leading, spacing: 4) { ForEach(said, id: \.self) { Text($0) } }
                            .padding(12).frame(maxWidth: .infinity, alignment: .leading).kitPanel()
                    } else if let t = idea.text, t != idea.heading {
                        Text(t).padding(12).frame(maxWidth: .infinity, alignment: .leading).kitPanel()
                    }
                    if let error { Text(error).font(.footnote).foregroundStyle(.red) }
                }
                .padding()
            }
            .navigationTitle("灵感").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭", systemImage: "xmark", action: close).accessibilityIdentifier("ov.detail.close") }
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        if idea.isDropped {
                            Button { act("restore", "已恢复到灵感") } label: { Label("恢复到灵感", systemImage: "arrow.uturn.backward") }
                        } else {
                            Button { act("make_ticket", "已交给 PM。做成工单后会出现在「进行中」。") } label: { Label("做成工单", systemImage: "ticket") }
                            if idea.state != "asked" { Button { act("park", "先放着了") } label: { Label("先放着", systemImage: "tray") } }
                            Button(role: .destructive) { confirmDrop = true } label: { Label("不要了", systemImage: "trash") }
                        }
                    } label: { Image(systemName: "ellipsis") }
                    .disabled(working).accessibilityLabel("动作").accessibilityIdentifier("ov.detail.actions")
                }
            }
            .confirmationDialog("这条灵感不要了？", isPresented: $confirmDrop, titleVisibility: .visible) {
                Button("不要了", role: .destructive) { act("drop", "这条灵感不要了，已拿掉") }
                Button("取消", role: .cancel) {}
            } message: { Text("拿掉后可以在「拿掉的」里恢复。") }
        }
    }

    private func act(_ a: String, _ msg: String) {
        working = true
        Task {
            defer { working = false }
            do {
                let _: OvIdeaReply = try await api.send("POST", "/api/collab/ideas/\(idea.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? idea.id)/action",
                                                       json: ["clientId": "i-" + UUID().uuidString.prefix(12).lowercased(), "action": a])
                done(msg)
            } catch let e as PageAPIError { error = e.code == "bad_transition" ? "这条灵感现在不能这样改了" : (e.message.isEmpty ? e.code : e.message) } catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: P3 输入条（灰字提示）

private struct OvInputBar: View {
    @Binding var text: String
    let tickets: [OvTicket]
    let ideas: [OvIdea]
    let onOpenTicket: (OvTicket) -> Void
    let onSend: () -> Void
    @FocusState private var focus: Bool

    /// P3.1 找号：命中就给标题。
    private var hit: (id: String, title: String, ticket: OvTicket?)? {
        guard let k = ovFindKey(text) else { return nil }
        if k.kind == "t", let t = tickets.first(where: { ovKey($0.id).map { $0 == (k.kind, k.n) } ?? false }) { return (t.id, t.title ?? "", t) }
        if k.kind == "i", let i = ideas.first(where: { ovKey($0.id).map { $0 == (k.kind, k.n) } ?? false }) { return (i.id, i.heading, nil) }
        return nil
    }

    var body: some View {
        HStack(spacing: KitChrome.gapInGroup) {
            ZStack(alignment: .leading) {
                TextField("记一条灵感，或输入工单号", text: $text)
                    .focused($focus).submitLabel(.send)
                    .onSubmit { if let t = hit?.ticket { text = ""; onOpenTicket(t) } else { onSend() } }
                    .foregroundStyle(hit == nil ? .primary : .primary)
                if let hit {
                    // 灰字叠在已输入的字后面：不量位置，用同字体透明占位文字顶开
                    (Text(text).foregroundStyle(.clear) + Text("  \(hit.title)").foregroundStyle(.secondary)
                        + (hit.ticket != nil ? Text("  回车打开").foregroundStyle(.tertiary) : Text("")))
                        .lineLimit(1).allowsHitTesting(false)
                }
            }
            .padding(.horizontal, 16).frame(minHeight: KitChrome.capsuleHeight)
            .kitPanel(radius: KitChrome.capsuleHeight / 2)
            .accessibilityIdentifier("ov.input")
            Button(action: onSend) {
                Image(systemName: "arrow.up").font(.system(size: KitChrome.buttonSymbolSize, weight: .semibold))
                    .frame(width: KitChrome.capsuleHeight, height: KitChrome.capsuleHeight)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.tint(KitColor.accentFill).interactive(), in: Circle())
            .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
            .accessibilityLabel("记下").accessibilityIdentifier("ov.send")
        }
    }
}

// MARK: P4 通知条

private struct OvNoticeBanner: View {
    @State private var status: UNAuthorizationStatus?
    @AppStorage("nweb.cf.nb") private var dismissed = ""

    var body: some View {
        Group {
            if let status, show(status) {
                HStack(spacing: 10) {
                    Image(systemName: "bell").foregroundStyle(.secondary)
                    Text(status == .denied ? "系统设置里关掉了这个 App 的通知" : "启用通知，在有待处理事项时接收提醒").font(.subheadline).lineLimit(2)
                    Spacer(minLength: 0)
                    Button(status == .denied ? "去系统设置打开" : "打开通知") { act(status) }
                        .buttonStyle(.glassProminent).font(.subheadline)
                    Button { dismissed = "done"; self.status = nil } label: {
                        Image(systemName: "xmark").font(.system(size: KitChrome.buttonSymbolSize - 4, weight: .medium)).frame(width: 32, height: 32)
                    }
                    .buttonStyle(.plain).glassEffect(.regular.interactive(), in: Circle()).accessibilityLabel("关闭")
                }
                .padding(.leading, 14).padding(.trailing, 8).frame(minHeight: KitChrome.capsuleHeight)
                .kitPanel(radius: KitChrome.capsuleHeight / 2)
                .accessibilityIdentifier("ov.notice")
            }
        }
        .task { await refresh() }
    }

    private func show(_ s: UNAuthorizationStatus) -> Bool { (s == .notDetermined && dismissed != "done") || s == .denied }
    private func refresh() async { status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }
    private func act(_ s: UNAuthorizationStatus) {
        if s == .denied { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }
        else { Task { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]); await refresh() } }
    }
}

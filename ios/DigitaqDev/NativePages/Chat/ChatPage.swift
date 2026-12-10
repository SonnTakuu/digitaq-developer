// T-431 对话页（整页）：左 会话列表（Agent／成员与群两块，行可左滑静音／删除），右 线程。
// 结构树 D1–D3：NavigationSplitView 由 PageSplit 按档位给（窄档＝一列推入）。线程（D4–D7 的消息流、输入条、引用、附件、
// 语音、特效、搜索）T-364 的 DigitaqChatKit 已做，这里用共用的 ChatThread，不重做。
// 与对话检查器（dq.chat.native，右侧栏／底部面板）是两回事：这里是开关「对话页」打开后整页的版本。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

private struct ChatLists: Sendable {
    var agents: [ConversationInfo]
    var people: [ConversationInfo]
    var agentTitle: String
}

struct ChatPage: View {
    let ctx: NativePageContext
    @State private var selection: String?
    @State private var chat = NativeChat.shared
    @State private var state: ChatInspectorState
    @State private var newAdvisor = false

    init(ctx: NativePageContext) {
        self.ctx = ctx
        let c = NativeChat.shared
        _state = State(initialValue: ChatInspectorState(api: c.api, events: c.events))
        _selection = State(initialValue: ctx.params["conv"])
    }

    var body: some View {
        PageLoad({ [api = chat.api] in
            async let a = api.conversations(section: "agents")
            async let p = api.conversations(section: "people")
            async let n = api.assistantName()
            let (agents, people, name) = try await (a, p, n)
            return ChatLists(agents: agents, people: people, agentTitle: name ?? "助手")
        }) { lists, reload in
            ChatSplit(lists: lists, reload: reload, selection: $selection, state: state, chat: chat, ctx: ctx, newAdvisor: $newAdvisor)
        }
        .environment(\.chatEffects, chat.effects)
        .onAppear { if chat.enabled { chat.events.start() } }
    }
}

private struct ChatSplit: View {
    let lists: ChatLists
    let reload: @MainActor () async -> Void
    @Binding var selection: String?
    let state: ChatInspectorState
    let chat: NativeChat
    let ctx: NativePageContext
    @Binding var newAdvisor: Bool

    private var all: [ConversationInfo] { lists.agents + lists.people }

    var body: some View {
        PageSplit(title: "对话", actions: [PageAction(id: "chat.page.new", title: "新开顾问", systemImage: "plus") { newAdvisor = true }],
                  selection: $selection) {
            Section(lists.agentTitle) {
                ForEach(lists.agents.filter { !($0.can?.send == false && ($0.title ?? "").isEmpty && $0.type == "assistant") }) { row($0) }
                if lists.agents.isEmpty { Text("还没有会话。").foregroundStyle(.secondary) }
            }
            Section("成员与群") {
                ForEach(lists.people) { row($0) }
                if lists.people.isEmpty { Text("还没有其他成员。").foregroundStyle(.secondary) }
            }
        } detail: { id in
            ChatDetail(conv: id, info: all.first { $0.id == id }, state: state, chat: chat)
        } empty: {
            ContentUnavailableView("选一个会话", systemImage: "bubble.left.and.bubble.right")
        }
        .task {
            // 列表没有推送：停在这页时每 20 秒补读一次。
            while !Task.isCancelled { try? await Task.sleep(for: .seconds(20)); await reload() }
        }
        .sheet(isPresented: $newAdvisor) {
            NewAdvisorSheet(state: state, api: chat.api) { created in
                newAdvisor = false
                Task { await reload(); selection = created }
            }
        }
    }

    private func row(_ c: ConversationInfo) -> some View {
        NavigationLink(value: c.id) { ConversationRow(info: c) }
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                if c.type != "notify" {
                    Button(role: .destructive) {
                        Task { try? await chat.api.hideConversation(c.id); if selection == c.id { selection = nil }; await reload() }
                    } label: { Label(c.type == "dm" ? "清空" : "删除", systemImage: "trash") }
                }
                Button {
                    Task { _ = try? await chat.api.setMute(c.id, muted: !(c.muted ?? false)); await reload() }
                } label: { Label((c.muted ?? false) ? "取消静音" : "静音", systemImage: (c.muted ?? false) ? "bell" : "bell.slash") }
                .tint(.orange)
            }
    }
}

private struct ChatDetail: View {
    let conv: String
    let info: ConversationInfo?
    let state: ChatInspectorState
    let chat: NativeChat
    @State private var searching = false

    var body: some View {
        GeometryReader { proxy in
            ChatThread(conv: conv, info: info, state: state, api: chat.api, capabilities: NativeChat.capabilities,
                       width: proxy.size.width, searching: $searching, onBoardOpen: { chat.boardOpen($0) })
        }
        .navigationTitle(info?.pageName ?? "对话")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("搜索", systemImage: "magnifyingglass") { searching = true }.accessibilityIdentifier("chat.search")
            }
        }
    }
}

private struct ConversationRow: View {
    let info: ConversationInfo

    var body: some View {
        HStack(spacing: 12) {
            avatar
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(info.pageName).font(.headline).lineLimit(1)
                    Spacer(minLength: 0)
                    if info.muted == true { Image(systemName: "bell.slash").font(.caption).foregroundStyle(.secondary) }
                    if let t = time { Text(t).font(.caption).foregroundStyle(.secondary) }
                }
                Text(preview).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
            }
            if (info.attentionUnreadCount ?? 0) > 0 {
                Circle().fill(Color.accentColor).frame(width: 10, height: 10).accessibilityLabel("未读")
            }
        }
        .padding(.vertical, 4)
    }

    private var avatar: some View {
        let name = info.pageName
        return ZStack {
            Circle().fill(info.type == "notify" ? Color.orange : Color(hue: Double(abs(info.id.hashValue) % 360) / 360, saturation: 0.55, brightness: 0.7))
            if info.type == "notify" { Image(systemName: "bell.fill").foregroundStyle(.white) }
            else if info.type == "group" { Image(systemName: "person.2.fill").foregroundStyle(.white) }
            else { Text(String(name.prefix(1))).font(.headline).foregroundStyle(.white) }
        }
        .frame(width: 40, height: 40)
    }

    private var time: String? {
        guard let s = info.lastMessage?.createdAt ?? info.activityAt else { return nil }
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: s) ?? ISO8601DateFormatter().date(from: s) else { return nil }
        if Calendar.current.isDateInToday(d) { return d.formatted(date: .omitted, time: .shortened) }
        return d.formatted(.dateTime.month().day())
    }

    private var preview: String {
        guard let l = info.lastMessage else { return "还没有消息" }
        if l.recalled == true { return "撤回了一条消息" }
        let body: String
        switch l.kind {
        case "image": body = "照片"
        case "file": body = "文件"
        case "voice": body = l.snippet ?? "语音"
        case "card": body = l.snippet ?? "通知"
        default: body = l.snippet ?? ""
        }
        if info.type == "group", l.senderType == "user", let n = l.senderName { return n + "：" + body }
        return body
    }
}

private struct NewAdvisorSheet: View {
    let state: ChatInspectorState
    let api: ChatAPI
    let done: (String) -> Void
    @State private var draft = ComposerDraft()
    @State private var clientId = UUID().uuidString.lowercased()
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack {
                Spacer()
                if let error { Text(error).font(.footnote).foregroundStyle(Color.red) }
                Composer(draft: $draft, conv: "page-new-advisor", api: api, placeholder: "说第一句，新开一位顾问",
                         capabilities: .longEditor, draftKey: "page-new-advisor") { d in
                    let text = d.text.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !text.isEmpty, !busy else { return }
                    busy = true
                    Task {
                        defer { busy = false }
                        do { done(try await state.store.startAdvisor(text: text, clientId: clientId).id) }
                        catch { self.draft.text = text; self.error = (error as? ChatAPIError).flatMap { $0.message.isEmpty ? nil : $0.message } ?? "没建成，再试一次" }
                    }
                }
            }
            .navigationTitle("新顾问").navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
    }
}

extension ConversationInfo {
    /// 列表里的名字（同网页 imname）：通知、助手标题、群名、单聊对方。
    var pageName: String {
        switch type {
        case "dm": return peer?.displayName ?? peer?.username ?? "已删除的用户"
        case "group": return (title ?? "").isEmpty ? "群聊" : title!
        default: if let t = title, !t.isEmpty { return t }; return type == "notify" ? "通知" : (bot != nil && collab?.home == true ? "PM" : "顾问")
        }
    }
}

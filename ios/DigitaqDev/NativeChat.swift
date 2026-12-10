// T-364 D1: 原生聊天的 App 级实例与入口路由（PROGRESS-T364.md 2.6、D1）。
// 对话由 DigitaqChatKit（本地包快照）原生画；看板与其他页面仍是网页。UserDefaults `dq.chat.native` 为 true 时才用原生聊天，没设置默认走网页聊天。
import DigitaqNativeKit
import DigitaqChatKit
import Observation
import SwiftUI

@MainActor @Observable
final class NativeChat {
    static let shared = NativeChat()
    static let defaultsKey = "dq.chat.native"
    static let capabilities: ChatCapability = [.attach, .voice, .slash, .quote, .effects, .longEditor, .search, .videoChunks]

    /// 原生模式（默认 false，T-454 验通前不开）；false ＝ 网页聊天。
    private(set) var enabled: Bool
    private(set) var isOpen = false
    private(set) var conv: String?
    private(set) var unread = 0
    private(set) var columnWidth: CGFloat = 0
    /// 手表接力、chat.open 带来的草稿／附件／定位：交给输入条与对话列表（外框拿到后清空）。
    var pendingSeq: Int?
    var pendingDraft: String?
    var pendingFile: String?

    let api: ChatAPI
    let events: ChatEvents
    let effects = ChatEffectCenter()
    weak var host: WebViewController?

    private init() {
        let d = UserDefaults.standard
        enabled = d.object(forKey: Self.defaultsKey) == nil ? false : d.bool(forKey: Self.defaultsKey)
        let origin = ShellConfig.serverOrigin
        api = ChatAPI(base: origin, cookie: { await SessionCookie.nwebSID(for: origin) })
        events = ChatEvents(api: api)
        api.onUnauthorized = { Task { @MainActor in NativeChat.shared.unauthorized() } }
        // 事件流不在启动时开：未登录会 401。等第一次 refreshUnread 读到会话列表成功（＝已登录）再开。
    }

    /// 401 闸：true ＝ 当前没有有效会话，事件流已停、不再因 401 重载网页；
    /// 只有 refreshUnread（每个网页文档加载完都会跑）读到会话列表成功才放开。
    private var signedOut = false
    private var pendingOpenArgs: (String?, Int?, String?, String?)?

    // MARK: 桥（2.6）

    /// chat.open：`{conv?, seq?, draft?, file?}`
    func open(conv: String?, seq: Int? = nil, draft: String? = nil, file: String? = nil) {
        guard enabled else { return }
        // 网页里登录不换文档，refreshUnread 不会再跑：闸还关着时，用户点开对话就现场探一次会话列表，
        // 成功才放开并打开；失败（仍 401）就什么都不做（网页自己在登录页）。
        if signedOut { pendingOpenArgs = (conv, seq, draft, file); refreshUnread(); return }
        self.conv = conv
        pendingSeq = seq; pendingDraft = draft; pendingFile = file
        isOpen = true
        stateChanged()
    }

    func close() {
        guard isOpen else { return }
        isOpen = false
        stateChanged()
    }

    /// chat.mode.set：`{native: Bool}`。关掉时关外框、停事件流；切换后重发 native.info 并重载网页。
    func setEnabled(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: Self.defaultsKey)
        enabled = on
        if on { if !signedOut { events.start() } } else { events.stop(); isOpen = false; columnWidth = 0 }
        stateChanged()
        host?.chatModeChanged()
    }

    /// 401：停事件流、关外框；已经处理过（闸已落）就不再动作。
    /// 只有用户正开着对话时才重载网页一次让它走登录；其余情况网页自己会进登录页，不重载。
    func unauthorized() {
        pendingOpenArgs = nil
        guard !signedOut else { return }
        signedOut = true
        events.stop()
        let wasOpen = isOpen
        isOpen = false
        columnWidth = 0
        stateChanged()
        if wasOpen { host?.loadServer(reason: "chat_unauthorized") }
    }

    func setColumnWidth(_ w: CGFloat) {
        let v = isOpen ? max(0, w.rounded()) : 0
        guard v != columnWidth else { return }
        columnWidth = v
        stateChanged()
    }

    func setOpen(_ v: Bool) { v ? open(conv: conv) : close() }
    func setConv(_ c: String?) { conv = c; stateChanged() }

    /// 消息里的工单胶囊 → 网页看板。
    func boardOpen(_ card: String) { host?.emit("board.open", ["card": card]) }

    func stateChanged() {
        host?.chrome.coveredByPanel = enabled && isOpen && columnWidth == 0   // 没有尾侧栏＝底部面板，盖住竖轴圆钮
        host?.emit("chat.state", ["open": isOpen, "conv": conv as Any? ?? NSNull(), "unread": unread, "columnWidth": columnWidth])
    }

    func refreshUnread() {
        guard enabled else { return }
        Task { [api] in
            guard let list = try? await api.conversations() else { return }
            await MainActor.run { NativeChat.shared.signedInConfirmed() }
            let n = list.reduce(0) { $0 + ($1.attentionUnreadCount ?? 0) }
            await MainActor.run { if NativeChat.shared.unread != n { NativeChat.shared.unread = n; NativeChat.shared.stateChanged() } }
        }
    }

    /// 会话列表读成功＝已登录：放开闸、（重新）开事件流。
    func signedInConfirmed() {
        guard enabled else { return }
        signedOut = false
        events.start()
        if let a = pendingOpenArgs { pendingOpenArgs = nil; open(conv: a.0, seq: a.1, draft: a.2, file: a.3) }
    }

    // MARK: 入口路由（点推送）

    /// 站内路径 `/chat/<cid>`（`/chat/list` ＝ 不指定对话）→ 原生打开；不是对话地址返回 false。
    @discardableResult
    func openPath(_ path: String) -> Bool {
        guard enabled, let target = PushOpen.chatTarget(path: path) else { return false }
        open(conv: target)
        return true
    }
}

extension PushOpen {
    /// 通知里的对话地址：`/chat/<cid>` → cid；`/chat/list` → nil（但算对话地址，用 `.some(nil)`）。
    static func chatTarget(path: String) -> String?? {
        guard let p = PushRules.safePath(path), let u = URLComponents(string: p) else { return nil }
        let parts = u.path.split(separator: "/").map(String.init)
        guard parts.count >= 2, parts[0] == "chat" else { return nil }
        return parts[1] == "list" ? .some(nil) : .some(parts[1])
    }
}

/// App 根视图：网页铺满，对话外框（尾侧栏／底部面板）与全屏特效层挂在这一层。
struct NativeChatRoot: View {
    let receiver: WatchChatReceiver
    @State private var chat = NativeChat.shared
    @State private var contentWidth: CGFloat = 0
    @State private var fullWidth: CGFloat = 0
    @State private var settle: Task<Void, Never>?

    var body: some View {
        WebScreen(receiver: receiver)
            .ignoresSafeArea()
            .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { contentWidth = $0; syncColumn() }
            .chatInspector(isPresented: Binding(get: { chat.enabled && chat.isOpen }, set: { chat.setOpen($0) }),
                           conv: Binding(get: { chat.conv }, set: { chat.setConv($0) }),
                           api: chat.api, events: chat.events, capabilities: NativeChat.capabilities,
                           onBoardOpen: { chat.boardOpen($0) })
            .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { fullWidth = $0; syncColumn() }
            .onChange(of: chat.isOpen) { _, _ in syncColumn(); chat.refreshUnread() }
            .environment(\.chatEffects, chat.effects)
            .chatScreenEffects(chat.effects)          // 全屏特效层：盖满窗口、不拦点按
    }

    /// 两个宽度是两次量的：转屏时先后到达会瞬间算出假的栏宽，等 120 ms 稳定后再报。
    private func syncColumn() {
        settle?.cancel()
        settle = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
            chat.setColumnWidth(fullWidth - contentWidth)
        }
    }
}

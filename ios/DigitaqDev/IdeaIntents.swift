// T-275: two shortcuts actions, "说给 PM（录音）" and "说给 PM（文字）" (they replaced "记一条灵感"). Being App Shortcuts they show up
// in the Shortcuts app and Siri by themselves, and can be put on the Action button and (through the system Shortcut control)
// in Control Center. Both go to the PM; the icon is the PM (token.brand.pm), not a lightbulb.
import AppIntents

struct RecordIdeaIntent: AppIntent {
    static let title: LocalizedStringResource = "说给 PM（录音）"
    static let description = IntentDescription("打开 Digitaq Dev，马上开始录音，录完发给 PM。")
    static let openAppWhenRun = true
    @MainActor func perform() async throws -> some IntentResult {
        T114PhoneVoice.route(record: true)
        return .result()
    }
}

struct TextIdeaIntent: AppIntent {
    static let title: LocalizedStringResource = "说给 PM（文字）"
    static let description = IntentDescription("写一句，直接发给 PM。")
    @Parameter(title: "内容", inputOptions: String.IntentInputOptions(multiline: true), requestValueDialog: IntentDialog("想对 PM 说什么？"))
    var text: String

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return .result(dialog: IntentDialog("没有内容，没发送。")) }
        guard case let .success(board) = await BoardAPI.get("/api/collab/watch"),
              let conv = board["conv"] as? String, !conv.isEmpty,
              let seg = conv.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else {
            return .result(dialog: IntentDialog("没发出去：请先打开 Digitaq Dev 登录。"))
        }
        let sent = await BoardAPI.post("/api/chat/conversations/\(seg)/messages", ["clientId": "shortcut-" + UUID().uuidString, "kind": "text", "text": String(words.prefix(2000))])
        if case .success = sent { return .result(dialog: IntentDialog("已发给 PM。")) }
        return .result(dialog: IntentDialog("没发出去，请稍后再试。"))
    }
}

struct DeveloperIdeaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RecordIdeaIntent(), phrases: [
            "用 \(.applicationName) 说给 PM",
            "\(.applicationName) 说给 PM",
            "Tell the PM in \(.applicationName)",
        ], shortTitle: "说给 PM（录音）", systemImageName: "mic.fill")
        AppShortcut(intent: TextIdeaIntent(), phrases: [
            "用 \(.applicationName) 写给 PM",
            "Write to the PM in \(.applicationName)",
        ], shortTitle: "说给 PM（文字）", systemImageName: "square.and.pencil")
    }
    static let shortcutTileColor: ShortcutTileColor = .yellow
}

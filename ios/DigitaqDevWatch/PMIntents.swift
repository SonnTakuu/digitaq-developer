// T-394 ⑥: 「嘿 Siri，说给 PM」。App Shortcut 登记后「快捷指令」App 和 Siri 自动看到；一句话直接开始录音。
// 和表盘组件 dd.watch.record 走同一条路：BoardModel.recordRequest。
import AppIntents

struct StartPMRecordingIntent: AppIntent {
    static let title: LocalizedStringResource = "说给 PM"
    static let description = IntentDescription("打开 Digitaq Dev，马上开始录音，录完发给 PM。")
    static let openAppWhenRun = true
    @MainActor func perform() async throws -> some IntentResult {
        ReplySpeaker.shared.stop()
        if BoardModel.shared.signedIn, Voice.shared.recording == nil { BoardModel.shared.recordRequest = UUID() }
        return .result()
    }
}

struct DeveloperWatchShortcuts: AppShortcutsProvider {
    // 每句都含 App 名；Info.plist 的 INAlternativeAppNames 给 App 加别名「PM」，「说给 \(.applicationName)」就是「说给 PM」。
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: StartPMRecordingIntent(), phrases: [
            "说给 \(.applicationName)",
            "用 \(.applicationName) 说给 PM",
            "\(.applicationName) 录音",
            "Tell \(.applicationName)",
            "\(.applicationName) で PM に話す",
        ], shortTitle: "说给 PM", systemImageName: "mic.fill")
    }
}

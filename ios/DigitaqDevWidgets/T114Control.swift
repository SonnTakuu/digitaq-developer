import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// Also compiled into the containing app via DigitaqDev/T114Control.swift.
// Only the app installs the recorder; the extension must never acquire a microphone.
enum T114VoiceAction { case toggle, send, cancel }
enum T114VoiceHost {
    @MainActor static var perform: ((T114VoiceAction, String?) async throws -> Bool)?
    @MainActor static var openRecorder: (() -> Void)?
    static let kind = "t114.say"
    static var group: UserDefaults? {
        guard let bid = Bundle.main.bundleIdentifier else { return nil }
        let base = bid.hasSuffix(".widgets") ? String(bid.dropLast(".widgets".count)) : bid
        let group = "group." + base
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil else { return nil }
        return UserDefaults(suiteName: group)
    }
    static var recordingID: String? {
        guard let state = group?.dictionary(forKey: "t114.voice.control"), let until = state["until"] as? Date, until > .now else { return nil }
        return state["id"] as? String
    }
    static func display(until: Date?, id: String? = nil) {
        if let until, let id { group?.set(["id":id, "until":until], forKey: "t114.voice.control") }
        else { group?.removeObject(forKey: "t114.voice.control") }
        ControlCenter.shared.reloadControls(ofKind: kind)
    }
}

struct T114RecordAttributes: ActivityAttributes {
    enum Phase: String, Codable { case recording, sending, sent, cancelled, failed }
    struct ContentState: Codable, Hashable { var phase: Phase }
    let started: Date
    let recordingID: String
}

struct T114RecordIntent: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Speak to PM"
    @Parameter(title: "Recording") var recordingID: String?
    init() {}
    init(recordingID: String?) { self.recordingID = recordingID }
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    @MainActor func perform() async throws -> some IntentResult {
        guard let run = T114VoiceHost.perform else { throw CocoaError(.featureUnsupported) }
        if try await !run(recordingID == nil ? .toggle : .send, recordingID) {
            try await continueInForeground(alwaysConfirm: false)
            T114VoiceHost.openRecorder?()
        }
        return .result()
    }
}

struct T114FinishIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Finish recording"
    @Parameter(title: "Recording") var recordingID: String
    @Parameter(title: "Send") var send: Bool
    init() {}
    init(_ id: String, send: Bool) { recordingID = id; self.send = send }
    @MainActor func perform() async throws -> some IntentResult {
        guard let run = T114VoiceHost.perform else { throw CocoaError(.featureUnsupported) }
        _ = try await run(send ? .send : .cancel, recordingID)
        return .result()
    }
}

struct T114VoiceValue: ControlValueProvider {
    var previewValue: String? { nil }
    func currentValue() async throws -> String? { T114VoiceHost.recordingID }
}
struct T114SayControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: T114VoiceHost.kind, provider: T114VoiceValue()) { id in
            let active = id != nil
            ControlWidgetButton(action: T114RecordIntent(recordingID: id)) {
                let title = active ? BoardWords.t("停止并发送", "停止して送信", "Stop and send") : BoardWords.t("说给 PM", "PM に話す", "Speak to PM")
                if active { Label(title, systemImage: "stop.fill") } else { Label { Text(title) } icon: { Image("pm") } }  // token.brand.pm
            }.tint(active ? .red : .accentColor)
        }.displayName(LocalizedStringResource(stringLiteral: BoardWords.t("说给 PM", "PM に話す", "Speak to PM")))
    }
}

struct T114RecordActivity: Widget {
    typealias A = T114RecordAttributes
    private func bar(_ ctx: ActivityViewContext<A>) -> some View {
        HStack {
            if ctx.state.phase == .recording {
                Button(intent: T114FinishIntent(ctx.attributes.recordingID, send: false)) { Image(systemName: "xmark") }
                    .accessibilityLabel(BoardWords.t("取消录音", "録音を取り消す", "Cancel recording"))
                Image(systemName: "mic.fill").foregroundStyle(.red)
                Text(ctx.attributes.started, style: .timer).monospacedDigit()
                Spacer()
                Button(intent: T114FinishIntent(ctx.attributes.recordingID, send: true)) { Text(BoardWords.t("停止并发送", "停止して送信", "Stop and send")) }
            } else { Text(status(ctx.state.phase)) }
        }.buttonStyle(.bordered).buttonBorderShape(.capsule)
    }
    private func status(_ phase: A.Phase) -> String {
        switch phase {
        case .recording: BoardWords.t("正在录音", "録音中", "Recording")
        case .sending: BoardWords.t("正在发送", "送信中", "Sending")
        case .sent: BoardWords.t("已发给 PM", "PM に送信済み", "Sent to PM")
        case .cancelled: BoardWords.t("已取消，没有发送", "取り消しました。未送信です", "Cancelled, not sent")
        case .failed: BoardWords.t("未确认送达", "送信を確認できません", "Delivery not confirmed")
        }
    }
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: A.self) { ctx in
            bar(ctx).padding().widgetURL(URL(string: "digitaqdev://t114/record"))
        } dynamicIsland: { ctx in
            DynamicIsland { DynamicIslandExpandedRegion(.bottom) { bar(ctx) } }
            compactLeading: { Image(systemName: ctx.state.phase == .recording ? "mic.fill" : "mic.slash") }
            compactTrailing: { if ctx.state.phase == .recording { Text(ctx.attributes.started, style: .timer).monospacedDigit().frame(width: 42) } }
            minimal: { Image(systemName: ctx.state.phase == .recording ? "mic.fill" : "mic.slash") }
            .widgetURL(URL(string: "digitaqdev://t114/record"))
        }
    }
}

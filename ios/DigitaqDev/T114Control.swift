import ActivityKit
import AppIntents
import AVFAudio
import SwiftUI
import WidgetKit

// Also compiled into the containing app via DigitaqDev/T114Control.swift.
// Only the app installs the recorder; the extension must never acquire a microphone.
enum T114VoiceAction { case toggle, send, cancel }
enum T114VoiceHost {
    // T-491: `idea` = the take is saved as an idea (灵感池) instead of sent to the PM; the lock-screen "记想法" control.
    @MainActor static var perform: ((T114VoiceAction, String?, Bool) async throws -> Bool)?
    @MainActor static var openRecorder: (() -> Void)?
    @MainActor static var openIdeaRecorder: (() async -> Void)?
    static let kind = "t114.say", ideaKind = "t491.idea"
    static var group: UserDefaults? {
        guard let bid = Bundle.main.bundleIdentifier else { return nil }
        let base = bid.hasSuffix(".widgets") ? String(bid.dropLast(".widgets".count)) : bid
        let group = "group." + base
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil else { return nil }
        return UserDefaults(suiteName: group)
    }
    /// The running take of this control: the "说给 PM" control only shows its own takes, the "记想法" control its own.
    static func recordingID(idea: Bool) -> String? {
        guard let state = group?.dictionary(forKey: "t114.voice.control"), let until = state["until"] as? Date, until > .now,
              (state["idea"] as? Bool ?? false) == idea else { return nil }
        return state["id"] as? String
    }
    static func display(until: Date?, id: String? = nil, idea: Bool = false) {
        if let until, let id { group?.set(["id":id, "until":until, "idea":idea], forKey: "t114.voice.control") }
        else { group?.removeObject(forKey: "t114.voice.control") }
        ControlCenter.shared.reloadControls(ofKind: kind)
        ControlCenter.shared.reloadControls(ofKind: ideaKind)
    }
}

struct T114RecordAttributes: ActivityAttributes {
    enum Phase: String, Codable { case recording, sending, sent, cancelled, failed }
    struct ContentState: Codable, Hashable { var phase: Phase }
    let started: Date
    let recordingID: String
    let idea: Bool?   // T-491: nil/false = to the PM, true = saved as an idea
}

enum IdeaControlError: LocalizedError {
    case microphoneDenied, unavailable

    var errorDescription: String? {
        switch self {
        case .microphoneDenied:
            BoardWords.t("请在系统设置中允许麦克风访问。", "「設定」でマイクへのアクセスを許可してください。", "Allow microphone access in Settings.")
        case .unavailable:
            BoardWords.t("录音不可用。请确认已开启实时活动，然后重试。", "録音できません。ライブアクティビティを有効にして、もう一度お試しください。", "Recording is unavailable. Make sure Live Activities are enabled and try again.")
        }
    }
}

struct T114RecordIntent: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Speak to PM"
    @Parameter(title: "Recording") var recordingID: String?
    @Parameter(title: "Idea") var idea: Bool
    init() { idea = false }
    init(recordingID: String?, idea: Bool = false) { self.recordingID = recordingID; self.idea = idea }
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    @MainActor func perform() async throws -> some IntentResult {
        guard let run = T114VoiceHost.perform else { throw CocoaError(.featureUnsupported) }
        if try await !run(recordingID == nil ? .toggle : .send, recordingID, idea) {
            if idea {
                // Only the first microphone permission can require the app. An
                // ActivityKit or audio-session failure must not open a recorder UI.
                guard recordingID == nil else { throw IdeaControlError.unavailable }
                switch AVAudioApplication.shared.recordPermission {
                case .undetermined: break
                case .denied: throw IdeaControlError.microphoneDenied
                default: throw IdeaControlError.unavailable
                }
                try await continueInForeground(alwaysConfirm: false)
                await T114VoiceHost.openIdeaRecorder?()
            } else {
                try await continueInForeground(alwaysConfirm: false)
                T114VoiceHost.openRecorder?()
            }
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
        _ = try await run(send ? .send : .cancel, recordingID, false)
        return .result()
    }
}

struct T114VoiceValue: ControlValueProvider {
    var idea = false
    var previewValue: String? { nil }
    func currentValue() async throws -> String? { T114VoiceHost.recordingID(idea: idea) }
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

/// T-491: lock-screen / Control Center / Action button control, one press records, stop saves it as one idea.
/// Same recorder and live activity as 「说给 PM」; only where the take goes differs.
struct T491IdeaControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: T114VoiceHost.ideaKind, provider: T114VoiceValue(idea: true)) { id in
            let active = id != nil
            ControlWidgetButton(action: T114RecordIntent(recordingID: id, idea: true)) {
                let title = active ? BoardWords.t("停止并存成想法", "停止してアイデアに保存", "Stop and save idea") : BoardWords.t("想法语音备忘", "アイデア音声メモ", "Voice idea")
                Label(title, systemImage: active ? "stop.fill" : "lightbulb.fill")   // token.icon.idea
            }.tint(active ? .red : .accentColor)
        }.displayName(LocalizedStringResource(stringLiteral: BoardWords.t("想法语音备忘", "アイデア音声メモ", "Voice idea")))
    }
}

struct T114RecordActivity: Widget {
    typealias A = T114RecordAttributes

    private static var ideaRecording: String {
        BoardWords.t("正在录想法", "アイデアを録音中", "Recording an idea")
    }

    private func ideaBar(_ ctx: ActivityViewContext<A>) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Label(Self.ideaRecording, systemImage: "mic.fill").font(.subheadline.weight(.semibold))
                Text(ctx.attributes.started, style: .timer).font(.caption.monospacedDigit())
            }
            Spacer(minLength: 8)
            Button(intent: T114FinishIntent(ctx.attributes.recordingID, send: true)) {
                Image(systemName: "stop.fill").frame(minWidth: 28, minHeight: 28)
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.circle)
            .accessibilityLabel(BoardWords.t("停止并存成想法", "停止してアイデアに保存", "Stop and save idea"))
        }.padding(.horizontal, 8)
    }

    private func bar(_ ctx: ActivityViewContext<A>) -> some View {
        return Group {
            if ctx.state.phase == .recording, ctx.attributes.idea == true { ideaBar(ctx) }
            else { pmOrStatusBar(ctx) }
        }
    }

    private func pmOrStatusBar(_ ctx: ActivityViewContext<A>) -> some View {
        HStack {
            if ctx.state.phase == .recording {
                Button(intent: T114FinishIntent(ctx.attributes.recordingID, send: false)) { Image(systemName: "xmark") }
                    .accessibilityLabel(BoardWords.t("取消录音", "録音を取り消す", "Cancel recording"))
                Image(systemName: "mic.fill").foregroundStyle(.red)
                Text(ctx.attributes.started, style: .timer).monospacedDigit()
                Spacer()
                Button(intent: T114FinishIntent(ctx.attributes.recordingID, send: true)) {
                    Text(BoardWords.t("停止并发送", "停止して送信", "Stop and send"))
                }
            } else { Text(status(ctx.state.phase, idea: ctx.attributes.idea == true)) }
        }.buttonStyle(.bordered).buttonBorderShape(.capsule)
    }
    private func status(_ phase: A.Phase, idea: Bool) -> String {
        switch phase {
        case .sending where idea: BoardWords.t("正在存成想法", "アイデアに保存中", "Saving idea")
        case .sent where idea: BoardWords.t("已存成想法", "アイデアに保存済み", "Saved as an idea")
        case .recording: BoardWords.t("正在录音", "録音中", "Recording")
        case .sending: BoardWords.t("正在发送", "送信中", "Sending")
        case .sent: BoardWords.t("已发给 PM", "PM に送信済み", "Sent to PM")
        case .cancelled: BoardWords.t("已取消，没有发送", "取り消しました。未送信です", "Cancelled, not sent")
        case .failed where idea: BoardWords.t("没能存进想法池，请打开 App 查看", "保存できませんでした。アプリで確認してください", "Couldn’t save the idea. Check the app.")
        case .failed: BoardWords.t("未确认送达", "送信を確認できません", "Delivery not confirmed")
        }
    }
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: A.self) { ctx in
            bar(ctx).padding().widgetURL(ctx.attributes.idea == true ? nil : URL(string: "digitaqdev://t114/record"))
        } dynamicIsland: { ctx in
            DynamicIsland { DynamicIslandExpandedRegion(.bottom) { bar(ctx) } }
            compactLeading: { recordingMark(ctx) }
            compactTrailing: {
                if ctx.state.phase == .recording {
                    if ctx.attributes.idea == true, #available(iOS 27.0, *) {
                        IdeaIslandTimer(start: ctx.attributes.started)
                    } else {
                        Text(ctx.attributes.started, style: .timer).monospacedDigit().frame(width: 42)
                    }
                }
            }
            minimal: { recordingMark(ctx) }
            .widgetURL(ctx.attributes.idea == true ? nil : URL(string: "digitaqdev://t114/record"))
        }
    }

    private func recordingMark(_ ctx: ActivityViewContext<A>) -> some View {
        let activeIdea = ctx.state.phase == .recording && ctx.attributes.idea == true
        return Image(systemName: ctx.state.phase == .recording ? "mic.fill" : "mic.slash")
            .foregroundStyle(activeIdea ? Color.red : Color.primary)
            .accessibilityLabel(activeIdea ? Self.ideaRecording : status(ctx.state.phase, idea: ctx.attributes.idea == true))
    }
}

/// T-490: respect the system's two slots; don't infer island shape from screen size.
@available(iOS 27.0, *)
private struct IdeaIslandTimer: View {
    @Environment(\.isDynamicIslandLimitedInWidth) private var limited
    let start: Date

    var body: some View {
        Text(start, style: .timer)
            .font(limited ? .caption2.monospacedDigit() : .caption.monospacedDigit())
            .multilineTextAlignment(.center)
            .frame(width: limited ? 28 : 42)
    }
}

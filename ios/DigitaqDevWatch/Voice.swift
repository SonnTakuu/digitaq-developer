// T-137: one recorder for the whole watch app (「说给 PM」 and a card's 「打回」), shown as a bar at the bottom of
// every screen so the card stays readable and scrollable while he talks. The original audio is sent with the
// existing chat voice upload (the server transcribes it); a 打回 carries the card ref the web sends. Every
// recording is a file in Application Support until the server has it, so a recording made offline is sent later.
// Apple: an app stays frontmost (inactive, still running) for a while after the wrist drops; there is no
// background mode for recording, so going to the background stops the recording and keeps what was said.
import AVFAudio
import Foundation
import SwiftUI

@MainActor
@Observable
final class Voice {
    static let shared = Voice()
    /// Same limit as every other voice message (server/chat/voice.mjs MAX_VOICE_SEC).
    nonisolated static let maxSeconds: TimeInterval = 300

    struct Target: Codable, Equatable {
        var conv: String
        var card: String?
        var label: String?
        var ticket: String?
        var message: String?
        var idea: Bool?   // T-275: save as an idea instead of a PM message
    }

    struct Pending: Codable, Identifiable {
        var id: String          // clientId, the same on every retry
        var file: String
        var durationMs: Int
        var target: Target
        var invisible: Bool? // legacy outbox entries
        var effect: WatchChatEffect?
        var deliveryEffect: WatchChatEffect? { effect ?? (invisible == true ? .invisible : nil) }
    }

    struct Recording {
        var target: Target
        var started: Date
        var recorder: AVAudioRecorder?
    }

    private(set) var recording: Recording?
    private(set) var pending: [Pending] = []
    /// Cards whose 打回 the server has: shown as 「PM 处理中」 until the board drops them from the list.
    private(set) var held: Set<String> = []
    var note: String?
    private var starting = false
    private var sending = false
    private(set) var inFlight: String?

    private let dir = URL.applicationSupportDirectory.appending(path: "voice-outbox", directoryHint: .isDirectory)
    private var index: URL { dir.appending(path: "pending.json") }

    private init() {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        pending = (try? JSONDecoder().decode([Pending].self, from: Data(contentsOf: index))) ?? []
    }

    func isPending(card: String) -> Bool { pending.contains { $0.target.card == card } }

    func start(_ target: Target) async {
        guard recording == nil, !starting else { return }
        ReplySpeaker.shared.stop()   // T-394 ①: 先停朗读，再开录音
        starting = true
        defer { starting = false }
        guard await AVAudioApplication.requestRecordPermission() else { note = Words.micDenied; return }
        guard !Task.isCancelled else { return }
        note = nil
        let url = newRecordingURL()
        let started = Date.now
        recording = Recording(target: target, started: started)   // 底部录音条立刻出现，麦克风在后台线程接上
        let recorder = await Self.record(to: url)
        guard recording?.started == started else {   // 接麦克风时已取消
            recorder?.stop()
            try? FileManager.default.removeItem(at: url)
            return
        }
        guard let recorder else {
            recording = nil
            try? FileManager.default.removeItem(at: url)
            note = Words.recordFailed
            return
        }
        recording?.recorder = recorder
    }

    /// 打开麦克风可能要等一会儿，放在主线程之外。
    func newRecordingURL() -> URL { dir.appending(path: "\(UUID().uuidString).m4a") }

    @concurrent static func record(to url: URL, limit: TimeInterval = maxSeconds) async -> AVAudioRecorder? {
        #if T491_DEMO
        // Prototype only: the simulator has no usable microphone; finish() swaps in a synthetic recording.
        if UserDefaults.standard.string(forKey: "T491FakeAudio") != nil {
            return try? AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24_000, AVNumberOfChannelsKey: 1])
        }
        #endif
        let audio = AVAudioSession.sharedInstance()
        do {
            try audio.setCategory(.record)
            try audio.setActive(true)
            let recording = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24_000,
                AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32_000,
            ])
            guard recording.record(forDuration: limit) else { throw CocoaError(.fileWriteUnknown) }
            return recording
        } catch {
            try? audio.setActive(false)
            return nil
        }
    }

    private func stop() -> (URL, Target)? {
        guard let r = recording else { return nil }
        recording = nil
        guard let recorder = r.recorder else { return nil }   // 还没接上麦克风：start() 会自己收掉文件
        recorder.stop()
        try? AVAudioSession.sharedInstance().setActive(false)
        return (recorder.url, r.target)
    }

    func cancel() {
        if let (url, _) = stop() { try? FileManager.default.removeItem(at: url) }
    }

    /// 停止即发送：先存进待发送，再发。
    func finish() {
        guard let (url, target) = stop() else { return }
        #if T491_DEMO
        if let fake = UserDefaults.standard.string(forKey: "T491FakeAudio") {
            try? FileManager.default.removeItem(at: url)
            try? FileManager.default.copyItem(at: URL(fileURLWithPath: fake), to: url)
        }
        #endif
        guard let player = try? AVAudioPlayer(contentsOf: url), player.duration >= 0.3 else {
            try? FileManager.default.removeItem(at: url)
            note = Words.recordFailed
            return
        }
        enqueue(file: url, duration: player.duration, target: target)
        if target.card == nil, target.message == nil { ReplyTracker.shared.arm(conv: target.conv) }   // T-394 ①
    }

    /// A reviewed chat draft enters the normal outbox only after explicit Send.
    func enqueue(file url: URL, duration: TimeInterval, target: Target, effect: WatchChatEffect? = nil) {
        pending.append(Pending(id: WatchBoard.clientId(), file: url.lastPathComponent,
                               durationMs: Int((duration * 1000).rounded()), target: target, effect: effect))
        save()
        Task { await flush() }
    }

    /// 按先后发出待发送的录音。连不上（或服务器暂时出错）就停下，下次再发；服务器拒收的那条丢掉并说明。
    func flush() async {
        guard !sending else { return }
        sending = true
        defer { sending = false; inFlight = nil }
        while let item = pending.first {
            inFlight = item.id
            let url = dir.appending(path: item.file)
            guard let data = try? Data(contentsOf: url) else { drop(item); continue }
            let card = item.target.card.map { ($0, item.target.label ?? "fix") }
            let failure = item.target.idea == true ? await WatchBoard.sendIdea(data, clientId: item.id) : await WatchBoard.sendVoice(data, duration: item.durationMs, conv: item.target.conv, card: card, clientId: item.id, message: item.target.message, effect: item.deliveryEffect)
            if let failure, failure.status == 0 || failure.status == 401 || failure.status >= 500 {
                note = failure.message
                return
            }
            drop(item)
            note = failure?.message ?? (item.target.message == nil ? (item.target.idea == true ? Words.t("已存成灵感", "アイデアに保存しました", "Saved as an idea") : Words.sent) : Words.t("已发到原对话", "元の会話に送信しました", "Sent to the conversation"))
            if failure == nil, let id = item.target.card { held.insert(id) }
            if failure == nil, item.target.card == nil, item.target.message == nil { ReplyTracker.shared.delivered() }   // T-394 ①
            await BoardModel.shared.refresh()
        }
    }

    /// Stops future retries only, never claims to recall an already accepted message.
    func cancelQueuedReply(id: String, target: Target) {
        guard inFlight != id, target.card == nil, target.message != nil,
              let item = pending.first(where: { $0.id == id && $0.target == target }) else { return }
        drop(item)
    }

    private func drop(_ item: Pending) {
        try? FileManager.default.removeItem(at: dir.appending(path: item.file))
        pending.removeAll { $0.id == item.id }
        save()
    }

    private func save() {
        try? JSONEncoder().encode(pending).write(to: index, options: .atomic)
    }
}

extension View {
    /// 录音时在这一屏底部放录音条，并把滚动内容让出同样的高度，最后一行也能滚到录音条上面。
    /// 每一屏自己挂（watchOS 上挂在 NavigationStack 外面时，推进来的那一屏不让位）。
    func recordingBar() -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) {
            if let r = Voice.shared.recording { RecordingBar(recording: r) }
        }
    }
}

/// 底部常驻的录音条：取消 ✕、红点和计时、发给谁、停止并发送 ↑。
struct RecordingBar: View {
    let recording: Voice.Recording

    private func round(_ symbol: String, _ fill: some ShapeStyle) -> some View {
        Image(systemName: symbol).font(.body.weight(.semibold))
            .frame(width: 40, height: 40)
            .background(fill, in: .circle)
    }

    var body: some View {
        VStack(spacing: 2) {
        PinchHint(key: "record", text: Words.pinchSend)
        HStack(spacing: 6) {
            Button { Voice.shared.cancel() } label: { round("xmark", .white.opacity(0.2)) }
                .buttonStyle(.plain)
                .accessibilityLabel(Words.cancel)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 4) {
                    Circle().fill(.red).frame(width: 7, height: 7)
                    Text(timerInterval: recording.started...recording.started.addingTimeInterval(Voice.maxSeconds), countsDown: false)
                        .font(.headline.monospacedDigit())
                }
                Text(recording.target.message != nil ? Words.t("回复原话", "返信", "Reply") : recording.target.idea == true ? Words.t("存成灵感", "アイデアに保存", "Save as an idea") : recording.target.card == nil ? Words.say : Words.rejecting(recording.target.ticket ?? ""))
                    .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(Words.recording)
            Button { Voice.shared.finish() } label: { round("arrow.up", runColor) }
                .buttonStyle(.plain)
                .opacity(recording.recorder == nil ? 0.4 : 1)
                .disabled(recording.recorder == nil)
                .pinchPrimary(recording.recorder != nil)   // T-394 ⑤: 录音时捏两下 = 停止并发送（麦克风接上之后才挂）
                .accessibilityLabel(Words.stopSend)
        }
        .padding(4)
        .glassEffect(.regular, in: .capsule)
        .padding(.horizontal, 4)
        }
        .task(id: recording.started) {   // 到时长上限，录音自己停，照常发出（这条录音条被移走时任务取消，什么也不做）
            do { try await Task.sleep(for: .seconds(max(0, Voice.maxSeconds + recording.started.timeIntervalSinceNow))) } catch { return }
            if Voice.shared.recording?.started == recording.started { Voice.shared.finish() }
        }
    }
}

/// 轻点或按住都直接开始录音（不出文字输入框）。录音中按钮不再响应，停止和取消在底部录音条上。
struct RecordButton<Label: View>: View {
    let target: Voice.Target?
    @ViewBuilder let label: () -> Label
    @Environment(ChatVoicePlayback.self) private var playback: ChatVoicePlayback?
    @State private var reviewing = false

    var body: some View {
        let voice = Voice.shared
        Button { begin() } label: { label() }
            .simultaneousGesture(LongPressGesture(minimumDuration: 0.35).onEnded { _ in begin() })
            .disabled(target == nil || voice.recording != nil)
            .sheet(isPresented: $reviewing) { if let target { ChatVoiceDraft(target: target) } }
    }

    private func begin() {
        guard let target else { return }
        if target.message != nil && target.card == nil { playback?.stop(); reviewing = true; return }
        Task { await Voice.shared.start(target) }
    }
}

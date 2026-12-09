import AVFAudio
import SwiftUI

struct ChatVoiceButton: View {
    let source: WatchBoard.Source
    let stopPlayback: () -> Void
    @Environment(ChatVoicePlayback.self) private var playback: ChatVoicePlayback?
    @State private var open = false
    var body: some View {
        if playback?.active != nil {
            Button(Words.t("停止播放", "再生停止", "Stop playback"), action: stopPlayback)
        }
        Button { begin() } label: { Label(Words.t("回复原声", "音声で返信", "Voice reply"), systemImage: "mic.fill") }
            .simultaneousGesture(LongPressGesture(minimumDuration: 0.35).onEnded { _ in begin() })
            .disabled(Voice.shared.recording != nil)
            .sheet(isPresented: $open) { ChatVoiceDraft(target: .init(conv: source.conv, message: source.id)) }
        let voice = Voice.shared
        ForEach(voice.pending.filter { $0.target.conv == source.conv && $0.target.message == source.id && $0.target.card == nil }) { item in
            Text(Words.t("原声待发送", "音声は送信待ち", "Voice reply awaiting delivery"))
            if voice.inFlight != item.id {
                Button(Words.retry) { Task { await voice.flush() } }
                Button(Words.t("停止重试", "再送を中止", "Stop retrying"), role: .destructive) { voice.cancelQueuedReply(id: item.id, target: item.target) }
            }
        }
    }
    private func begin() { stopPlayback(); open = true }
}

struct ChatVoiceDraft: View {
    let target: Voice.Target
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var recorder: AVAudioRecorder?
    @State private var player: AVAudioPlayer?
    @State private var draft: URL?
    @State private var duration: TimeInterval = 0
    @State private var started: Date?
    @State private var preparing = false
    @State private var generation = UUID()
    @State private var error: String?
    @State private var effect: WatchChatEffect?

    var body: some View {
        ScrollView {
            VStack {
                if let started {
                    Text(timerInterval: started.addingTimeInterval(-duration)...started.addingTimeInterval(Voice.maxSeconds-duration), countsDown: false).monospacedDigit()
                    Button(Words.t("停止并试听", "停止して確認", "Stop and review")) { Task { await finishSegment() } }
                } else if preparing { ProgressView() }
                else if draft != nil {
                    Text(Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)))
                    WatchEffectChooser(audio: true, sample: Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)), selection: $effect)
                    Button(Words.t("试听", "試聴", "Preview audio")) { preview() }
                    Button(Words.t("接着录", "続けて録音", "Resume recording")) { Task { await start() } }.disabled(duration >= Voice.maxSeconds - 0.3)
                    Button(Words.t("重新录音", "録り直す", "Record again")) { Task { await start(replace: true) } }
                    Button(Words.t("发送原声", "音声を送信", "Send audio")) { send() }.tint(runColor)
                } else { Button(Words.t("录音", "録音", "Record")) { Task { await start() } } }
                if let error { Text(error).font(.footnote) }
                Button(Words.t("丢弃", "破棄", "Discard"), role: .destructive) { discard(); dismiss() }
            }
        }.task { await start() }
        .task(id: started) {
            guard let started else { return }
            do { try await Task.sleep(for: .seconds(max(0, Voice.maxSeconds-duration+started.timeIntervalSinceNow))) } catch { return }
            Task { await finishSegment() }
        }.onChange(of: phase) { _, phase in
            if phase == .background { player?.stop(); if recorder != nil { Task { await finishSegment() } } }
        }.onDisappear { discard() }
    }

    private func start(replace: Bool = false) async {
        guard recorder == nil, !preparing else { return }
        let token = generation
        preparing = true; defer { preparing = false }; error = nil; player?.stop(); player = nil
        guard await AVAudioApplication.requestRecordPermission() else { error = Words.micDenied; return }
        guard token == generation, phase != .background, !Task.isCancelled else { return }
        let url = Voice.shared.newRecordingURL()
        let rec = await Voice.record(to: url, limit: Voice.maxSeconds - (replace ? 0 : duration))
        guard let rec, token == generation, phase != .background, !Task.isCancelled else {
            rec?.stop(); remove(url); try? AVAudioSession.sharedInstance().setActive(false); error = Words.recordFailed; return
        }
        if replace { remove(draft); draft = nil; duration = 0 }
        recorder = rec; started = .now
    }

    private func finishSegment() async {
        guard let rec = recorder else { return }
        recorder = nil; started = nil; rec.stop(); try? AVAudioSession.sharedInstance().setActive(false)
        let segment = rec.url
        guard let part = try? AVAudioPlayer(contentsOf: segment), part.duration >= 0.3 else { remove(segment); error = Words.recordFailed; return }
        if let previous = draft {
            preparing = true; defer { preparing = false; remove(segment) }
            let output = Voice.shared.newRecordingURL(), token = generation
            do {
                try await ChatVoiceJoin.append(previous, segment, to: output)
                guard generation == token else { remove(output); return }
                let length = try AVAudioPlayer(contentsOf: output).duration
                draft = output; duration = min(length, Voice.maxSeconds); remove(previous)
            } catch { remove(output); self.error = Words.recordFailed }
        } else { draft = segment; duration = min(part.duration, Voice.maxSeconds) }
    }
    private func preview() {
        guard let draft else { return }
        do { try AVAudioSession.sharedInstance().setCategory(.playback); player = try AVAudioPlayer(contentsOf: draft); if player?.play() != true { error = Words.badReply } }
        catch { self.error = Words.badReply }
    }
    private func send() {
        guard let file = draft else { return }; draft = nil; player?.stop()
        Voice.shared.enqueue(file: file, duration: duration, target: target, effect: effect); dismiss()
    }
    private func remove(_ url: URL?) { if let url { try? FileManager.default.removeItem(at: url) } }
    private func discard() {
        generation = UUID(); player?.stop(); recorder?.stop(); remove(recorder?.url); recorder = nil; started = nil
        remove(draft); draft = nil; try? AVAudioSession.sharedInstance().setActive(false)
    }
}

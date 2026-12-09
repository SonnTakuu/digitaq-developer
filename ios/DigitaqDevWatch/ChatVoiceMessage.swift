import AVFAudio
import SwiftUI

private struct VoiceEntry: Decodable {
    struct Sound: Decodable { let url: String?, heard: Bool }
    struct Effect: Decodable { let name: String }
    struct Transcript: Decodable { let state: String; let text: String? }
    struct Capability: Decodable { let transcribe: Bool }
    let id, conversationId: String
    let seq: Int, recalled: Bool, mine: Bool, voice: Sound?, effect: Effect?, transcript: Transcript?, can: Capability
    struct Page: Decodable { let items: [VoiceEntry], hasMoreAfter: Bool }
    static func page(_ conv: String, after seq: Int, limit: Int) async throws -> Page {
        guard ChatBytes.identifier(conv) else { throw URLError(.badURL) }
        let bytes = try await ChatBytes.get("/api/chat/conversations/\(conv)/messages?after=\(seq)&limit=\(limit)", limit: 4 << 20)
        let page = try JSONDecoder().decode(Page.self, from: bytes)
        guard page.items.allSatisfy({ $0.conversationId == conv && $0.seq > seq }) else { throw URLError(.badServerResponse) }; return page
    }
    static func exact(_ source: WatchBoard.Source) async throws -> Self {
        let page = try await page(source.conv, after: source.seq - 1, limit: 1)
        guard let entry = page.items.first, entry.id == source.id, entry.seq == source.seq, !entry.recalled, entry.voice != nil else { throw URLError(.resourceUnavailable) }; return entry
    }
}

@MainActor @Observable final class ChatVoicePlayback: NSObject, AVAudioPlayerDelegate {
    let clipboard = WatchChatClipboard()
    private var job: Task<Void, Never>?
    private var player: AVAudioPlayer?
    private(set) var active: String?
    private(set) var note: String?
    private(set) var heard = Set<String>()
    var remoteEffects: Bool?
    var remoteAuto: Bool?
    var remoteContinuous: Bool?
    private var generation = UUID()
    private var finished: Bool?
    func preferences() async {
        guard let data = try? await ChatBytes.get("/api/settings", limit: 256 << 10),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let values = json["settings"] as? [String: Any] else { return }
        remoteEffects = values["chat.effects"] as? Bool ?? true
        remoteAuto = values["chat.stt_auto"] as? Bool; remoteContinuous = values["chat.voice_autoplay"] as? Bool
    }
    func stop() { generation = UUID(); job?.cancel(); job = nil; player?.stop(); player = nil; active = nil }
    func play(_ source: WatchBoard.Source, continuous: Bool) {
        stop(); note = nil; active = source.id; let token = generation
        job = Task {
            defer { if generation == token { active = nil; player = nil; job = nil } }
            do {
                var entry = try await VoiceEntry.exact(source)
                while let path = entry.voice?.url {
                    let bytes = try await ChatBytes.audio(path); try Task.checkCancellation()
                    guard Voice.shared.recording == nil else { return }
                    let next = try AVAudioPlayer(data: bytes); next.delegate = self; finished = nil; player = next; active = entry.id
                    try AVAudioSession.sharedInstance().setCategory(.playback)
                    guard next.play() else { throw URLError(.cannotDecodeContentData) }
                    if !entry.mine, entry.voice?.heard == false {
                        guard ChatBytes.identifier(entry.id) else { throw URLError(.badURL) }
                        _ = try await ChatBytes.request("/api/chat/conversations/\(source.conv)/messages/\(entry.id)/heard", method: "PUT")
                        try Task.checkCancellation(); heard.insert(entry.id)
                    }
                    while finished == nil && next.isPlaying { try await Task.sleep(for: .milliseconds(100)) }
                    // The delegate, not just a stopped/interrupted player, confirms natural completion.
                    if finished == nil { try await Task.sleep(for: .milliseconds(120)) }
                    guard finished == true, continuous else { return }
                    var cursor = entry.seq
                    search: while true {
                        try Task.checkCancellation(); let page = try await VoiceEntry.page(source.conv, after: cursor, limit: 30)
                        if let candidate = page.items.first(where: { !$0.mine && !$0.recalled && $0.voice?.heard == false && $0.voice?.url != nil }) {
                            guard candidate.effect?.name != "invisible" else { return }; entry = candidate; break search
                        }
                        guard page.hasMoreAfter, let end = page.items.last, end.seq > cursor else { return }; cursor = end.seq
                    }
                }
            } catch { if !Task.isCancelled { player?.stop(); note = (error as? WatchBoard.Failure)?.message ?? Words.badReply } }
        }
    }
    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in if player === self.player { self.finished = flag } }
    }
}

struct ChatVoiceMessage: View {
    let source: WatchBoard.Source, playback: ChatVoicePlayback
    let transcriptAvailable: Bool
    let initialText: String?
    @Binding var draft: String
    @AppStorage("watch.chat.voice_autoplay") private var continuous = true
    @AppStorage("watch.chat.stt_auto") private var auto = true
    @State private var entry: VoiceEntry?
    @State private var expanded: Bool?
    @State private var error: String?
    @State private var busy = false
    @State private var settings = false
    @State private var refresh = UUID()
    var body: some View {
        let isPlaying = playback.active == source.id
        Button(isPlaying ? Words.t("停止播放", "再生停止", "Stop audio") : Words.t("播放原声", "音声を再生", "Play audio")) {
            if isPlaying { playback.stop() } else { playback.play(source, continuous: playback.remoteContinuous ?? continuous) }
        }.disabled(Voice.shared.recording != nil)
        if let t = entry?.transcript ?? initialText.map({ VoiceEntry.Transcript(state: "done", text: $0) }) {
            let open = expanded ?? (playback.remoteAuto ?? auto)
            Button(open ? Words.t("收起转写", "文字を閉じる", "Hide transcript") : Words.t("展开转写", "文字を表示", "Show transcript")) { expanded = !open }
            if open {
                if let text = t.text, !text.isEmpty {
                    Text(verbatim: text)
                    WatchChatTextActions(text: text, clipboard: playback.clipboard)
                } else if t.state == "pending" { Text(Words.t("正在转写", "文字起こし中", "Transcribing…")); Button(Words.t("刷新", "更新", "Refresh")) { refresh = UUID() } }
                else if entry?.can.transcribe == true {
                    if t.state == "failed" { Text(Words.t("转写失败，原声仍可播放。", "文字起こしに失敗しました。音声は再生できます。", "Transcription failed. The audio is still available.")) }
                    Button(t.state == "failed" ? Words.retry : Words.t("转文字", "文字起こし", "Transcribe")) { Task { await retry() } }.disabled(busy)
                } else if t.state == "empty" { Text(Words.t("没有识别到语音", "音声を認識できませんでした", "No speech detected")) }
            }
        }
        if let error { Text(error); Button(Words.retry) { refresh = UUID() } }
        if let note = playback.note { Text(note).font(.footnote) }
        Button(Words.t("语音设置", "音声設定", "Voice settings")) { settings = true }.font(.caption)
            .sheet(isPresented: $settings) { ScrollView { Toggle(Words.t("自动展开转写", "文字を自動表示", "Show transcripts"), isOn: Binding(get: { playback.remoteAuto ?? auto }, set: { auto = $0 })).disabled(playback.remoteAuto != nil); Toggle(Words.t("连续播放未听原声", "未再生音声を連続再生", "Play next unheard"), isOn: Binding(get: { playback.remoteContinuous ?? continuous }, set: { continuous = $0 })).disabled(playback.remoteContinuous != nil) } }
        .task(id: refresh) {
            guard transcriptAvailable, initialText == nil else { return }
            error = nil
            do { for _ in 0..<12 { entry = try await VoiceEntry.exact(source); guard entry?.transcript?.state == "pending" else { return }; try await Task.sleep(for: .seconds(2)) } }
            catch { if !Task.isCancelled { self.error = (error as? WatchBoard.Failure)?.message ?? Words.badReply } }
        }
    }
    private func retry() async {
        guard !busy, ChatBytes.identifier(source.id) else { return }; busy = true; defer { busy = false }
        do { _ = try await ChatBytes.request("/api/chat/messages/\(source.id)/transcribe", method: "POST"); refresh = UUID() }
        catch { self.error = (error as? WatchBoard.Failure)?.message ?? Words.badReply }
    }
}

// T-394 ①: 说完就等回复。同一屏显示「发送中 → 已送到看板 → 已读 · PM 正在回复 → 回复卡」，回复到了用系统朗读念出来。
// 数据：现有 /api/collab/watch/typing/<conv>（和对话页 WatchPMReplyHint 同一来源）＋ GET /api/chat/recent（T-394 新）。
import AVFoundation
import SwiftUI
import WatchKit

@MainActor
@Observable
final class ReplySpeaker: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = ReplySpeaker()
    private let synth = AVSpeechSynthesizer()
    private(set) var speaking = false
    private(set) var started = Date.now
    override init() { super.init(); synth.delegate = self }

    func speak(_ text: String) {
        stop()
        let spoken = Self.plain(text)
        guard !spoken.isEmpty else { return }
        let audio = AVAudioSession.sharedInstance()
        try? audio.setCategory(.playback, mode: .spokenAudio)
        try? audio.setActive(true)
        let u = AVSpeechUtterance(string: spoken)
        u.voice = AVSpeechSynthesisVoice(language: Locale.preferredLanguages.first ?? "zh-CN")
        started = .now; speaking = true
        synth.speak(u)
    }
    func stop() {
        guard speaking || synth.isSpeaking else { return }
        synth.stopSpeaking(at: .immediate)
        speaking = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { Task { @MainActor in self.speaking = false } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { Task { @MainActor in self.speaking = false } }

    /// 念的是纯文本：去 Markdown 记号；链接念「链接」；代码块念「代码，略」。
    nonisolated static func plain(_ text: String) -> String {
        var s = text
        func sub(_ pattern: String, _ with: String, _ opt: NSRegularExpression.Options = []) {
            guard let re = try? NSRegularExpression(pattern: pattern, options: opt) else { return }
            s = re.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: with)
        }
        sub("```[\\s\\S]*?```", Words.t("代码，略。", "コード、省略。", "code omitted."))
        sub("!?\\[([^\\]]*)\\]\\([^)]*\\)", "$1")
        sub("https?://\\S+", Words.t("链接", "リンク", "link"))
        sub("`([^`]*)`", "$1")
        sub("[*_#>~]+", "")
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

@MainActor
@Observable
final class ReplyTracker {
    static let shared = ReplyTracker()
    enum Phase: Equatable { case idle, sending, delivered, typing, slow, reply }
    struct Reply: Equatable { let source: WatchBoard.Source; let text: String }
    private(set) var phase = Phase.idle
    private(set) var reply: Reply?
    private var conv: String?
    private var baseline: Int?
    private var since = Date.now
    private var typingSince: Date?
    private var watcher: Task<Void, Never>?
    var autoSpeak: Bool { UserDefaults.standard.object(forKey: "autoSpeakReply") as? Bool ?? true }

    private struct Recent: Decodable {
        struct Item: Decodable { let from: String; let seq: Int; let id: String; let conversation: Conv }
        struct Conv: Decodable { let id: String }
        let items: [Item]
    }
    private struct Lease: Decodable { let typing: Bool }

    /// 录完「说给 PM」：记下发送前最新一条 PM 消息，之后更新的才算回复。
    func arm(conv: String) {
        watcher?.cancel(); ReplySpeaker.shared.stop()
        self.conv = conv; reply = nil; baseline = nil; typingSince = nil; phase = .sending; since = .now
        Task { baseline = await newest(conv) }
    }
    /// 服务器收到了。
    func delivered() {
        guard phase == .sending else { return }
        phase = .delivered; since = .now
        resume()
    }
    /// App 回到前台继续等；退到后台停（朗读也跟着停）。
    func resume() {
        guard let conv, phase == .delivered || phase == .typing || phase == .slow else { return }
        watcher?.cancel()
        watcher = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.tick(conv)
                if self.phase == .reply { return }
                do { try await Task.sleep(for: .seconds(4)) } catch { return }
            }
        }
    }
    func pause() { watcher?.cancel(); ReplySpeaker.shared.stop() }

    private func newest(_ conv: String) async -> Int? {
        guard let data = try? await ChatBytes.get("/api/chat/recent?limit=5", limit: 1 << 18),
              let r = try? JSONDecoder().decode(Recent.self, from: data) else { return nil }
        return r.items.filter { $0.from == "assistant" && $0.conversation.id == conv }.map(\.seq).max() ?? 0
    }

    private func tick(_ conv: String) async {
        if let data = try? await ChatBytes.get("/api/collab/watch/typing/\(conv)", limit: 1024),
           (try? JSONDecoder().decode(Lease.self, from: data).typing) == true, phase == .delivered || phase == .slow {
            phase = .typing; typingSince = .now
        }
        guard !Task.isCancelled else { return }
        if baseline == nil { baseline = await newest(conv) }
        else if let data = try? await ChatBytes.get("/api/chat/recent?limit=5", limit: 1 << 18),
                let r = try? JSONDecoder().decode(Recent.self, from: data),
                let hit = r.items.filter({ $0.from == "assistant" && $0.conversation.id == conv && $0.seq > (baseline ?? 0) }).max(by: { $0.seq < $1.seq }),
                let page = try? await ChatPage.exact(conv, id: hit.id, seq: hit.seq), let item = page.items.first {
            guard !Task.isCancelled else { return }
            reply = Reply(source: .init(conv: conv, id: hit.id, seq: hit.seq), text: item.basic.content)
            phase = .reply
            WKInterfaceDevice.current().play(.notification)
            if autoSpeak, let text = reply?.text { ReplySpeaker.shared.speak(text) }
            return
        }
        if phase == .delivered, Date.now.timeIntervalSince(since) > 30 { phase = .slow }
        if phase == .typing, let t = typingSince, Date.now.timeIntervalSince(t) > 180 { phase = .slow }
    }
}

struct ReplySection: View {
    private var tracker: ReplyTracker { .shared }
    private var speaker: ReplySpeaker { .shared }

    var body: some View {
        let phase = tracker.phase
        if phase != .idle {
            VStack(alignment: .leading, spacing: 6) {
                status(phase)
                if let reply = tracker.reply { card(reply) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .animation(.easeInOut(duration: 0.2), value: phase)
            .transition(.opacity)
        }
    }

    @ViewBuilder private func status(_ phase: ReplyTracker.Phase) -> some View {
        Group {
            switch phase {
            case .sending: Text(Words.sending).foregroundStyle(.secondary)
            case .delivered: Text(Words.sent).foregroundStyle(.secondary)
            case .typing:
                HStack(spacing: 4) {
                    Text(Words.readBy + " · ").foregroundStyle(.secondary)
                    Text(Words.pmReplying).foregroundStyle(runColor)
                    Image(systemName: "ellipsis").foregroundStyle(runColor).symbolEffect(.variableColor.iterative)
                }
            case .slow: Text(Words.replyLater).foregroundStyle(.secondary)
            case .reply: Text(Words.readBy).foregroundStyle(.secondary)
            case .idle: EmptyView()
            }
        }.font(.footnote).lineLimit(2)
    }

    private func card(_ reply: ReplyTracker.Reply) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            NavigationLink(value: BoardModel.Destination.chat(reply.source)) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Words.pmJustNow).font(.caption2).foregroundStyle(.secondary)
                    Text(reply.text).font(.footnote).lineLimit(2)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 8) {
                Button { if speaker.speaking { speaker.stop() } else { speaker.speak(reply.text) } } label: {
                    Image(systemName: speaker.speaking ? "waveform" : "play.fill").foregroundStyle(runColor)
                }
                .buttonStyle(.glass).buttonBorderShape(.circle)
                .accessibilityLabel(speaker.speaking ? Words.stopSpeak : Words.speak)
                Group {
                    if speaker.speaking {
                        HStack(spacing: 0) { Text(Words.speaking + " · "); Text(timerInterval: speaker.started...speaker.started.addingTimeInterval(3600), countsDown: false) }
                    } else { Text(Words.spoken) }
                }.font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

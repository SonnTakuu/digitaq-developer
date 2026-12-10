import DigitaqNativeKit
import ActivityKit
import AVFAudio
import UIKit

/// The lock control operates on one in-memory take. Nothing is queued and nothing is
/// uploaded until an explicit send. A stale Live Activity cannot act on a later take.
@MainActor final class T114PhoneVoice: NSObject, AVAudioRecorderDelegate {
    static let shared = T114PhoneVoice()
    struct Take {
        let id: String, conv: String, recorder: AVAudioRecorder, activity: Activity<T114RecordAttributes>
    }
    private var take: Take?
    var hasTake: Bool { take != nil }
    private var busy = false
    private var entry: (nonce: String, until: Date)?
    private static let dir = FileManager.default.temporaryDirectory.appendingPathComponent("t114-takes", isDirectory: true)
    func install() {
        // Orphaned audio from a killed process is never implicitly delivered.
        try? FileManager.default.removeItem(at: Self.dir)
        try? FileManager.default.createDirectory(at: Self.dir, withIntermediateDirectories: true)
        T114VoiceHost.display(until: nil)
        let orphaned = Activity<T114RecordAttributes>.activities
        Task { for activity in orphaned { await activity.end(nil, dismissalPolicy: .immediate) } }
        T114VoiceHost.perform = { [weak self] action, id in await self?.run(action, id: id) ?? false }
        T114VoiceHost.openRecorder = { Self.route(record: true) }
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    }
    static func route(record: Bool) {
        let nonce = UUID().uuidString
        shared.entry = record ? (nonce, .now.addingTimeInterval(45)) : nil
        PushCenter.shared.handleOpen(["url": record ? "/chat?collab=voice&entry=" + nonce : "/chat?collab=cards"], via: "widget")
    }
    private func run(_ action: T114VoiceAction, id: String?) async -> Bool {
        guard !busy else { return true }
        if let take {
            guard id == take.id else { return true } // A stale microphone button cannot send a take.
            busy = true; defer { busy = false }
            await finish(take, send: action != .cancel)
            return true
        }
        guard action == .toggle else { return true }
        // First use or denied permission: unlock first and use the visible existing
        // recording bar. Never ask the system for a microphone from an invisible app.
        guard AVAudioApplication.shared.recordPermission == .granted else { return false }
        busy = true; defer { busy = false }
        guard case let .success(board) = await BoardAPI.get("/api/collab/watch"),
              let conv = board["conv"] as? String, !conv.isEmpty else { return false }
        let id = UUID().uuidString, start = Date.now
        let url = Self.dir.appendingPathComponent(id + ".m4a")
        let audio = AVAudioSession.sharedInstance()
        var activity: Activity<T114RecordAttributes>?
        do {
            let a = try Activity.request(attributes: T114RecordAttributes(started: start, recordingID: id), content: .init(state: .init(phase: .recording), staleDate: start.addingTimeInterval(300)))
            activity = a
            try audio.setCategory(.record); try audio.setActive(true)
            let rec = try AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000])
            rec.delegate = self
            guard rec.record(forDuration: 300) else { throw CocoaError(.fileWriteUnknown) }
            take = Take(id: id, conv: conv, recorder: rec, activity: a)
            T114VoiceHost.display(until: start.addingTimeInterval(300), id: id); return true
        } catch {
            try? audio.setActive(false); try? FileManager.default.removeItem(at: url)
            if let activity { await activity.end(nil, dismissalPolicy: .immediate) }
            return false  // locked device or unavailable activity: try foreground instead
        }
    }
    private func close(_ t: Take) {
        take = nil; t.recorder.delegate = nil; t.recorder.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        T114VoiceHost.display(until: nil)
    }
    private func finish(_ t: Take, send: Bool) async {
        let url = t.recorder.url
        close(t); defer { try? FileManager.default.removeItem(at: url) }
        var phase = T114RecordAttributes.Phase.cancelled
        if send {
            phase = .failed
            if let ms = duration(url), let bytes = try? Data(contentsOf: url), !bytes.isEmpty {
                await t.activity.update(.init(state: .init(phase: .sending), staleDate: nil))
                if await BoardAPI.sendPhoneVoice(bytes, duration: ms, conv: t.conv, id: t.id) { phase = .sent }
            }
        }
        await t.activity.end(.init(state: .init(phase: phase), staleDate: nil), dismissalPolicy: .after(.now.addingTimeInterval(2)))
    }
    private func duration(_ url: URL) -> Int? {
        guard let player = try? AVAudioPlayer(contentsOf: url), player.duration >= 0.3 else { return nil }
        return min(300000, Int((player.duration * 1000).rounded()))
    }
    // Opening the running activity hands its real AAC segment to the same web
    // preview used by a manually paused recording, never starts a second recorder.
    func handoff(conv: String, nonce: String) async -> [String: Any] {
        guard let entry, entry.nonce == nonce, entry.until > .now else { return ["state":"expired"] }
        self.entry = nil
        guard !busy else { return ["state":"busy"] }
        guard let t = take else { return ["state":"idle"] }
        guard t.conv == conv else { return ["state":"busy"] }
        close(t); let url = t.recorder.url
        defer { try? FileManager.default.removeItem(at: url) }
        await t.activity.end(nil, dismissalPolicy: .immediate)
        guard let ms = duration(url), let data = try? Data(contentsOf: url), !data.isEmpty else { return ["state":"empty"] }
        return ["state":"draft", "ms":ms, "audio":data.base64EncodedString()]
    }
    @objc private func interrupted(_ n: Notification) {
        guard (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue, let t = take else { return }
        Task { _ = await run(.cancel, id: t.id) }
    }
    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        let id = recorder.url.deletingPathExtension().lastPathComponent
        Task { @MainActor in _ = await run(.cancel, id: id) } // timeout or device loss is never consent to send
    }
}

import AVFAudio
import Foundation

/// One recording, the same format and limits as T-114 "对 PM 说" (AAC 24 kHz mono, at most 300 s).
/// The microphone is held only while recording: stop, cancel and an interruption release it.
@MainActor final class IdeaRecorder: NSObject, AVAudioRecorderDelegate {
    private var rec: AVAudioRecorder?
    private(set) var started: Date?
    var onEnd: (() -> Void)?
    private let url = FileManager.default.temporaryDirectory.appendingPathComponent("idea-take-\(UUID().uuidString).m4a")

    static func permission() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted: return true
        case .denied: return false
        default: return await AVAudioApplication.requestRecordPermission()
        }
    }

    func start() -> Bool {
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.record); try s.setActive(true)
            let r = try AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000,
                                                              AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000])
            r.isMeteringEnabled = true; r.delegate = self
            guard r.record(forDuration: 300) else { throw CocoaError(.fileWriteUnknown) }
            rec = r; started = .now
            NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
            return true
        } catch { release(); return false }
    }

    /// 0…1 loudness for the wave.
    func level() -> Double {
        guard let rec, rec.isRecording else { return 0 }
        rec.updateMeters()
        let db = Double(rec.averagePower(forChannel: 0))
        return max(0, min(1, (db + 50) / 50))
    }

    /// Stop and hand back the bytes and the length (nil when shorter than 0.5 s or nothing was written).
    func finish() -> (Data, Int)? {
        guard let r = rec else { return nil }
        r.delegate = nil; r.stop(); rec = nil; release()
        defer { try? FileManager.default.removeItem(at: url) }
        guard let player = try? AVAudioPlayer(contentsOf: url), player.duration >= 0.5,
              let data = try? Data(contentsOf: url), !data.isEmpty else { return nil }
        return (data, min(300_000, Int((player.duration * 1000).rounded())))
    }

    func cancel() {
        rec?.delegate = nil; rec?.stop(); rec = nil; release()
        try? FileManager.default.removeItem(at: url)
    }

    private func release() {
        NotificationCenter.default.removeObserver(self, name: AVAudioSession.interruptionNotification, object: nil)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    @objc private func interrupted(_ n: Notification) {
        guard (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue else { return }
        onEnd?()
    }
    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        Task { @MainActor in self.onEnd?() }   // the 300 s limit: stop like a tap on the red button
    }
}

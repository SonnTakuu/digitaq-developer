import DigitaqNativeKit
import ActivityKit
import AVFAudio
import Combine
import os
import UIKit

/// The lock control operates on one take. A completed idea is saved unless cancelled.
/// A stale Live Activity cannot act on a later take.
@MainActor final class T114PhoneVoice: NSObject, AVAudioRecorderDelegate, ObservableObject {
    static let shared = T114PhoneVoice()
    struct Take {
        let id: String, conv: String, idea: Bool, recorder: AVAudioRecorder, activity: Activity<T114RecordAttributes>
    }
    private var take: Take?
    var hasTake: Bool { take != nil }
    var hasPMTake: Bool { take?.idea == false }
    private var busy = false
    enum IdeaRecorderNotice: Equatable { case micDenied, unavailable, pending, notSaved }
    @Published var ideaRecorderNotice: IdeaRecorderNotice?
    private var openingIdeaRecorder = false
    private var entry: (nonce: String, until: Date)?
    private static let dir = FileManager.default.temporaryDirectory.appendingPathComponent("t114-takes", isDirectory: true)
    // The pool route is owner-only; keep pending takes separated by server.
    private static let pending = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("t491-pending", isDirectory: true)
        .appendingPathComponent(ShellConfig.serverOrigin.host ?? "unconfigured", isDirectory: true)
    private static let recording = pending.appendingPathComponent("recording", isDirectory: true)
    private static let log = Logger(subsystem: "life.digitaq.developer", category: "IdeaRecorder")
    private var uploading: Set<URL> = []
    private var backgroundTask = UIBackgroundTaskIdentifier.invalid
    private var savingIdeas = 0
    func install() {
        // Orphaned audio from a killed process is never implicitly delivered.
        try? FileManager.default.removeItem(at: Self.dir)
        try? FileManager.default.createDirectory(at: Self.dir, withIntermediateDirectories: true)
        T114VoiceHost.display(until: nil)
        let orphaned = Activity<T114RecordAttributes>.activities
        Task { for activity in orphaned { await activity.end(nil, dismissalPolicy: .immediate) } }
        T114VoiceHost.perform = { [weak self] action, id, idea in await self?.run(action, id: id, idea: idea) ?? false }
        T114VoiceHost.openRecorder = { Self.route(record: true) }
        T114VoiceHost.openIdeaRecorder = { [weak self] in await self?.openIdeaRecorder() }
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    }
    static func route(record: Bool) {
        let nonce = UUID().uuidString
        shared.entry = record ? (nonce, .now.addingTimeInterval(45)) : nil
        PushCenter.shared.handleOpen(["url": record ? "/chat?collab=voice&entry=" + nonce : "/chat?collab=cards"], via: "widget")
    }
    // Called only after the idea control has continued in the foreground.
    private func openIdeaRecorder() async {
        guard !openingIdeaRecorder, take == nil else { return }
        openingIdeaRecorder = true
        defer { openingIdeaRecorder = false }
        ideaRecorderNotice = nil
        let permission = AVAudioApplication.shared.recordPermission
        let granted = switch permission {
        case .undetermined: await AVAudioApplication.requestRecordPermission()
        case .granted: true
        case .denied: false
        @unknown default: false
        }
        guard granted else { ideaRecorderNotice = .micDenied; return }
        // Another control may have acquired the recorder while the prompt was open.
        guard take == nil else { return }
        if await !run(.toggle, id: nil, idea: true) {
            ideaRecorderNotice = .unavailable
        }
    }
    private func run(_ action: T114VoiceAction, id: String?, idea: Bool = false) async -> Bool {
        guard !busy else { return true }
        if let take {
            guard id == take.id else { return true } // A stale microphone button cannot send a take.
            if take.idea {
                if action == .cancel {
                    await finish(take, send: false)
                } else {
                    await saveIdea(take)
                }
                return true
            }
            busy = true; defer { busy = false }
            await finish(take, send: action != .cancel)
            return true
        }
        guard action == .toggle else { return true }
        // Request permission only on the explicit first-use foreground path.
        guard AVAudioApplication.shared.recordPermission == .granted else { return false }
        busy = true; defer { busy = false }
        // Ideas don't go to a PM conversation. Capture is local, including
        // while a previous idea is waiting for the network.
        let conv: String
        if idea {
            conv = ""
        } else {
            guard case let .success(board) = await BoardAPI.get("/api/collab/watch"),
                  let home = board["conv"] as? String, !home.isEmpty else { return false }
            conv = home
        }
        let id = UUID().uuidString, start = Date.now
        let dir = idea ? Self.recording : Self.dir
        let url = dir.appendingPathComponent(id + ".m4a")
        let audio = AVAudioSession.sharedInstance()
        var activity: Activity<T114RecordAttributes>?
        do {
            if idea { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) }
            let a = try Activity.request(attributes: T114RecordAttributes(started: start, recordingID: id, idea: idea), content: .init(state: .init(phase: .recording), staleDate: start.addingTimeInterval(300)))
            activity = a
            // An idea should not interrupt the other app's audio. Keep the PM
            // path on its existing audio category.
            if idea { try audio.setCategory(.playAndRecord, options: .mixWithOthers) }
            else { try audio.setCategory(.record) }
            try audio.setActive(true)
            let rec = try AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000])
            rec.delegate = self
            guard rec.record(forDuration: 300) else { throw CocoaError(.fileWriteUnknown) }
            take = Take(id: id, conv: conv, idea: idea, recorder: rec, activity: a)
            if idea { Self.log.notice("Idea recording started") }
            T114VoiceHost.display(until: start.addingTimeInterval(300), id: id, idea: idea); return true
        } catch {
            if idea { Self.log.error("Idea recorder failed to start (activity requested: \(activity != nil), code: \((error as NSError).code))") }
            try? audio.setActive(false); try? FileManager.default.removeItem(at: url)
            if let activity { await activity.end(nil, dismissalPolicy: .immediate) }
            return false
        }
    }
    private func close(_ t: Take) {
        take = nil; t.recorder.delegate = nil; t.recorder.stop()

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        T114VoiceHost.display(until: nil)
    }

    private func saveIdea(_ take: Take) async {
        // Recording's audio assertion disappears on stop. Acquire processing time before releasing it.
        savingIdeas += 1
        if backgroundTask == .invalid {
            backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Save idea") { [weak self] in
                self?.endIdeaBackgroundTask()
            }
        }
        defer {
            savingIdeas -= 1
            if savingIdeas == 0 { endIdeaBackgroundTask() }
        }
        let source = take.recorder.url
        close(take)
        let target = Self.pending.appendingPathComponent(source.lastPathComponent)
        let phase: T114RecordAttributes.Phase
        if duration(source) == nil {
            Self.log.error("Stopped idea has no decodable audio")
            ideaRecorderNotice = .notSaved
            phase = .failed
        } else {
            do {
                try FileManager.default.moveItem(at: source, to: target)
                Self.log.notice("Stopped idea durably queued")
                phase = await uploadIdea(target, activity: take.activity) ? .sent : .failed
            } catch {
                Self.log.error("Could not queue stopped idea (code \((error as NSError).code))")
                ideaRecorderNotice = .notSaved
                phase = .failed
            }
        }
        await take.activity.end(.init(state: .init(phase: phase), staleDate: nil), dismissalPolicy: .after(.now.addingTimeInterval(2)))
    }

    private func endIdeaBackgroundTask() {
        guard backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTask)
        backgroundTask = .invalid
    }

    func retryPendingIdeas() async {
        guard let files = try? FileManager.default.contentsOfDirectory(at: Self.pending, includingPropertiesForKeys: nil) else { return }
        for file in files where file.pathExtension == "m4a" && !uploading.contains(file) {
            if await !uploadIdea(file) { return }
        }
        if ideaRecorderNotice == .pending && uploading.isEmpty { ideaRecorderNotice = nil }
    }

    private func uploadIdea(_ file: URL, activity: Activity<T114RecordAttributes>? = nil) async -> Bool {
        guard uploading.insert(file).inserted else { return false }
        defer { uploading.remove(file) }
        await activity?.update(.init(state: .init(phase: .sending), staleDate: nil))
        let id = file.deletingPathExtension().lastPathComponent
        guard let bytes = try? Data(contentsOf: file), !bytes.isEmpty,
              await BoardAPI.sendPhoneIdea(bytes, id: id) else {
            Self.log.error("Idea upload unconfirmed; local audio retained")
            ideaRecorderNotice = .pending
            return false
        }
        try? FileManager.default.removeItem(at: file)
        Self.log.notice("Idea upload acknowledged")
        return true
    }

    private func finish(_ t: Take, send: Bool) async {
        let url = t.recorder.url
        close(t); defer { try? FileManager.default.removeItem(at: url) }
        var phase = T114RecordAttributes.Phase.cancelled
        if send {
            phase = .failed
            if let ms = duration(url), let bytes = try? Data(contentsOf: url), !bytes.isEmpty {
                await t.activity.update(.init(state: .init(phase: .sending), staleDate: nil))
                let ok = await BoardAPI.sendPhoneVoice(bytes, duration: ms, conv: t.conv, id: t.id)
                if ok { phase = .sent }
            }
        }
        await t.activity.end(.init(state: .init(phase: phase), staleDate: nil), dismissalPolicy: .after(.now.addingTimeInterval(2)))
    }
    private func duration(_ url: URL) -> Int? {
        guard let player = try? AVAudioPlayer(contentsOf: url), player.duration >= 0.3 else { return nil }
        return min(300000, Int((player.duration * 1000).rounded()))
    }
    private func endTakeWithoutUserAction(id: String) async {
        // Both callbacks can arrive for one take. Never act on a later take.
        guard let take, take.id == id else { return }
        if take.idea {
            await saveIdea(take)
        } else {
            _ = await run(.cancel, id: id) // The system cannot consent to send to PM.
        }
    }
    // Opening the running activity hands its real AAC segment to the same web
    // preview used by a manually paused recording, never starts a second recorder.
    func handoff(conv: String, nonce: String) async -> [String: Any] {
        guard let entry, entry.nonce == nonce, entry.until > .now else { return ["state":"expired"] }
        self.entry = nil
        guard !busy else { return ["state":"busy"] }
        guard let t = take, !t.idea else { return ["state":"idle"] }
        guard t.conv == conv else { return ["state":"busy"] }
        close(t); let url = t.recorder.url
        defer { try? FileManager.default.removeItem(at: url) }
        await t.activity.end(nil, dismissalPolicy: .immediate)
        guard let ms = duration(url), let data = try? Data(contentsOf: url), !data.isEmpty else { return ["state":"empty"] }
        return ["state":"draft", "ms":ms, "audio":data.base64EncodedString()]
    }
    @objc private func interrupted(_ n: Notification) {
        guard (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue, let t = take else { return }
        if t.idea { Self.log.notice("System interrupted idea recording") }
        Task { await endTakeWithoutUserAction(id: t.id) }
    }
    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        let id = recorder.url.deletingPathExtension().lastPathComponent
        Task { @MainActor in
            if take?.id == id, take?.idea == true { Self.log.notice("Idea recording ended without an explicit stop (recorder success: \(flag))") }
            await endTakeWithoutUserAction(id: id)
        }
    }
}

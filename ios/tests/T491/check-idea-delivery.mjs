// Exercises the production phone recorder control flow with real files and a
// suspended/rejected upload. Only iOS system services and the HTTP edge are substituted.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const phone = readFileSync(new URL('../../DigitaqDev/T114PhoneVoice.swift', import.meta.url), 'utf8')
  .replace(/^import (DigitaqNativeKit|ActivityKit|AVFAudio|UIKit)\n/gm, '')
  .replace('FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]', 'fixtureRoot')
  .replace('FileManager.default.temporaryDirectory', 'fixtureRoot');
const retry = phone.includes('func retryPendingIdeas()') ? 'await relaunched.retryPendingIdeas()' : '';
const dir = mkdtempSync(join(tmpdir(), 't491-delivery-'));
try {
  const file = join(dir, 'main.swift');
  writeFileSync(file, String.raw`
import Foundation

let fixtureRoot = URL(fileURLWithPath: ProcessInfo.processInfo.environment["T491_TEST_ROOT"]!, isDirectory: true)
@MainActor final class UIApplication {
    static let shared = UIApplication()
    func beginBackgroundTask(withName: String, expirationHandler: () -> Void) -> UIBackgroundTaskIdentifier { .active }
    func endBackgroundTask(_ task: UIBackgroundTaskIdentifier) {}
}
enum UIBackgroundTaskIdentifier { case active, invalid }
enum ShellConfig { static let serverOrigin = URL(string: "https://fixture.invalid")! }

protocol AVAudioRecorderDelegate: AnyObject {}
let AVFormatIDKey = "format", AVSampleRateKey = "rate", AVNumberOfChannelsKey = "channels", AVEncoderBitRateKey = "bitrate"
let kAudioFormatMPEG4AAC = 1
final class AVAudioRecorder {
    @MainActor static var latest: AVAudioRecorder?
    let url: URL
    private(set) var requestedDuration: TimeInterval?
    weak var delegate: AVAudioRecorderDelegate?
    init(url: URL, settings: [String: Any]) throws { self.url = url }
    @MainActor func record(forDuration: TimeInterval) -> Bool {
        Self.latest = self
        requestedDuration = forDuration
        return (try? Data([4, 9, 1]).write(to: url)) != nil
    }
    func stop() {}
}
struct AVAudioPlayer {
    let duration: TimeInterval
    init(contentsOf: URL) throws { duration = try Data(contentsOf: contentsOf).count == 1 ? 0.1 : 1.0 }
}
struct AVAudioApplication {
    enum Permission { case undetermined, granted, denied }
    static let shared = Self()
    let recordPermission = Permission.granted
    static func requestRecordPermission() async -> Bool { true }
}
let AVAudioSessionInterruptionTypeKey = "type"
struct AVAudioSession {
    enum InterruptionType: UInt { case began }
    enum Category { case record, playAndRecord }
    enum Options { case notifyOthersOnDeactivation, mixWithOthers }
    static let interruptionNotification = Notification.Name("interruption")
    static func sharedInstance() -> Self { .init() }
    func setCategory(_ category: Category, options: Options? = nil) throws {}
    func setActive(_ active: Bool, options: Options? = nil) throws {}
}
enum T114VoiceAction { case toggle, send, cancel }
@MainActor enum T114VoiceHost {
    static var perform: ((T114VoiceAction, String?, Bool) async -> Bool)!
    static var openRecorder: (() -> Void)?
    static var openIdeaRecorder: (() async -> Void)?
    static var displayedID: String?
    static func display(until: Date?, id: String? = nil, idea: Bool = false) { displayedID = id }
}
struct T114RecordAttributes {
    enum Phase { case recording, sending, sent, cancelled, failed }
    struct State { let phase: Phase }
    let started: Date, recordingID: String, idea: Bool
}
struct Activity<T> {
    struct Content { let state: T114RecordAttributes.State, staleDate: Date? }
    enum Dismissal { case immediate, after(Date) }
    static var activities: [Self] { [] }
    static func request(attributes: T, content: Content) throws -> Self { .init() }
    func update(_ content: Content) async {}
    func end(_ content: Content?, dismissalPolicy: Dismissal) async {}
}
@MainActor struct PushCenter {
    static let shared = Self()
    func handleOpen(_ body: [String: String], via: String) {}
}
@MainActor enum BoardAPI {
    enum Reply { case success([String: Any]), offline }
    static var attempts: [(String, Data)] = []
    static var pending: CheckedContinuation<Bool, Never>?
    static var online = true
    static func get(_ path: String) async -> Reply { online ? .success(["conv": "fixture"]) : .offline }
    static func sendPhoneIdea(_ audio: Data, id: String) async -> Bool {
        attempts.append((id, audio))
        if attempts.count == 1 { return await withCheckedContinuation { pending = $0 } }
        return online
    }
    static func sendPhoneVoice(_ audio: Data, duration: Int, conv: String, id: String) async -> Bool {
        fatalError("An idea must not go to PM")
    }
}
` + phone + String.raw`

var ok = true
func check(_ name: String, _ condition: Bool) {
    FileHandle.standardError.write(Data("\(condition ? "PASS" : "FAIL") \(name)\n".utf8))
    ok = ok && condition
}
let voice = T114PhoneVoice.shared
voice.install()
_ = await T114VoiceHost.perform(.toggle, nil, true)
guard let first = T114VoiceHost.displayedID else { fatalError("fixture did not record") }
let stop = Task { await T114VoiceHost.perform(.send, first, true) }
for _ in 0..<100 {
    if BoardAPI.pending != nil { break }
    try await Task<Never, Never>.sleep(for: .milliseconds(10))
}
guard BoardAPI.pending != nil else { fatalError("stop did not reach the first upload") }
check("stop clears displayed recording before HTTP replies", T114VoiceHost.displayedID == nil)
BoardAPI.online = false
_ = await T114VoiceHost.perform(.toggle, nil, true)
let second = T114VoiceHost.displayedID
check("one tap starts the next take while offline and prior upload is unresolved", second != nil && second != first)
BoardAPI.pending?.resume(returning: false)
_ = await stop.value
BoardAPI.online = true
let pendingFile = fixtureRoot.appendingPathComponent("t491-pending/fixture.invalid/\(first).m4a")
let originalStillOnDisk = (try? Data(contentsOf: pendingFile)) == Data([4, 9, 1])
check("failed upload leaves the exact audio on disk", originalStillOnDisk)
if let second { _ = await T114VoiceHost.perform(.send, second, true) }
check("next take sends under its own ID", second != nil && BoardAPI.attempts.contains { $0.0 == second })
// Exercise recovery on a new recorder instance, as on a relaunch.
@MainActor func verifyRetry(_ first: String, _ file: URL, _ retained: Bool) async {
    let relaunched = T114PhoneVoice()
    relaunched.install()
    ` + retry + String.raw`
    var count = 0
    var lastBytes = Data()
    for attempt in BoardAPI.attempts {
        if attempt.0 == first {
            count += 1
            lastBytes = attempt.1
        }
    }
    let expected = Data([4, 9, 1] as [UInt8])
    check("retry submits exactly the original take ID and bytes", count == 2 && lastBytes == expected)
    let stillExists = FileManager.default.fileExists(atPath: file.path)
    check("acknowledged retry removes the local audio", retained && !stillExists)
}
await verifyRetry(first, pendingFile, originalStillOnDisk)

// Drive the real delegate and notification handlers without a mic or a 300-second wait.
@MainActor func verifyNonExplicitEnd(_ name: String, end: (T114PhoneVoice, AVAudioRecorder) -> Void) async {
    let voice = T114PhoneVoice()
    voice.install()
    BoardAPI.online = false
    _ = await T114VoiceHost.perform(.toggle, nil, true)
    guard let id = T114VoiceHost.displayedID, let recorder = AVAudioRecorder.latest else { fatalError("fixture did not record") }
    end(voice, recorder)
    for _ in 0..<100 {
        if !voice.hasTake { break }
        try? await Task<Never, Never>.sleep(for: .milliseconds(10))
    }
    let file = fixtureRoot.appendingPathComponent("t491-pending/fixture.invalid/\(id).m4a")
    let expected = Data([4, 9, 1] as [UInt8])
    let retained = (try? Data(contentsOf: file)) == expected
    check("\(name): rejected upload leaves original audio queued", retained && voice.ideaRecorderNotice == .pending)
    BoardAPI.online = true
    let relaunched = T114PhoneVoice()
    await relaunched.retryPendingIdeas()
    let attempts = BoardAPI.attempts.filter { $0.0 == id }
    check("\(name): retry uses the same take ID and audio", attempts.map { $0.1 } == [expected, expected])
    check("\(name): only the acknowledged retry removes the file", retained && !FileManager.default.fileExists(atPath: file.path))

    _ = await T114VoiceHost.perform(.toggle, nil, false)
    guard let pmID = T114VoiceHost.displayedID, let pmRecorder = AVAudioRecorder.latest else { fatalError("fixture did not record PM audio") }
    end(voice, pmRecorder)
    for _ in 0..<100 {
        if !FileManager.default.fileExists(atPath: pmRecorder.url.path) { break }
        try? await Task<Never, Never>.sleep(for: .milliseconds(10))
    }
    check("\(name): PM still cancels without sending", !voice.hasTake && !FileManager.default.fileExists(atPath: pmRecorder.url.path) && !BoardAPI.attempts.contains { $0.0 == pmID })

    _ = await T114VoiceHost.perform(.toggle, nil, true)
    guard let short = T114VoiceHost.displayedID, let shortRecorder = AVAudioRecorder.latest else { fatalError("fixture did not record short audio") }
    try! Data([4]).write(to: shortRecorder.url)
    end(voice, shortRecorder)
    for _ in 0..<100 {
        if !voice.hasTake { break }
        try? await Task<Never, Never>.sleep(for: .milliseconds(10))
    }
    let shortFile = file.deletingLastPathComponent().appendingPathComponent("\(short).m4a")
    check("\(name): too-short audio reports notSaved without queuing", voice.ideaRecorderNotice == .notSaved && !FileManager.default.fileExists(atPath: shortFile.path) && !BoardAPI.attempts.contains { $0.0 == short })
}
await verifyNonExplicitEnd("300-second limit") { voice, recorder in
    precondition(recorder.requestedDuration == 300)
    voice.audioRecorderDidFinishRecording(recorder, successfully: true)
}
await verifyNonExplicitEnd("system interruption") { _, _ in
    NotificationCenter.default.post(name: AVAudioSession.interruptionNotification, object: nil,
                                    userInfo: [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.began.rawValue])
}
exit(ok ? 0 : 1)
`);
  const binary = join(dir, 'regression');
  const compile = spawnSync('swiftc', [file, '-o', binary], { stdio: 'inherit', timeout: 45000 });
  if (compile.error) throw compile.error;
  if (compile.status !== 0) process.exit(compile.status ?? 1);
  const result = spawnSync(binary, [], { stdio: 'inherit', timeout: 10000, env: { ...process.env, T491_TEST_ROOT: dir } });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

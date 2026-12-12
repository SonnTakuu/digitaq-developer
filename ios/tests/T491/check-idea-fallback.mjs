// Exercise the actual intent body with iOS-only entry points substituted.
// Device acceptance separately verifies the OS prompt, recording and delivery.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = readFileSync(new URL('../../DigitaqDevWidgets/T114Control.swift', import.meta.url), 'utf8');
const phone = readFileSync(new URL('../../DigitaqDev/T114PhoneVoice.swift', import.meta.url), 'utf8');
const host = source.split('enum T114VoiceHost {')[1].split('    static let kind')[0];
const intent = source.split('struct T114RecordIntent:')[1].split('struct T114FinishIntent:')[0];
const method = intent.slice(intent.indexOf('    @MainActor func perform()')).replace('-> some IntentResult', '-> IntentResult').trimEnd();
const fallback = phone.match(/    private func openIdeaRecorder\(\) async \{[\s\S]*?\n    }/)?.[0]
  ?.replace('private func', 'func');
const install = phone.match(/^        T114VoiceHost\.openIdeaRecorder = .*$/m)?.[0] ?? '';
const dir = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), '.t491-intent-'));
try {
  const file = join(dir, 'probe.swift');
  writeFileSync(file, `
import Foundation

enum T114VoiceAction { case toggle, send, cancel }
enum IdeaControlError: Error { case microphoneDenied, unavailable }
enum T114VoiceHost { ${host} }
struct T114RecordIntent {
    let recordingID: String?
    let idea: Bool
    @MainActor func continueInForeground(alwaysConfirm: Bool) async throws {
        precondition(!alwaysConfirm)
        Probe.events.append("foreground")
    }
${method}

struct IntentResult { static func result() -> Self { .init() } }
@MainActor enum Probe {
    static var events: [String] = []
    static var allow = false
}
@MainActor struct AVAudioApplication {
    enum Permission { case undetermined, denied, granted }
    static var shared = Self()
    var recordPermission = Permission.undetermined
    static func requestRecordPermission() async -> Bool {
        Probe.events.append("request microphone")
        shared.recordPermission = Probe.allow ? .granted : .denied
        return Probe.allow
    }
}
@MainActor final class Phone {
    enum Notice { case micDenied, unavailable, recording }
    var ideaRecorderNotice: Notice? {
        didSet { if let ideaRecorderNotice { Probe.events.append(String(describing: ideaRecorderNotice)) } }
    }
    var openingIdeaRecorder = false
    struct Take { let idea: Bool }
    var take: Take?
    func run(_ action: T114VoiceAction, id: String?, idea: Bool) async -> Bool {
        precondition(AVAudioApplication.shared.recordPermission == .granted && action == .toggle && id == nil && idea)
        Probe.events.append("record idea")
        take = Take(idea: true)
        return true
    }
    func install() {
        T114VoiceHost.openRecorder = { Probe.events.append("pm") }
${install}
    }
${fallback ?? ''}
}
@MainActor func check(_ name: String, idea: Bool, id: String? = nil, accepted: Bool, expected: [String]) async throws -> Bool {
    Probe.events = []
    let phone = Phone()
    phone.install()
    T114VoiceHost.perform = { action, take, target in
        precondition(take == id && target == idea)
        Probe.events.append(action == .toggle ? "toggle" : "stop")
        return accepted
    }
    do { _ = try await T114RecordIntent(recordingID: id, idea: idea).perform() }
    catch IdeaControlError.microphoneDenied { Probe.events.append("denied error") }
    catch IdeaControlError.unavailable { Probe.events.append("start error") }
    withExtendedLifetime(phone) {}
    let ok = Probe.events == expected
    print("\\(ok ? "PASS" : "FAIL") \\(name): \\(Probe.events) (expected \\(expected))")
    return ok
}
var ok = true
Probe.allow = true
ok = try await check("fresh → allow → starts an idea without an in-app stop notice", idea: true, accepted: false, expected: ["toggle", "foreground", "request microphone", "record idea"]) && ok
AVAudioApplication.shared.recordPermission = .undetermined
Probe.allow = false
ok = try await check("fresh → deny → no recorder or PM draft", idea: true, accepted: false, expected: ["toggle", "foreground", "request microphone", "micDenied"]) && ok
ok = try await check("determined denied → error without foregrounding again", idea: true, accepted: false, expected: ["toggle", "denied error"]) && ok
ok = try await check("PM fallback", idea: false, accepted: false, expected: ["toggle", "foreground", "pm"]) && ok
AVAudioApplication.shared.recordPermission = .granted
ok = try await check("already authorized idea start", idea: true, accepted: true, expected: ["toggle"]) && ok
ok = try await check("authorized start failure → error, not a foreground recorder", idea: true, accepted: false, expected: ["toggle", "start error"]) && ok
ok = try await check("idea stop", idea: true, id: "current", accepted: true, expected: ["stop"]) && ok
ok = try await check("idea stop never requests microphone authorization", idea: true, id: "current", accepted: false, expected: ["stop", "start error"]) && ok
exit(ok ? 0 : 1)
`);
  const result = spawnSync('swift', [file], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

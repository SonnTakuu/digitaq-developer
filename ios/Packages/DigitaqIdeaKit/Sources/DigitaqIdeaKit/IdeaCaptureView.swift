import SwiftUI

/// The "记灵感" sheet (T-275 prototype step 3): it records at once (same feel as T-114 "对 PM 说": one tap on
/// the red key stops), turns the voice into text when the server is reachable, lets him edit it and pick a project
/// (none picked by default), then keeps it. Offline the recording waits on this iPhone and is sent later.
@MainActor public final class IdeaCaptureModel: ObservableObject {
    public enum Phase: Equatable { case recording, transcribing, edit }
    public enum Outcome: Sendable { case saved, queued(Int), cancelled }

    @Published public var phase: Phase
    @Published public var text = ""
    @Published public var project: String?
    @Published public var projects: [IdeaProject]
    @Published var levels = [Double](repeating: 0, count: 34)
    @Published var elapsed: TimeInterval = 0
    @Published var note: String?
    @Published var pending: Int
    @Published var busy = false

    let appName: String
    let uploader: IdeaUploader
    var store: IdeaStore { uploader.store }
    private let recorder = IdeaRecorder()
    private var audio: (Data, Int)?
    var hasAudio: Bool { audio != nil }
    private var timer: Timer?
    public var onDone: ((Outcome) -> Void)?

    /// `record: false` opens straight at the text (for typing).
    public init(appName: String, uploader: IdeaUploader, record: Bool = true) {
        self.appName = appName; self.uploader = uploader
        phase = record ? .recording : .edit
        projects = uploader.store.projects
        pending = uploader.store.count
    }

    func appear() {
        Task { if case .ok(let list) = await uploader.backend.projects() { store.projects = list; projects = list } }
        if phase == .recording { record() }
    }
    /// Start (or, from the text view, switch to) recording.
    func record() {
        phase = .recording; note = nil; elapsed = 0; levels = .init(repeating: 0, count: 34)
        Task { [weak self] in
            let ok = await IdeaRecorder.permission()
            guard let self else { return }
            guard ok else { phase = .edit; note = IdeaWords.micDenied; return }
            recorder.onEnd = { [weak self] in self?.stop() }
            guard recorder.start() else { phase = .edit; note = IdeaWords.micDenied; return }
            timer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.tick() }
            }
        }
    }
    private func tick() {
        guard phase == .recording else { return }
        elapsed = recorder.started.map { Date.now.timeIntervalSince($0) } ?? 0
        levels.removeFirst(); levels.append(recorder.level())
    }

    func stop() {
        guard phase == .recording else { return }
        timer?.invalidate(); timer = nil
        guard let take = recorder.finish() else { phase = .edit; note = IdeaWords.tooShort; return }
        audio = take
        phase = .transcribing
        Task {
            switch await uploader.backend.transcribe(take.0, clientId: IdeaDraft.newId()) {
            case .ok(let words):
                let said = words.trimmingCharacters(in: .whitespacesAndNewlines)
                text = [text.trimmingCharacters(in: .whitespacesAndNewlines), said].filter { !$0.isEmpty }.joined(separator: "\n"); audio = nil
            case .retry(let why):
                note = why == "offline" ? IdeaWords.audioKept : IdeaWords.sttLater
            }
            phase = .edit
        }
    }

    func cancel() {
        timer?.invalidate(); timer = nil
        recorder.cancel(); audio = nil
        onDone?(.cancelled)
    }

    func save() {
        guard !busy else { return }
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty || audio != nil else { note = IdeaWords.nothing; return }
        busy = true
        var d = IdeaDraft(text: words, project: project, source: "app")
        d.durationMs = audio?.1
        do { d = try store.add(d, audio: audio?.0) } catch { busy = false; note = error.localizedDescription; return }
        audio = nil
        Task {
            let sent = await uploader.sendNow(d.id, seconds: 6)
            busy = false
            onDone?(sent ? .saved : .queued(store.count))
        }
    }
}

public struct IdeaCaptureView: View {
    @ObservedObject var m: IdeaCaptureModel
    @FocusState private var typing: Bool
    public init(model: IdeaCaptureModel) { m = model }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            switch m.phase {
            case .recording: recordRow
            case .transcribing: HStack(spacing: 10) { ProgressView(); Text(IdeaWords.transcribing).foregroundStyle(.secondary) }
                .frame(maxWidth: .infinity, minHeight: 68).background(block)
            case .edit: editor
            }
            if let note = m.note { Text(note).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            if m.phase != .recording { projectPicker }
            if m.pending > 0 { Label(IdeaWords.pending(m.pending), systemImage: "icloud.and.arrow.up").font(.footnote).foregroundStyle(.secondary) }
            Spacer(minLength: 0)
            if m.phase != .recording { footer }
        }
        .padding(16)
        .onAppear { m.appear() }
        .onChange(of: m.phase) { _, p in if p == .edit, m.text.isEmpty, m.note == nil { typing = true } }
    }

    private var block: some ShapeStyle { Color.primary.opacity(0.07) }
    private var blockShape: RoundedRectangle { RoundedRectangle(cornerRadius: KitRadius.sheet - 16, style: .continuous) }   // Kit --r-sheet − inset 16 (concentric)

    private var header: some View {
        HStack(spacing: 10) {
            Image(systemName: "lightbulb.fill").font(.system(size: 17, weight: .semibold)).foregroundStyle(.yellow)
                .frame(width: 32, height: 32).background(Circle().fill(Color.primary.opacity(0.07)))
            Text(IdeaWords.title(m.appName)).font(.headline).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Button(action: m.cancel) { Image(systemName: "xmark").font(.system(size: 15, weight: .semibold)).frame(width: 36, height: 36) }
                .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel(IdeaWords.close)
        }
    }

    private var recordRow: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                HStack(alignment: .center, spacing: 3) {
                    ForEach(m.levels.indices, id: \.self) { i in
                        Capsule().fill(KitColor.redInk).frame(width: 3, height: 5 + 24 * m.levels[i])
                    }
                }.frame(maxWidth: .infinity, minHeight: 30, alignment: .trailing).clipped()
                    .animation(.linear(duration: 0.12), value: m.levels)
                Text(String(format: "%d:%02d", Int(m.elapsed) / 60, Int(m.elapsed) % 60))
                    .font(.system(size: 15, weight: .semibold)).monospacedDigit().frame(width: 44, alignment: .trailing)
                Button(action: m.stop) {
                    RoundedRectangle(cornerRadius: 3).fill(.white).frame(width: 14, height: 14)
                        .frame(width: 44, height: 44).background(Circle().fill(KitColor.redInk))
                }.buttonStyle(.plain).accessibilityLabel(IdeaWords.stop)
            }
            .padding(.horizontal, 14).padding(.vertical, 12).background(block, in: blockShape)
            Text(IdeaWords.recordHint).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private var editor: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(IdeaWords.placeholder, text: $m.text, axis: .vertical)
                .lineLimit(2...6).focused($typing)
                .padding(.horizontal, 13).padding(.vertical, 11)
                .background(block, in: blockShape)
                .accessibilityLabel(IdeaWords.content)
            if !m.hasAudio {
                // Same as the chat bar: the microphone sits at the end of the text; one tap records (T-114 feel).
                Button { typing = false; m.record() } label: { Image(systemName: "mic.fill").font(.system(size: 17, weight: .semibold)).frame(width: 44, height: 44) }
                    .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel(IdeaWords.record)
            }
        }
    }

    private var projectPicker: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(IdeaWords.project).font(.footnote).foregroundStyle(.secondary).padding(.horizontal, 4)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(m.projects) { p in
                        let on = m.project == p.id
                        Button { m.project = on ? nil : p.id } label: {
                            Text(p.name).font(.system(size: 14, weight: .semibold)).lineLimit(1).padding(.horizontal, 13).frame(height: 36)
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(on ? Color.white : Color.primary)
                        .background(Capsule().fill(on ? KitColor.accentFill : Color.primary.opacity(0.07)))
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }
        }
    }

    private var footer: some View {
        HStack(spacing: 10) {
            Button(IdeaWords.cancel, action: m.cancel).font(.system(size: 16, weight: .semibold))
                .padding(.horizontal, 18).frame(height: 48).buttonStyle(.glass).buttonBorderShape(.capsule)
            Button(action: m.save) {
                HStack(spacing: 6) { if m.busy { ProgressView().tint(.white) } else { Image(systemName: "checkmark") }; Text(IdeaWords.save) }
                    .font(.system(size: 16, weight: .semibold)).frame(maxWidth: .infinity, minHeight: 48)
            }.buttonStyle(.glassProminent).buttonBorderShape(.capsule).tint(KitColor.accentFill).disabled(m.busy || m.phase == .transcribing)
        }
    }
}

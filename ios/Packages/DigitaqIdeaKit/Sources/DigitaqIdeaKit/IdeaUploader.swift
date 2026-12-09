import Foundation
import Network

public enum IdeaResult<T: Sendable>: Sendable {
    case ok(T)
    /// No network, not signed in, the server is restarting: keep it and try again later.
    case retry(String)
}

/// What each app's server does with an idea. Developer: POST /api/collab/ideas; Sora: its own ideas endpoint.
public protocol IdeaBackend: Sendable {
    /// Turn a recording into text (the server's transcription service).
    func transcribe(_ audio: Data, clientId: String) async -> IdeaResult<String>
    /// Make the idea; returns its id. `clientId` makes a repeat after a lost reply a no-op.
    func create(text: String, project: String?, clientId: String) async -> IdeaResult<String>
    /// Hand a picture over together with the idea it belongs to.
    func attachImage(_ jpeg: Data, ideaId: String, clientId: String) async -> IdeaResult<Void>
    func projects() async -> IdeaResult<[IdeaProject]>
}

/// Sends what is waiting, one at a time, and keeps whatever did not go through. Every process of the app
/// (app, share extension, intents) may run one; the server's clientId keeps a double send to a single idea.
public actor IdeaUploader {
    public nonisolated let store: IdeaStore
    public nonisolated let backend: IdeaBackend
    private var running: Task<Int, Never>?
    public init(store: IdeaStore, backend: IdeaBackend) { self.store = store; self.backend = backend }

    /// Try everything once; returns how many are still waiting.
    @discardableResult
    public func flush() async -> Int {
        if let running { return await running.value }
        let task = Task { await self.pass() }
        running = task
        let left = await task.value
        running = nil
        return left
    }

    private func pass() async -> Int {
        for var d in store.all() {
            if await send(&d) { store.remove(d) } else { d.tries += 1; try? store.save(d); break }   // offline: the rest waits too
        }
        return store.count
    }

    /// One draft, step by step; progress is saved so a later try continues where this one stopped.
    func send(_ d: inout IdeaDraft) async -> Bool {
        if let audio = d.audio {
            if let bytes = store.data(audio) {
                switch await backend.transcribe(bytes, clientId: d.id) {
                case .ok(let words):
                    let said = words.trimmingCharacters(in: .whitespacesAndNewlines)
                    d.text = [d.text.trimmingCharacters(in: .whitespacesAndNewlines), said].filter { !$0.isEmpty }.joined(separator: "\n")
                case .retry: return false
                }
            }
            if let root = store.root { try? FileManager.default.removeItem(at: root.appendingPathComponent(audio)) }
            d.audio = nil; try? store.save(d)
        }
        if d.ideaId == nil {
            let text = d.serverText
            guard !text.isEmpty else { return true }   // an empty recording: nothing to keep
            switch await backend.create(text: text, project: d.project, clientId: d.id) {
            case .ok(let id): d.ideaId = id; try? store.save(d)
            case .retry: return false
            }
        }
        if let image = d.image, let id = d.ideaId, let bytes = store.data(image) {
            switch await backend.attachImage(bytes, ideaId: id, clientId: d.id + "-p") {
            case .ok: break
            case .retry: return false
            }
        }
        return true
    }

    /// Wait (up to `seconds`) until one draft has left the list. For the share panel and the text shortcut,
    /// which want to say "saved" rather than "waiting" when the network is there.
    public func sendNow(_ id: String, seconds: Double) async -> Bool {
        let deadline = Date.now.addingTimeInterval(seconds)
        let work = Task { await self.flush() }
        while Date.now < deadline {
            if !store.all().contains(where: { $0.id == id }) { work.cancel(); return true }
            try? await Task.sleep(for: .milliseconds(150))
        }
        return !store.all().contains(where: { $0.id == id })
    }

    // MARK: automatic retry

    private var monitor: NWPathMonitor?
    /// Upload as soon as the network comes back (and right now).
    public func watchNetwork(onChange: @escaping @Sendable (Int) -> Void) {
        guard monitor == nil else { return }
        let m = NWPathMonitor()
        m.pathUpdateHandler = { path in
            guard path.status == .satisfied else { return }
            Task { let n = await self.flush(); onChange(n) }
        }
        m.start(queue: DispatchQueue(label: "idea.network"))
        monitor = m
    }
}

import Foundation

/// One idea that is on this iPhone and not on the server yet. Its id doubles as the server's clientId,
/// so sending it again after a lost reply never makes a second idea.
public struct IdeaDraft: Codable, Identifiable, Sendable, Equatable {
    public var id: String
    public var text: String
    public var url: String?
    public var project: String?
    /// File names inside the queue folder.
    public var image: String?
    public var audio: String?
    public var durationMs: Int?
    public var source: String
    public var created: Date
    /// Progress kept across tries: the idea made on the server (an image is attached to it afterwards).
    public var ideaId: String?
    public var tries: Int

    public init(text: String, url: String? = nil, project: String? = nil, source: String, id: String = IdeaDraft.newId()) {
        self.id = id; self.text = text; self.url = url; self.project = project; self.source = source
        self.created = .now; self.tries = 0
    }
    public static func newId() -> String { "idea-" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(24) }

    /// What the server gets as the idea's words.
    public var serverText: String {
        var parts: [String] = []
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { parts.append(t) }
        if let url, !t.contains(url) { parts.append(url) }
        if parts.isEmpty, image != nil { parts.append(IdeaWords.photo) }
        return String(parts.joined(separator: "\n").prefix(2000))
    }
}

public struct IdeaProject: Codable, Identifiable, Sendable, Equatable, Hashable {
    public var id: String
    public var name: String
    public init(id: String, name: String) { self.id = id; self.name = name }
}

/// The queue lives in the App Group folder, so the app, its share extension and its intents all see the same list.
public struct IdeaStore: Sendable {
    public let group: String
    /// The App Group both apps (Developer and Sora) carry, for the settings they share ("改一处两边一起变").
    public static let sharedGroup = "group.life.digitaq.ideas"
    let shared: String?
    let fixedRoot: URL?
    /// `group`: this app's own App Group (queue, project list). `shared`: the group both apps carry; the lock screen
    /// choice lives there when this build is entitled to it, otherwise in `group`.
    public init(group: String, shared: String? = IdeaStore.sharedGroup) { self.group = group; self.shared = shared; fixedRoot = nil }
    /// Tests: a plain folder instead of the App Group container.
    init(group: String, root: URL?, shared: String? = nil) { self.group = group; self.shared = shared; fixedRoot = root }

    public static let changed = "life.digitaq.idea.pending.changed"

    var root: URL? {
        fixedRoot ?? FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("ideas-pending", isDirectory: true)
    }
    var defaults: UserDefaults? { UserDefaults(suiteName: group) }
    /// The shared group's settings, only if this process really has that group (else its writes would stay private).
    var sharedDefaults: UserDefaults? {
        guard let shared, FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: shared) != nil else { return defaults }
        return UserDefaults(suiteName: shared)
    }

    private func folder() throws -> URL {
        guard let root else { throw CocoaError(.fileNoSuchFile) }
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }

    public func all() -> [IdeaDraft] {
        guard let root, let names = try? FileManager.default.contentsOfDirectory(atPath: root.path) else { return [] }
        let dec = JSONDecoder()
        return names.filter { $0.hasSuffix(".json") }
            .compactMap { try? dec.decode(IdeaDraft.self, from: Data(contentsOf: root.appendingPathComponent($0))) }
            .sorted { $0.created < $1.created }
    }
    public var count: Int { all().count }

    /// Keep a draft (and its attachment bytes) on this iPhone. Written atomically, so a killed extension leaves either all or nothing.
    @discardableResult
    public func add(_ draft: IdeaDraft, image: Data? = nil, audio: Data? = nil, audioExt: String = "m4a") throws -> IdeaDraft {
        let dir = try folder()
        var d = draft
        if let image { let n = d.id + ".jpg"; try image.write(to: dir.appendingPathComponent(n), options: .atomic); d.image = n }
        if let audio { let n = d.id + "." + audioExt; try audio.write(to: dir.appendingPathComponent(n), options: .atomic); d.audio = n }
        try save(d)
        return d
    }
    public func save(_ d: IdeaDraft) throws {
        let dir = try folder()
        try JSONEncoder().encode(d).write(to: dir.appendingPathComponent(d.id + ".json"), options: .atomic)
        Self.post()
    }
    public func data(_ name: String?) -> Data? {
        guard let name, let root else { return nil }
        return try? Data(contentsOf: root.appendingPathComponent(name))
    }
    public func remove(_ d: IdeaDraft) {
        guard let root else { return }
        for n in [d.id + ".json", d.image, d.audio].compactMap({ $0 }) { try? FileManager.default.removeItem(at: root.appendingPathComponent(n)) }
        Self.post()
    }

    // MARK: small shared settings

    /// The projects last read from the server, so the capture sheet can offer them offline.
    public var projects: [IdeaProject] {
        get { (defaults?.data(forKey: "idea.projects")).flatMap { try? JSONDecoder().decode([IdeaProject].self, from: $0) } ?? [] }
        nonmutating set { defaults?.set(try? JSONEncoder().encode(newValue), forKey: "idea.projects") }
    }

    /// Tell the other processes of this app (app ↔ share extension) that the list changed.
    static func post() {
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(changed as CFString), nil, nil, true)
    }
}

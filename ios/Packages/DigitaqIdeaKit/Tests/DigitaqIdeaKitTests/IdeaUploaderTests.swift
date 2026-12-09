import XCTest
@testable import DigitaqIdeaKit

/// A stand-in server: `online` switches the network; every call is recorded.
final class FakeBackend: IdeaBackend, @unchecked Sendable {
    var online = false
    var created: [(String, String?, String)] = []
    var images: [(String, String)] = []
    func transcribe(_ audio: Data, clientId: String) async -> IdeaResult<String> { online ? .ok("录音转成的字") : .retry("offline") }
    func create(text: String, project: String?, clientId: String) async -> IdeaResult<String> {
        guard online else { return .retry("offline") }
        if let i = created.firstIndex(where: { $0.2 == clientId }) { return .ok("I-\(i + 1)") }   // same clientId → same idea
        created.append((text, project, clientId)); return .ok("I-\(created.count)")
    }
    func attachImage(_ jpeg: Data, ideaId: String, clientId: String) async -> IdeaResult<Void> {
        guard online else { return .retry("offline") }
        images.append((ideaId, clientId)); return .ok(())
    }
    func projects() async -> IdeaResult<[IdeaProject]> { online ? .ok([IdeaProject(id: "p1", name: "Example")]) : .retry("offline") }
}

final class IdeaUploaderTests: XCTestCase {
    // Simulator / macOS test runs have no App Group container: use a temp folder through a group name the store can't resolve,
    // so these tests exercise the logic through a store subclass-free path: IdeaStore with an explicit root.
    func testOfflineKeepsThenUploadsOnce() async throws {
        let store = TestStore.make()
        let be = FakeBackend()
        let up = IdeaUploader(store: store, backend: be)
        let d = try store.add(IdeaDraft(text: "断网时记的一句", project: nil, source: "app"))
        let left = await up.flush()
        XCTAssertEqual(left, 1)
        XCTAssertEqual(store.all().first?.tries, 1)
        be.online = true
        let left2 = await up.flush()
        XCTAssertEqual(left2, 0)
        XCTAssertEqual(be.created.map(\.0), ["断网时记的一句"])
        XCTAssertEqual(be.created.first?.2, d.id)
        XCTAssertNil(be.created.first?.1, "project stays unpicked unless he picks one")
    }

    /// 入队 → 计数 → 上传成功后出队（复核第 6 项）。
    func testEnqueueCountThenDequeueOnSuccess() async throws {
        let store = TestStore.make()
        let be = FakeBackend()
        let up = IdeaUploader(store: store, backend: be)
        XCTAssertEqual(store.count, 0)
        let a = try store.add(IdeaDraft(text: "第一条", source: "shortcut"))
        XCTAssertEqual(store.count, 1)
        let b = try store.add(IdeaDraft(text: "第二条", source: "share"))
        XCTAssertEqual(store.count, 2)
        XCTAssertEqual(store.all().map(\.id), [a.id, b.id], "kept in the order they were noted")
        let stillOffline = await up.flush()
        XCTAssertEqual(stillOffline, 2, "nothing leaves the queue while the server is unreachable")
        be.online = true
        let left = await up.flush()
        XCTAssertEqual(left, 0)
        XCTAssertEqual(store.count, 0)
        XCTAssertTrue(store.all().isEmpty)
        XCTAssertEqual(be.created.map(\.0), ["第一条", "第二条"])
        let again = await up.flush()
        XCTAssertEqual(again, 0)
        XCTAssertEqual(be.created.count, 2, "a dequeued idea is not sent twice")
    }

    func testAudioIsTranscribedThenCreated() async throws {
        let store = TestStore.make()
        let be = FakeBackend()
        let up = IdeaUploader(store: store, backend: be)
        try store.add(IdeaDraft(text: "", project: "p1", source: "app"), audio: Data([1, 2, 3]))
        _ = await up.flush()
        XCTAssertEqual(store.count, 1)
        be.online = true
        _ = await up.flush()
        XCTAssertEqual(store.count, 0)
        XCTAssertEqual(be.created.first?.0, "录音转成的字")
        XCTAssertEqual(be.created.first?.1, "p1")
    }

    func testSharedPageAndPicture() async throws {
        let store = TestStore.make()
        let be = FakeBackend(); be.online = true
        let up = IdeaUploader(store: store, backend: be)
        try store.add(IdeaDraft(text: "Example Domain", url: "https://example.com/", source: "share"))
        try store.add(IdeaDraft(text: "", source: "share"), image: Data([0xFF, 0xD8]))
        _ = await up.flush()
        XCTAssertEqual(be.created.map(\.0), ["Example Domain\nhttps://example.com/", "［照片］"].map { $0.replacingOccurrences(of: "［照片］", with: IdeaWords.photo) })
        XCTAssertEqual(be.images.count, 1)
        XCTAssertEqual(store.count, 0)
    }
}

enum TestStore {
    static func make() -> IdeaStore {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("idea-test-\(UUID().uuidString)", isDirectory: true)
        return IdeaStore(group: "test." + UUID().uuidString, root: dir)
    }
}

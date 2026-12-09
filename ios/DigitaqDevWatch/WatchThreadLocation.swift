import Foundation

/// Mirrors llAvail and the live-location wire contract. No coordinates are persisted.
struct ThreadLocationAPI {
    let conv: String
    let request: (String, String, [String: Any]?) async throws -> Data
    private var thread: String { "/api/chat/conversations/\(conv)" }
    private var path: String { thread + "/live-location" }

    func available() async throws -> Bool {
        guard !conv.isEmpty, conv.utf8.count <= 128, conv.utf8.allSatisfy({ (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95 }) else { return false }
        struct Config: Decodable {
            struct Chat: Decodable {
                struct MapConfig: Decodable {
                    enum Keys: CodingKey {}
                    init(from decoder: Decoder) throws { _ = try decoder.container(keyedBy: Keys.self) }
                }
                let liveLocation: Bool?; let liveLocationMap: MapConfig?
            }
            let chat: Chat?
        }
        let cfg = try JSONDecoder().decode(Config.self, from: await request("/api/config", "GET", nil))
        guard cfg.chat?.liveLocation == true, cfg.chat?.liveLocationMap != nil else { return false }
        struct Detail: Decodable {
            struct Thread: Decodable { struct Can: Decodable { let send: Bool }; let can: Can; let id: String?; let type: String; let virtual: Bool? }
            let conversation: Thread
        }
        let v = try JSONDecoder().decode(Detail.self, from: await request(thread, "GET", nil)).conversation
        return v.id == conv && ["dm", "group"].contains(v.type) && v.virtual != true && v.can.send
    }

    struct Pin: Identifiable { let id, name: String; let latitude, longitude: Double }
    struct Snapshot { let sharing: Bool; let count: Int; let pins: [Pin] }
    func snapshot() async throws -> Snapshot {
        struct Reply: Decodable {
            struct Item: Decodable {
                struct Point: Decodable { let latitude, longitude: Double }
                struct User: Decodable { let displayName, username: String? }
                let id, conversationId: String; let location: Point?; let user: User
            }
            let sharing, locked: Bool; let count: Int; let items: [Item]
        }
        let r = try JSONDecoder().decode(Reply.self, from: await request(path, "GET", nil))
        let pins: [Pin] = !r.sharing || r.locked ? [] : r.items.compactMap { item in
            guard item.conversationId == conv, let p = item.location, (-90...90).contains(p.latitude), (-180...180).contains(p.longitude) else { return nil }
            return Pin(id: item.id, name: item.user.displayName ?? item.user.username ?? "", latitude: p.latitude, longitude: p.longitude)
        }
        return Snapshot(sharing: r.sharing, count: r.count, pins: pins)
    }
    func start(_ point: [String: Double]) async throws { _ = try await request(path, "POST", ["location": point]) }
    func update(_ point: [String: Double]) async throws { _ = try await request(path + "/me", "PUT", point) }
    func stop() async throws { _ = try await request(path + "/me", "DELETE", nil) }
}

#if os(watchOS)
import SwiftUI
import CoreLocation
import MapKit

private let locationTitle = Words.t("实时位置", "リアルタイム位置情報", "Live location")
private func locationAPI(_ conv: String, _ login: WatchBoard.Login) -> ThreadLocationAPI {
    ThreadLocationAPI(conv: conv) { path, method, body in
        let data = try await ChatBytes.request(path, method: method, body: body, expectedLogin: login)
        guard WatchBoard.savedLogin() == login else { throw URLError(.userAuthenticationRequired) }; return data
    }
}

/// Insert in the conversation details. A feature-off server renders no row and receives no location request.
struct WatchThreadLocation: View {
    let conv: String
    @Environment(\.scenePhase) private var phase
    @State private var eligible: WatchBoard.Login?
    @State private var presented = false
    var body: some View {
        VStack(spacing: 0) {
            if eligible != nil { Button { presented = true } label: { Label(locationTitle, systemImage: "location") } }
        }
        .task(id: "\(conv):\(phase == .active)") {
            guard phase == .active else { return }
            guard let login = WatchBoard.savedLogin() else { eligible = nil; return }
            let allowed = (try? await locationAPI(conv, login).available()) == true
            if !Task.isCancelled { eligible = allowed ? login : nil }
        }
        .sheet(isPresented: $presented) { if let eligible { LocationPanel(conv: conv, login: eligible).id(conv) } }
    }
}

@MainActor private final class ForegroundFix: NSObject, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var fix: CLLocation?
    private var failure: Error?
    override init() { super.init(); manager.delegate = self; manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters }
    func begin() {
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        else if authorized { manager.startUpdatingLocation() }
    }
    private var authorized: Bool { [.authorizedAlways, .authorizedWhenInUse].contains(manager.authorizationStatus) }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) { if authorized { manager.startUpdatingLocation() } else { fix = nil } }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) { fix = locations.last; failure = nil }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) { if (error as? CLError)?.code != .locationUnknown { failure = error } }
    func point() throws -> [String: Double]? {
        if [.denied, .restricted].contains(manager.authorizationStatus) { throw CLError(.denied) }
        if let failure { throw failure }
        guard authorized, let fix, abs(fix.timestamp.timeIntervalSinceNow) <= 15, fix.horizontalAccuracy >= 0, CLLocationCoordinate2DIsValid(fix.coordinate) else { return nil }
        return ["latitude": fix.coordinate.latitude, "longitude": fix.coordinate.longitude, "accuracy": min(100000, fix.horizontalAccuracy.rounded())]
    }
    func end() { manager.delegate = nil; manager.stopUpdatingLocation(); fix = nil }
}

private struct LocationPanel: View {
    let conv: String, login: WatchBoard.Login
    @Environment(\.scenePhase) private var phase
    @State private var state: ThreadLocationAPI.Snapshot?
    @State private var error: String?
    @State private var command = Command.inspect
    @State private var attempt = UUID()
    @State private var confirming = false
    private enum Command { case inspect, start, stop }
    private func run(_ next: Command) { state = nil; error = nil; command = next; attempt = UUID() }
    var body: some View {
        ScrollView { VStack {
            Text(locationTitle).font(.headline)
            if phase == .active, WatchBoard.savedLogin() == login, let state {
                Text(Words.t("\(state.count) 人共享中", "\(state.count)人が共有中", "\(state.count) sharing"))
                if !state.pins.isEmpty {
                    Map { ForEach(state.pins) { Marker($0.name, coordinate: .init(latitude: $0.latitude, longitude: $0.longitude)) } }.frame(height: 125)
                    ForEach(state.pins) { Text($0.name) }
                }
                if state.sharing {
                    if command != .start { Button(Words.t("用此手表更新", "このWatchから更新", "Update from this watch")) { confirming = true } }
                    Button(Words.t("停止共享", "共有を停止", "Stop sharing"), role: .destructive) { run(.stop) } }
                else { Button(Words.t("开始共享", "共有を開始", "Start sharing")) { confirming = true } }
            } else if let error { Text(error); Button(Words.retry) { run(.inspect) } }
            else { ProgressView() }
        }.scenePadding(.horizontal) }
        .alert(locationTitle, isPresented: $confirming) { Button(Words.t("取消", "キャンセル", "Cancel"), role: .cancel) {}; Button(Words.t("共享", "共有する", "Share")) { run(.start) } } message: { Text(Words.t("你的位置将共享给当前聊天成员。离开此页会暂停更新，无更新后共享将到期。", "現在のチャットのメンバーに位置を共有します。この画面を離れると更新は一時停止し、共有は期限切れになります。", "Members of this chat will see your location. Updates pause when you leave this page; sharing then expires.")) }
        .onChange(of: phase) { _, next in if next == .background || (next == .active && command == .inspect) { run(.inspect) } }
        .task(id: attempt) { await refresh(command) }
        .privacySensitive()
    }
    private func refresh(_ action: Command) async {
        let api = locationAPI(conv, login)
        guard phase != .background else { return }
        var source: ForegroundFix?
        defer { source?.end() }
        do {
            guard try await api.available() else { throw URLError(.noPermissionsToReadFile) }
            try Task.checkCancellation()
            if action == .stop { try await api.stop() }
            if action == .start {
                let sensor = ForegroundFix(); source = sensor; sensor.begin()
                let deadline = Date().addingTimeInterval(30)
                while true {
                    try Task.checkCancellation()
                    if phase == .active, let point = try sensor.point() {
                        guard try await api.available(), phase == .active else { throw URLError(.cancelled) }
                        try Task.checkCancellation(); try await api.start(point); break
                    }
                    guard Date() < deadline else { throw URLError(.timedOut) }; try await Task.sleep(for: .milliseconds(250))
                }
            }
            var nextUpdate = Date().addingTimeInterval(15)
            while true {
                try Task.checkCancellation()
                guard phase != .background else { return }
                if phase == .active {
                    guard try await api.available() else { throw URLError(.noPermissionsToReadFile) }
                    let latest = try await api.snapshot(); try Task.checkCancellation()
                    state = latest
                    if !latest.sharing { source?.end(); source = nil }
                    if let source, phase == .active, Date() >= nextUpdate {
                        try await api.update(try source.point() ?? [:]); nextUpdate = Date().addingTimeInterval(15)
                    }
                }
                try await Task.sleep(for: .seconds(15))
            }
        } catch {
            guard !Task.isCancelled else { return }
            state = nil; self.error = (error as? WatchBoard.Failure)?.message ?? error.localizedDescription
        }
    }
}
#endif

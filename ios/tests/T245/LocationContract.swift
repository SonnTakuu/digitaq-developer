// Compiled on the host with WatchThreadLocation.swift; no keychain, device or GPS.
import Foundation

@main struct LocationContract {
    static func main() async throws {
        let api = ThreadLocationAPI(conv: "fixture-a") { path, method, body in
            let base = URL(string: CommandLine.arguments[1])!
            var request = URLRequest(url: URL(string: path, relativeTo: base)!)
            request.httpMethod = method
            if let body { request.setValue("application/json", forHTTPHeaderField: "content-type"); request.httpBody = try JSONSerialization.data(withJSONObject: body) }
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }; return data
        }
        let eligible = try await api.available(); precondition(eligible == (CommandLine.arguments[2] == "enabled"))
        if eligible {
            let before = try await api.snapshot(); precondition(!before.sharing && before.pins.isEmpty)
            try await api.start(["latitude": 0.01, "longitude": -0.01, "accuracy": 5])
            let after = try await api.snapshot(); precondition(after.sharing && after.pins.count == 2)
            try await api.update(["latitude": 0.02, "longitude": -0.01, "accuracy": 5]); let moved = try await api.snapshot(); precondition(moved.pins.contains { $0.latitude == 0.02 })
            try await api.stop(); let ended = try await api.snapshot(); precondition(!ended.sharing && ended.pins.isEmpty)
        }
        print("PASS", CommandLine.arguments[2])
    }
}

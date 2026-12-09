import Foundation

/// Text and voice replies use the same stable effect identifiers.
enum WatchChatEffect: String, CaseIterable, Codable {
    case slam, loud, gentle, invisible
    case echo, spotlight, balloons, confetti, love, lasers, fireworks, celebration

    var kind: String {
        switch self {
        case .slam, .loud, .gentle, .invisible: "bubble"
        default: "screen"
        }
    }
    var wire: [String: String] { ["kind": kind, "name": rawValue] }

    init?(kind: String, name: String) {
        guard let effect = Self(rawValue: name), effect.kind == kind else { return nil }; self = effect
    }
}

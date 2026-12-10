// 宽松 JSON（Developer 自有，素材库共用包没有这件；从旧 DigitaqPageKit 移来，只在 Panels 用）
// 原说明：（T-431）：看板的 /api/collab/board、pulse、digest 这类接口字段多、会加减，页面只取要用的几个，缺了就是 nil／空，不因多一个少一个字段整页读不出来。
import Foundation

enum PageJSON: Decodable, Sendable, Equatable {
    case null, bool(Bool), number(Double), string(String), array([PageJSON]), object([String: PageJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([PageJSON].self) { self = .array(a) }
        else if let o = try? c.decode([String: PageJSON].self) { self = .object(o) }
        else { self = .null }
    }

    /// 取字段；不是对象或没有这个字段时是 .null（可连着取）。
    subscript(_ key: String) -> PageJSON { if case .object(let o) = self { return o[key] ?? .null }; return .null }
    subscript(_ index: Int) -> PageJSON { if case .array(let a) = self, a.indices.contains(index) { return a[index] }; return .null }

    var isNull: Bool { if case .null = self { return true }; return false }
    var string: String? { if case .string(let s) = self { return s }; return nil }
    var double: Double? { if case .number(let n) = self { return n }; return nil }
    var int: Int? { double.flatMap { $0.isFinite ? Int($0) : nil } }
    var bool: Bool? { if case .bool(let b) = self { return b }; return nil }
    var array: [PageJSON] { if case .array(let a) = self { return a }; return [] }
    var object: [String: PageJSON] { if case .object(let o) = self { return o }; return [:] }
    /// 字符串，没有就空串。
    var text: String { string ?? "" }
    /// 毫秒时间戳：ISO 字符串或数字（和网页 cfMs／pjMs 同）。没有／解不开是 nil。
    var ms: Double? {
        switch self {
        case .number(let n): return n
        case .string(let s):
            if let d = PageJSON.iso.date(from: s) ?? PageJSON.isoPlain.date(from: s) { return d.timeIntervalSince1970 * 1000 }
            return nil
        default: return nil
        }
    }
    nonisolated(unsafe) private static let iso: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    nonisolated(unsafe) private static let isoPlain = ISO8601DateFormatter()
}

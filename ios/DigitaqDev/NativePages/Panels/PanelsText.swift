// T-431 简报／运行状况／额度面板：用词与数字、时间的写法，和网页同一套（词条由 tools/gen-panels-words.py 从网页词典生成）。
import Foundation

enum PanelsWords {
    static let lang: String = {
        let l = Locale.preferredLanguages.first ?? "zh"
        return l.hasPrefix("ja") ? "ja" : l.hasPrefix("zh") ? "zh" : "en"
    }()
    static func t(_ key: String, _ args: [String: String] = [:]) -> String {
        var s = table[lang]?[key] ?? table["zh"]?[key] ?? key
        for (k, v) in args { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }
}

typealias W = PanelsWords

/// 数字写法（网页 N()）：≥100 取整，≥1 或 0 一位小数，更小两位；去掉尾部 .0。
func pnN(_ x: Double) -> String {
    let a = abs(x)
    var s = a >= 100 ? String(format: "%.0f", x) : (a >= 1 || a == 0) ? String(format: "%.1f", x) : String(format: "%.2f", x)
    if s.contains(".") { while s.hasSuffix("0") { s.removeLast() }; if s.hasSuffix(".") { s.removeLast() } }
    return s
}

enum PanelsTime {
    static let jst = TimeZone(identifier: "Asia/Tokyo")!
    static func parts(_ ms: Double) -> DateComponents {
        var c = Calendar(identifier: .gregorian); c.timeZone = jst
        return c.dateComponents([.year, .month, .day, .hour, .minute], from: Date(timeIntervalSince1970: ms / 1000))
    }
    private static func f(_ n: Int?) -> String { String(format: "%02d", n ?? 0) }
    /// HH:mm（东京）
    static func hm(_ ms: Double) -> String { let p = parts(ms); return "\(f(p.hour)):\(f(p.minute))" }
    /// MM-dd HH:mm
    static func dt(_ ms: Double) -> String { let p = parts(ms); return "\(f(p.month))-\(f(p.day)) \(hm(ms))" }
    /// 今天只写 HH:mm，别的天写 MM/dd HH:mm（网页 aiuHM）
    static func hmDay(_ ms: Double, now: Double = Date().timeIntervalSince1970 * 1000) -> String {
        let a = parts(ms), b = parts(now)
        if a.year == b.year && a.month == b.month && a.day == b.day { return hm(ms) }
        return "\(f(a.month))/\(f(a.day)) \(hm(ms))"
    }
    /// 「n 分钟／n 小时／n 天」（网页 pjDur）
    static func dur(_ ms: Double) -> String {
        let m = Int((max(0, ms) / 60000).rounded())
        if m < 1 { return W.t("pj.dur.now") }
        if m < 60 { return W.t("pj.dur.m", ["n": "\(m)"]) }
        let h = Int((Double(m) / 60).rounded())
        if h < 48 { return W.t("pj.dur.h", ["n": "\(h)"]) }
        return W.t("pj.dur.d", ["n": "\(Int((Double(h) / 24).rounded()))"])
    }
    /// 「剩多久重置」（网页 aiuIn，不含「后重置」）
    static func inText(_ resetSec: Double, now: Double = Date().timeIntervalSince1970) -> String {
        let m = Int(ceil(max(0, resetSec - now) / 60)), d = m / 1440, h = m % 1440 / 60
        return d > 0 ? "\(d)d \(h)h" : h > 0 ? "\(h)h \(m % 60)m" : "\(m)m"
    }
}

// Run: ios/tests/T245/thread-stamp.sh (compiles with DigitaqDevWatch/ThreadStampText.swift on the host).
import Foundation

@main struct ThreadStampTest {
    static func main() {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        let zh = Locale(identifier: "zh_CN"), en = Locale(identifier: "en_US")
        let raw = "2026-11-29T19:15:36.312Z"   // the createdAt the server sent in the T-245 walk-through
        // The old parse (time-only style) rejected the full string, so the raw text was shown.
        precondition((try? Date(raw, strategy: .iso8601.time(includingFractionalSeconds: true))) == nil)
        let date = ThreadStampText.date(raw)!
        precondition(abs(date.timeIntervalSince1970 - 1795979736.312) < 0.001)
        precondition(ThreadStampText.date("2026-11-29T19:15:36Z") != nil)          // no milliseconds
        precondition(ThreadStampText.date("2026-11-30T04:15:36.312+09:00") == date) // offset form
        precondition(ThreadStampText.date("garbage") == nil && ThreadStampText.date("") == nil)
        let now = ISO8601DateFormatter().date(from: "2026-11-30T03:00:00Z")!      // 12:00 JST, same day
        let today = ThreadStampText.text(raw, today: "今天", now: now, calendar: cal, locale: zh)!
        print("today zh:", today); precondition(today.hasPrefix("今天 ") && today.contains("4:15") && !today.contains("T") && !today.contains("Z"))
        let todayEn = ThreadStampText.text(raw, today: "Today", now: now, calendar: cal, locale: en)!
        print("today en:", todayEn); precondition(todayEn == "Today 4:15\u{202F}AM" || todayEn == "Today 4:15 AM")
        let later = ISO8601DateFormatter().date(from: "2026-12-02T03:00:00Z")!
        let other = ThreadStampText.text(raw, today: "今天", now: later, calendar: cal, locale: zh)!
        print("other day zh:", other); precondition(!other.hasPrefix("今天") && other.contains("30") && other.contains("4:15") && !other.contains("2026"))
        let nextYear = ISO8601DateFormatter().date(from: "2027-01-05T03:00:00Z")!
        let old = ThreadStampText.text(raw, today: "Today", now: nextYear, calendar: cal, locale: en)!
        print("last year en:", old); precondition(old.contains("2026"))
        precondition(ThreadStampText.text("garbage", today: "今天") == nil)
        print("PASS thread-stamp")
    }
}

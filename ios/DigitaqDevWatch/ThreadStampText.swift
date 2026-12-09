import Foundation

/// T-245: the server sends createdAt as a full ISO 8601 date-time ("2026-11-29T19:15:36.312Z").
/// Show it short and local: "今天 4:15" for today, otherwise month, day and time. Nil when unreadable.
enum ThreadStampText {
    static func date(_ raw: String) -> Date? {
        (try? Date(raw, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(raw, strategy: Date.ISO8601FormatStyle()))
    }

    static func text(_ raw: String, today: String, now: Date = .now, calendar: Calendar = .current, locale: Locale = .current) -> String? {
        guard let date = date(raw) else { return nil }
        var time = Date.FormatStyle(date: .omitted, time: .shortened, locale: locale, calendar: calendar)
        time.timeZone = calendar.timeZone
        if calendar.isDate(date, inSameDayAs: now) { return today + " " + date.formatted(time) }
        var day = Date.FormatStyle(locale: locale, calendar: calendar).month(.abbreviated).day().hour().minute()
        if !calendar.isDate(date, equalTo: now, toGranularity: .year) { day = day.year() }
        day.timeZone = calendar.timeZone
        return date.formatted(day)
    }
}

import SwiftUI
import WidgetKit

private let pendingColor = Color(red: 1, green: 0x95 / 255.0, blue: 0)
private let progressColor = Color(red: 0x0a / 255.0, green: 0x84 / 255.0, blue: 1)

struct WaitingEntry: TimelineEntry {
    let date: Date
    let snapshot: WatchSnapshot?
    let signedIn: Bool
    let offline: Bool
    var dim: Bool { offline && snapshot.map { date.timeIntervalSince($0.updated) > 3600 } == true }
}

struct WaitingProvider: TimelineProvider {
    private struct Cache: Codable { let owner: Data; let snapshot: WatchSnapshot }
    private let key = "watch.accessory.last"

    func placeholder(in context: Context) -> WaitingEntry {
        .init(date: .now, snapshot: .init(waiting: 1, progress: 46, open: 26, alert: nil, updated: .now), signedIn: true, offline: false)
    }
    func getSnapshot(in context: Context, completion: @escaping (WaitingEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await current()) }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<WaitingEntry>) -> Void) {
        Task {
            let e = await current()
            var entries = [e]
            if e.offline, let s = e.snapshot, !e.dim {
                entries.append(.init(date: s.updated.addingTimeInterval(3601), snapshot: s, signedIn: true, offline: true))
            }
            completion(Timeline(entries: entries, policy: .after(.now.addingTimeInterval(900))))
        }
    }
    private func current() async -> WaitingEntry {
        let defaults = UserDefaults.standard
        let signedOut = WaitingEntry(date: .now, snapshot: nil, signedIn: false, offline: false)
        guard let owner = WatchBoard.loginReference() else { defaults.removeObject(forKey: key); return signedOut }
        let result = await WatchBoard.accessorySnapshot()
        guard owner == WatchBoard.loginReference() else { return signedOut }
        switch result {
        case .success(let s):
            defaults.set(try? JSONEncoder().encode(Cache(owner: owner, snapshot: s)), forKey: key)
            return .init(date: .now, snapshot: s, signedIn: true, offline: false)
        case .failure(let error):
            if [401,403,404].contains(error.status) { defaults.removeObject(forKey: key); return signedOut }
            let cache = defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(Cache.self, from: $0) }
            return .init(date: .now, snapshot: cache?.owner == owner ? cache?.snapshot : nil, signedIn: true, offline: true)
        }
    }
}

struct WaitingView: View {
    @Environment(\.widgetFamily) private var family
    let entry: WaitingEntry
    let mic: Bool
    private var s: WatchSnapshot? { entry.snapshot }
    private var percent: String { s?.progress.map { "\($0)%" } ?? "–" }
    private var pending: String { Words.t("待处理", "要対応", "Pending") }
    private var missing: String { entry.signedIn ? Words.t("未连接", "未接続", "Offline") : Words.t("未登录", "未サインイン", "Signed out") }
    private var micHint: String { entry.signedIn ? Words.t("点一下开始录", "タップで録音", "Tap to record") : missing }
    private var line: String {
        guard let s else { return missing }
        return "\(pending) \(s.waiting) · " + (entry.dim ? "\(s.updated.formatted(date: .omitted, time: .shortened)) \(missing)" : percent)
    }
    private var detail: String {
        guard let s else { return missing }
        if entry.dim { return "\(s.updated.formatted(date: .omitted, time: .shortened)) · \(missing)" }
        switch s.alert {
        case "gateway": return Words.t("异常：网关未运行", "異常：ゲートウェイ停止", "Issue: gateway offline")
        case "board": return Words.t("异常：看板未连接", "異常：ボード未接続", "Issue: board offline")
        case "blocked": return Words.t("异常：工单受阻", "異常：作業が停止", "Issue: work blocked")
        case "late": return Words.t("异常：交付延期", "異常：納品遅延", "Issue: delayed delivery")
        case .some: return Words.t("异常：请查看看板", "異常：ボードを確認", "Issue: check board")
        case nil: return Words.t("在办 \(s.open)", "進行中 \(s.open)", "Open \(s.open)")
        }
    }
    @ViewBuilder private var center: some View {
        if mic { Image("pm").font(.system(size: 22, weight: .semibold)) }  // token.brand.pm
        else if let s, s.waiting > 0 {
            VStack(spacing: -2) {
                Image(systemName: "tray.fill").font(.system(size: 10, weight: .bold))
                Text("\(s.waiting)").font(.system(size: 22, weight: .bold, design: .rounded)).monospacedDigit()
            }.foregroundStyle(entry.dim ? .gray : pendingColor).widgetAccentable()
        } else if !entry.signedIn { Image(systemName: "person.crop.circle") }
        else { Text(percent).font(.system(size: 16, weight: .bold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.65) }
    }
    @ViewBuilder private var circle: some View {
        if let p = s?.progress {
            Gauge(value: Double(p), in: 0...100) { EmptyView() } currentValueLabel: { center }
                .gaugeStyle(.accessoryCircularCapacity).tint(entry.dim ? .gray : progressColor)
                .overlay(alignment: .topTrailing) {
                    if mic, let s, s.waiting > 0 { Circle().fill(entry.dim ? .gray : pendingColor).frame(width: 9, height: 9).widgetAccentable() }
                }
        } else { ZStack { AccessoryWidgetBackground(); center } }
    }
    var body: some View {
        Group {
            switch family {
            case .accessoryInline:
                if mic { Label(Words.say, image: "pm") } else { Text(line) }
            #if os(watchOS)
            case .accessoryCorner:
                center.widgetLabel {
                    if let p = s?.progress {
                        Gauge(value: Double(p), in: 0...100) { Text("") } currentValueLabel: { Text("") }
                            minimumValueLabel: { Text("") } maximumValueLabel: { Text(percent) }.tint(entry.dim ? .gray : progressColor)
                    } else { Text(missing) }
                }
            #endif
            case .accessoryRectangular:
                if mic {
                    HStack(spacing: 8) {
                        circle.frame(width: 44, height: 44)
                        VStack(alignment: .leading) { Text(Words.say).font(.headline); Text(micHint).font(.footnote).foregroundStyle(.secondary) }
                    }.frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    VStack(alignment: .leading, spacing: 3) {
                        if let s {
                            HStack { Label("\(s.waiting)", systemImage: "tray.fill").foregroundStyle(entry.dim ? .gray : pendingColor); Text(percent) }.font(.headline)
                            if let p = s.progress { Gauge(value: Double(p), in: 0...100) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity).tint(entry.dim ? .gray : progressColor) }
                        } else { Text(Words.app).font(.headline) }
                        Text(detail).font(.footnote).lineLimit(1).minimumScaleFactor(0.8)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
            default: circle
            }
        }
        .opacity(entry.dim ? 0.6 : 1)
        .accessibilityLabel(mic ? Words.say : line + ", " + detail)
        #if os(iOS)
        .widgetURL(mic ? nil : URL(string: "digitaqdev://t114/board"))
        #else
        .widgetURL(mic ? nil : URL(string: "digitaq-dev-watch://board"))
        #endif
    }
}

struct WaitingWidget: Widget {
    var body: some WidgetConfiguration { Self.configuration(mic: false) }

    #if os(iOS)
    static let recordKind = "dd.lock.record", boardKind = "dd.lock.board"
    #else
    static let recordKind = "dd.watch.record", boardKind = "dd.waiting"
    #endif
    static func configuration(mic: Bool) -> some WidgetConfiguration {
        StaticConfiguration(kind: mic ? Self.recordKind : Self.boardKind, provider: WaitingProvider()) { entry in
            WaitingView(entry: entry, mic: mic).containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName(mic ? Words.say : Words.t("运行状况", "稼働状況", "Status"))
        .description(mic ? Words.say : Words.cards)
        #if os(iOS)
        .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline])
        #else
        .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline, .accessoryCorner])
        #endif
    }
}

struct WatchMicrophoneWidget: Widget {
    var body: some WidgetConfiguration { WaitingWidget.configuration(mic: true) }
}

#if os(watchOS)
@main struct WatchAccessories: WidgetBundle {
    // T-491: his order (T-490 08:07): pending, record, quota, next release, closed per hour, machines; then the overview.
    // The existing 「运行状况」 widget stays so faces that already use it keep working.
    var body: some Widget {
        PendingGlance(); WatchMicrophoneWidget(); QuotaGlance(); ReleaseGlance(); ClosedGlance(); HostsGlance(); OverviewGlance()
        WaitingWidget()
    }
}
#endif

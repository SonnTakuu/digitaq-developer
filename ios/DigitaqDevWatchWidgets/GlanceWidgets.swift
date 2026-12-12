// T-491: watch-face widgets for the six things he chose on the interview card (12-11 11:00), in the order he gave
// T-490 at 08:07: pending count, tap-to-record (the existing dd.watch.record widget, not repeated here), quota,
// next release per project, cards closed per hour, load of the three machines. Plus one large rectangle that
// shows all of them at once. Every family the watch offers a third-party widget: circular, corner, inline,
// rectangular (the rectangle is also what the Smart Stack shows).
//
// Builds on ui.watch-widget (WaitingWidget.swift): same container background, same pending colour #ff9500,
// same tray/triangle reading; colours and shapes follow ui.live-activity.job (run #3b9bff, need = orange triangle,
// done #30a46c) so tinted faces still tell states apart by shape: a triangle for "needs you", a dashed ring with
// a cross for "can't reach", "见底" written out where quota runs out.
//
// Data: one small call, GET /api/collab/glance (server: modules/board/server/collab/glance.mjs): pending/running, each model vendor's
// quota counted on its own (T-486), next release per project, cards closed per hour, load of the three machines. A piece the server
// does not have shows "–", never an old number. Dates come as dates and are written here in the watch's own language.
import SwiftUI
import WidgetKit

private let waitC = Color(red: 1, green: 0x95 / 255.0, blue: 0)
private let runC = Color(red: 0x3b / 255.0, green: 0x9b / 255.0, blue: 1)
private let doneC = Color(red: 0x30 / 255.0, green: 0xa4 / 255.0, blue: 0x6c)
private let warnC = Color(red: 1, green: 0x3b / 255.0, blue: 0x30)

// MARK: data

struct Glance: Decodable {
    struct Provider: Decodable {
        let id: String, name: String
        let left: Int?
        let emptyAt: Date?      // when it hits the bottom; nil = lasts the week
        let who: String?        // two-letter account that comes back (T-486)
        /// "周六" / "Sat": the day it runs out, in the watch's language.
        var empty: String? { emptyAt.map { $0.formatted(.dateTime.weekday(.abbreviated)) } }
    }
    struct Release: Decodable {
        let project: String
        let etaAt: Date?
        let lateMin: Int
        var lateH: Int { lateMin <= 0 ? 0 : max(1, Int((Double(lateMin) / 60).rounded())) }
        /// Time today, "明天" tomorrow, else the weekday.
        var eta: String {
            guard let d = etaAt else { return "–" }
            let cal = Calendar.current
            if cal.isDateInToday(d) { return d.formatted(date: .omitted, time: .shortened) }
            if cal.isDateInTomorrow(d) { return Words.t("明天", "明日", "Tomorrow") }
            return d.formatted(.dateTime.weekday(.abbreviated))
        }
    }
    struct Host: Decodable { let name: String; let load: Int? }                       // load nil = can't reach
    var waiting: Int?
    var running: Int?
    var providers: [Provider]?
    var releases: [Release]?
    var closed: [Int]?          // last 15 hours, oldest first
    var hosts: [Host]?
    var updated: Date

    private enum Key: String, CodingKey { case waiting, running, providers, releases, closed, hosts, updatedAt }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        waiting = try c.decodeIfPresent(Int.self, forKey: .waiting); running = try c.decodeIfPresent(Int.self, forKey: .running)
        providers = try c.decodeIfPresent([Provider].self, forKey: .providers); releases = try c.decodeIfPresent([Release].self, forKey: .releases)
        closed = try c.decodeIfPresent([Int].self, forKey: .closed); hosts = try c.decodeIfPresent([Host].self, forKey: .hosts)
        updated = try c.decodeIfPresent(Date.self, forKey: .updatedAt) ?? .now
    }
    init(waiting: Int? = nil, running: Int? = nil, providers: [Provider]? = nil, releases: [Release]? = nil, closed: [Int]? = nil, hosts: [Host]? = nil, updated: Date = .now) {
        (self.waiting, self.running, self.providers, self.releases, self.closed, self.hosts, self.updated) = (waiting, running, providers, releases, closed, hosts, updated)
    }

    static func decode(_ data: Data) -> Glance? {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = f.date(from: s) { return date }
            f.formatOptions = [.withInternetDateTime]
            if let date = f.date(from: s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "date"))
        }
        return try? d.decode(Glance.self, from: data)
    }

    /// T-486: each provider counted on its own; a small slot shows only the one that runs out first
    /// (the one that hits the bottom soonest, else the one with least left).
    var firstEmpty: Provider? {
        guard let p = providers, !p.isEmpty else { return nil }
        return p.min { a, b in
            switch (a.emptyAt, b.emptyAt) {
            case let (x?, y?): return x < y
            case (_?, nil): return true
            case (nil, _?): return false
            default: return (a.left ?? 101) < (b.left ?? 101)
            }
        }
    }
    var worstRelease: Release? { releases?.max { $0.lateMin < $1.lateMin } }
    var down: [Host] { hosts?.filter { $0.load == nil } ?? [] }
}

extension WatchBoard {
    /// T-491: what the watch-face complications show, in one small call (the whole board is ~500 KB).
    static func glance() async -> Result<Glance, Failure> {
        switch await request("GET", "/api/collab/glance", data: nil, type: "application/json", login: savedLogin()) {
        case .success(let data):
            if let g = Glance.decode(data) { return .success(g) }
            return .failure(Failure(status: 0, code: "bad_body", message: Words.badReply))
        case .failure(let failure): return .failure(failure)
        }
    }
}

struct GlanceEntry: TimelineEntry { let date: Date; let g: Glance? }

struct GlanceProvider: TimelineProvider {
    func placeholder(in context: Context) -> GlanceEntry {
        // Gallery preview only: the shape of the thing, not his numbers.
        .init(date: .now, g: Glance(waiting: 3, running: 7,
            providers: [.init(id: "claude", name: "Claude", left: 29, emptyAt: .now.addingTimeInterval(3 * 86400), who: "SG"), .init(id: "gpt", name: "GPT", left: 64, emptyAt: nil, who: nil)],
            releases: [.init(project: "SDGs", etaAt: .now.addingTimeInterval(7200), lateMin: 360), .init(project: "Developer", etaAt: .now.addingTimeInterval(3600), lateMin: 0)],
            closed: [9, 12, 8, 14, 11, 15, 13, 10, 16, 12, 18, 14, 15, 19, 17],
            hosts: [.init(name: "CS", load: 49), .init(name: "DXP", load: 30), .init(name: "DS", load: nil)]))
    }
    func getSnapshot(in context: Context, completion: @escaping (GlanceEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await current()) }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<GlanceEntry>) -> Void) {
        // Apple budgets roughly 40–70 reloads a day: every 15 minutes; the pending count also reloads on board pushes.
        Task { completion(Timeline(entries: [await current()], policy: .after(.now.addingTimeInterval(900)))) }
    }
    private func current() async -> GlanceEntry {
        guard WatchBoard.loginReference() != nil else { return .init(date: .now, g: nil) }
        if case .success(let g) = await WatchBoard.glance() { return .init(date: .now, g: g) }
        return .init(date: .now, g: nil)
    }
}

// MARK: shared marks (shape carries the meaning, colour only helps)

/// "Needs you": the orange triangle of ui.live-activity.job.
struct NeedMark: View {
    var size: CGFloat = 12
    var body: some View {
        Image(systemName: "exclamationmark.triangle.fill").font(.system(size: size, weight: .bold))
            .foregroundStyle(waitC).widgetAccentable()
    }
}

/// "Can't reach": a dashed ring with a cross, never a number.
struct DownRing: View {
    var size: CGFloat = 14
    var body: some View {
        ZStack {
            Circle().stroke(style: StrokeStyle(lineWidth: max(1.4, size * 0.13), dash: [size * 0.2, size * 0.17]))
            Image(systemName: "xmark").font(.system(size: size * 0.45, weight: .heavy))
        }
        .frame(width: size, height: size).foregroundStyle(.secondary)
    }
}

/// Load ring for one machine (full = fully loaded).
struct LoadRing: View {
    let load: Int
    var size: CGFloat = 14
    var body: some View {
        ZStack {
            Circle().stroke(doneC.opacity(0.3), lineWidth: size * 0.18)
            Circle().trim(from: 0, to: CGFloat(load) / 100).rotation(.degrees(-90))
                .stroke(load >= 85 ? waitC : doneC, style: StrokeStyle(lineWidth: size * 0.18, lineCap: .round))
                .widgetAccentable()
        }.frame(width: size, height: size)
    }
}

/// Hourly line, last point marked.
struct Spark: View {
    let values: [Int]
    var body: some View {
        GeometryReader { geo in
            let hi = Double(max(values.max() ?? 1, 1)), lo = Double(values.min() ?? 0)
            let span = max(hi - lo, 1), n = max(values.count - 1, 1)
            let pt = { (i: Int) in CGPoint(x: geo.size.width * CGFloat(i) / CGFloat(n),
                                          y: geo.size.height * (1 - CGFloat((Double(values[i]) - lo) / span)) ) }
            ZStack {
                Path { p in for i in values.indices { i == 0 ? p.move(to: pt(i)) : p.addLine(to: pt(i)) } }
                    .stroke(doneC, style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round)).widgetAccentable()
                if !values.isEmpty { Circle().fill(doneC).frame(width: 4, height: 4).position(pt(values.count - 1)).widgetAccentable() }
            }
        }
    }
}

private let dash = "–"

// MARK: one widget per item

enum GlanceItem: String, CaseIterable {
    case pending, quota, release, closed, hosts, overview
    var kind: String { "dd.t491.\(rawValue)" }
    var title: String {
        switch self {
        case .pending: Words.t("要你处理的数量", "要対応の数", "Pending for you")
        case .quota: Words.t("额度能不能接上", "利用枠", "Quota")
        case .release: Words.t("各项目下一版", "次の版", "Next releases")
        case .closed: Words.t("每小时结卡数", "1 時間の完了数", "Closed per hour")
        case .hosts: Words.t("三台机器负载", "マシン負荷", "Machine load")
        case .overview: Words.t("总览", "一覧", "Overview")
        }
    }
    var families: [WidgetFamily] {
        self == .overview ? [.accessoryRectangular] : [.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular]
    }
}

struct GlanceView: View {
    @Environment(\.widgetFamily) private var family
    let item: GlanceItem
    let g: Glance?

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circular
            case .accessoryCorner: corner
            case .accessoryInline: inline
            default: rectangular
            }
        }
        .widgetURL(URL(string: "digitaq-dev-watch://board"))
    }

    // MARK: circular (50pt on 45mm): one number or one mark, plus a 2–5 character label so it reads without a legend

    @ViewBuilder private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            switch item {
            case .pending:
                VStack(spacing: -1) {
                    if (g?.waiting ?? 0) > 0 { NeedMark(size: 11) } else { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)) }
                    Text(g?.waiting.map(String.init) ?? dash).font(.system(size: 20, weight: .bold, design: .rounded)).monospacedDigit()
                        .foregroundStyle((g?.waiting ?? 0) > 0 ? waitC : .primary).widgetAccentable()
                }
            case .quota:
                if let p = g?.firstEmpty, let left = p.left {
                    Gauge(value: Double(left), in: 0...100) { EmptyView() } currentValueLabel: {
                        VStack(spacing: -2) {
                            Text("\(left)%").font(.system(size: 13, weight: .bold, design: .rounded)).minimumScaleFactor(0.7)
                            Text(p.name).font(.system(size: 8, weight: .semibold)).minimumScaleFactor(0.6).lineLimit(1)
                        }
                    }.gaugeStyle(.accessoryCircularCapacity).tint(p.empty == nil ? runC : warnC)
                } else { Text(dash).font(.title3) }
            case .release:
                if let r = g?.worstRelease {
                    VStack(spacing: -1) {
                        Text(r.lateH > 0 ? "+\(r.lateH)h" : Words.t("准时", "定刻", "on time"))
                            .font(.system(size: 15, weight: .bold, design: .rounded)).minimumScaleFactor(0.6)
                            .foregroundStyle(r.lateH > 0 ? waitC : doneC).widgetAccentable()
                        Text(r.project).font(.system(size: 9, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    }.padding(.horizontal, 3)
                } else { Text(dash).font(.title3) }
            case .closed:
                VStack(spacing: -2) {
                    Text(g?.closed?.last.map(String.init) ?? dash).font(.system(size: 18, weight: .bold, design: .rounded))
                        .foregroundStyle(doneC).widgetAccentable()
                    Text(Words.t("张/时", "件/時", "/hr")).font(.system(size: 8, weight: .semibold)).foregroundStyle(.secondary)
                    if let c = g?.closed { Spark(values: Array(c.suffix(8))).frame(width: 24, height: 7).padding(.top, 2) }
                }
            case .hosts:
                if let hs = g?.hosts {
                    VStack(spacing: 1) {
                        HStack(spacing: 4) { ForEach(Array(hs.prefix(2).enumerated()), id: \.offset) { hostDot($0.element) } }
                        if hs.count > 2 { hostDot(hs[2]) }
                    }
                } else { Text(dash).font(.title3) }
            case .overview: EmptyView()
            }
        }
    }

    private func hostDot(_ h: Glance.Host) -> some View {
        VStack(spacing: 0) {
            if let l = h.load { LoadRing(load: l, size: 12) } else { DownRing(size: 12) }
            Text(h.name).font(.system(size: 6.5, weight: .semibold)).foregroundStyle(.secondary)
        }
    }

    // MARK: corner: a small mark in the corner, the words follow the bezel

    @ViewBuilder private var corner: some View {
        switch item {
        case .pending:
            Text(g?.waiting.map(String.init) ?? dash).font(.system(size: 20, weight: .bold, design: .rounded))
                .foregroundStyle(waitC).widgetAccentable()
                .widgetLabel { Text("▲ " + Words.t("待处理", "要対応", "Pending")) }
        case .quota:
            let p = g?.firstEmpty
            Image(systemName: "gauge.with.dots.needle.33percent").font(.system(size: 18, weight: .semibold)).foregroundStyle(p?.empty == nil ? runC : warnC).widgetAccentable()
                .widgetLabel {
                    if let p, let left = p.left {
                        Gauge(value: Double(left), in: 0...100) { Text("") } currentValueLabel: { Text("") }
                            minimumValueLabel: { Text("") } maximumValueLabel: { Text("\(p.name) \(left)%") }
                            .tint(p.empty == nil ? runC : warnC)
                    } else { Text(Words.t("额度", "利用枠", "Quota") + " " + dash) }
                }
        case .release:
            let r = g?.worstRelease
            Text(r.map { $0.lateH > 0 ? "+\($0.lateH)h" : "✓" } ?? dash).font(.system(size: 15, weight: .bold, design: .rounded))
                .foregroundStyle(waitC).widgetAccentable()
                .widgetLabel { Text(r.map { $0.lateH > 0 ? "\($0.project) " + Words.t("晚 \($0.lateH)h", "\($0.lateH)h 遅れ", "\($0.lateH)h late") : Words.t("各项目准时", "すべて定刻", "All on time") } ?? dash) }
        case .closed:
            Text(g?.closed?.last.map(String.init) ?? dash).font(.system(size: 20, weight: .bold, design: .rounded))
                .foregroundStyle(doneC).widgetAccentable()
                .widgetLabel { Text(Words.t("每小时结卡", "1 時間の完了", "Closed / hr")) }
        case .hosts:
            let down = g?.down ?? []
            Group { if down.isEmpty { Image(systemName: "server.rack").font(.system(size: 17, weight: .semibold)) } else { DownRing(size: 20) } }
                .widgetLabel { Text(g?.hosts == nil ? dash : down.isEmpty ? Words.t("三台都在线", "3 台オンライン", "All online") : down.map(\.name).joined(separator: "、") + Words.t(" 连不上", " 接続不可", " offline")) }
        case .overview: EmptyView()
        }
    }

    // MARK: inline: one line of text above the time

    private var inline: some View {
        let s: String
        switch item {
        case .pending: s = g?.waiting.map { "▲\($0) " + Words.t("待处理", "要対応", "pending") + " · " + Words.t("执行中 \(g?.running ?? 0)", "進行中 \(g?.running ?? 0)", "\(g?.running ?? 0) running") } ?? dash
        case .quota: s = g?.firstEmpty.map { p in
            let remaining = p.left.map { "\($0)%" } ?? dash
            // The system lays out this single line around the dial. Match the rectangular mark so the day and account still fit.
            return "\(p.name) \(remaining)" + (p.empty.map { " · ▽\($0)" + (p.who.map { "·\($0)" } ?? "") } ?? "")
        } ?? dash
        case .release: s = g?.worstRelease.map { "\($0.project) " + ($0.lateH > 0 ? Words.t("晚 \($0.lateH)h", "\($0.lateH)h 遅れ", "\($0.lateH)h late") : Words.t("准时", "定刻", "on time")) + " · \($0.eta)" } ?? dash
        case .closed: s = g?.closed?.last.map { Words.t("结卡 \($0) 张/时", "完了 \($0) 件/時", "\($0) closed/hr") } ?? dash
        case .hosts: s = g?.hosts.map { hs in hs.map { "\($0.name) " + ($0.load.map { "\($0)%" } ?? "×") }.joined(separator: " ") } ?? dash
        case .overview: s = ""
        }
        return Text(s)
    }

    // MARK: rectangular (178×56 on 45mm; also the Smart Stack tile)

    @ViewBuilder private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            switch item {
            case .pending:
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    NeedMark(size: 14)
                    Text(g?.waiting.map(String.init) ?? dash).font(.system(size: 26, weight: .bold, design: .rounded)).foregroundStyle(waitC).widgetAccentable()
                    Text(Words.t("待处理", "要対応", "Pending")).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1).fixedSize()
                    Spacer(minLength: 4)
                    Text(g?.running.map(String.init) ?? dash).font(.system(size: 20, weight: .bold, design: .rounded)).foregroundStyle(runC)
                    Text(Words.t("执行中", "進行中", "Running")).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1).fixedSize()
                }
                stamp
            case .quota:
                ForEach(Array((g?.providers ?? []).prefix(2).enumerated()), id: \.offset) { _, p in
                    HStack(spacing: 5) {
                        Text(p.name).font(.system(size: 13, weight: .semibold)).frame(width: 46, alignment: .leading).lineLimit(1).minimumScaleFactor(0.7)
                        Gauge(value: Double(p.left ?? 0), in: 0...100) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity).tint(p.empty == nil ? runC : warnC)
                        Text(p.empty.map { "▽\($0)" + (p.who.map { "·" + $0 } ?? "") } ?? "\(p.left ?? 0)%").font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.empty == nil ? Color.secondary : warnC).lineLimit(1).fixedSize()
                    }
                }
                if g?.providers == nil { Text(Words.t("额度", "利用枠", "Quota")).font(.headline); Text(dash) }
            case .release:
                ForEach(Array((g?.releases ?? []).prefix(3).enumerated()), id: \.offset) { _, r in
                    HStack(spacing: 4) {
                        Text(r.project).font(.system(size: 12.5, weight: .semibold)).lineLimit(1)
                        Spacer(minLength: 2)
                        Text(r.eta).font(.system(size: 12)).foregroundStyle(.secondary)
                        Text(r.lateH > 0 ? "+\(r.lateH)h" : Words.t("准时", "定刻", "on time")).font(.system(size: 12, weight: .bold))
                            .foregroundStyle(r.lateH > 0 ? waitC : doneC).lineLimit(1).fixedSize().widgetAccentable()
                    }
                }
                if g?.releases == nil { Text(item.title).font(.headline); Text(dash) }
            case .closed:
                HStack(alignment: .center, spacing: 6) {
                    if let c = g?.closed { Spark(values: c).frame(height: 30) } else { Spacer() }
                    VStack(alignment: .trailing, spacing: -2) {
                        Text(g?.closed?.last.map(String.init) ?? dash).font(.system(size: 24, weight: .bold, design: .rounded)).foregroundStyle(doneC).widgetAccentable()
                        Text(Words.t("张/小时", "件/時", "per hr")).font(.system(size: 10)).foregroundStyle(.secondary)
                    }
                }
                Text(Words.t("近 15 小时结卡", "直近 15 時間の完了", "Closed, last 15 h")).font(.system(size: 11)).foregroundStyle(.secondary)
            case .hosts:
                HStack(spacing: 10) {
                    ForEach(Array((g?.hosts ?? []).enumerated()), id: \.offset) { _, h in
                        VStack(spacing: 2) {
                            if let l = h.load { LoadRing(load: l, size: 22) } else { DownRing(size: 22) }
                            Text(h.name).font(.system(size: 11, weight: .semibold))
                            Text(h.load.map { "\($0)%" } ?? Words.t("连不上", "接続不可", "offline")).font(.system(size: 10)).foregroundStyle(.secondary)
                        }.frame(maxWidth: .infinity)
                    }
                }
                if g?.hosts == nil { Text(item.title).font(.headline); Text(dash) }
            case .overview: overview
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var stamp: some View {
        Text(g.map { Words.t("\($0.updated.formatted(date: .omitted, time: .shortened)) 更新", "\($0.updated.formatted(date: .omitted, time: .shortened)) 更新", "Updated \($0.updated.formatted(date: .omitted, time: .shortened))") } ?? Words.t("未连接", "未接続", "Offline"))
            .font(.system(size: 11)).foregroundStyle(.secondary)
    }

    /// Big rectangle: everything at once, in his order. Row 1 the two counts, row 2 quota and release, row 3 closed and machines.
    @ViewBuilder private var overview: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            NeedMark(size: 11)
            Text(g?.waiting.map(String.init) ?? dash).font(.system(size: 17, weight: .bold, design: .rounded)).foregroundStyle(waitC).widgetAccentable()
            Text(Words.t("待处理", "要対応", "pending")).font(.system(size: 11)).foregroundStyle(.secondary)
            Spacer(minLength: 2)
            Text(g?.running.map(String.init) ?? dash).font(.system(size: 15, weight: .bold, design: .rounded)).foregroundStyle(runC)
            Text(Words.t("执行中", "進行中", "running")).font(.system(size: 11)).foregroundStyle(.secondary)
        }
        HStack(spacing: 4) {
            if let p = g?.firstEmpty {
                Text("\(p.name) \(p.left.map(String.init) ?? dash)%").font(.system(size: 12, weight: .semibold))
                if let e = p.empty { Text("▽\(e)").font(.system(size: 11, weight: .semibold)).foregroundStyle(warnC) }
            } else { Text(Words.t("额度 –", "利用枠 –", "Quota –")).font(.system(size: 12)) }
            Spacer(minLength: 2)
            if let r = g?.worstRelease {
                Text(r.project).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                Text(r.lateH > 0 ? "+\(r.lateH)h" : "✓").font(.system(size: 12, weight: .bold)).foregroundStyle(waitC).widgetAccentable()
            }
        }
        HStack(spacing: 4) {
            if let c = g?.closed { Spark(values: Array(c.suffix(10))).frame(width: 34, height: 11); Text("\(c.last ?? 0)/" + Words.t("时", "時", "h")).font(.system(size: 12, weight: .semibold)).foregroundStyle(doneC).widgetAccentable() }
            Spacer(minLength: 2)
            ForEach(Array((g?.hosts ?? []).enumerated()), id: \.offset) { _, h in
                HStack(spacing: 2) {
                    if let l = h.load { LoadRing(load: l, size: 10) } else { DownRing(size: 10) }
                    Text(h.name).font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary)
                }
            }
        }
    }
}

private func glanceConfiguration(_ item: GlanceItem) -> some WidgetConfiguration {
    StaticConfiguration(kind: item.kind, provider: GlanceProvider()) { entry in
        GlanceView(item: item, g: entry.g).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName(item.title)
    .description(item.title)
    .supportedFamilies(item.families)
}

struct PendingGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.pending) } }
struct QuotaGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.quota) } }
struct ReleaseGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.release) } }
struct ClosedGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.closed) } }
struct HostsGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.hosts) } }
struct OverviewGlance: Widget { var body: some WidgetConfiguration { glanceConfiguration(.overview) } }

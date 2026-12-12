// T-111: system-sized regions, not device-name checks. Limited-width content fits a 28pt circle.
import ActivityKit
import SwiftUI
import WidgetKit

private let waitColor = Color(red: 1, green: 0x95 / 255.0, blue: 0)
private let runColor = KitColor.accentInk   // Kit --accent-ink (was #3b9bff hand-copied); Live Activity / island are dark

struct BoardActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: BoardActivityAttributes.self) { context in
            BoardActivityView(state: context.state, stale: context.isStale)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(BoardWords.title).font(.caption.weight(.semibold)).padding(.leading, 8)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    SnapshotTime(state: context.state, stale: context.isStale).padding(.trailing, 8)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    BoardDetails(state: context.state, stale: context.isStale).padding(.horizontal, 8).padding(.bottom, 4)
                }
            } compactLeading: {
                CompactBoard(state: context.state, stale: context.isStale, leading: true)
            } compactTrailing: {
                CompactBoard(state: context.state, stale: context.isStale, leading: false)
            } minimal: {
                BoardMark(state: context.state, stale: context.isStale)
            }
            .keylineTint(context.state.waiting > 0 ? waitColor : runColor)
        }
        .supplementalActivityFamilies([.small])
    }
}

private struct CompactBoard: View {
    let state: BoardActivityAttributes.ContentState
    let stale: Bool
    let leading: Bool

    var body: some View {
        if #available(iOS 27.0, *) {
            WidthAwareCompact(state: state, stale: stale, leading: leading)
        } else {
            RegularCompact(state: state, stale: stale, leading: leading)
        }
    }
}

@available(iOS 27.0, *)
private struct WidthAwareCompact: View {
    @Environment(\.isDynamicIslandLimitedInWidth) private var limited
    let state: BoardActivityAttributes.ContentState
    let stale: Bool
    let leading: Bool

    var body: some View {
        if limited {
            if leading { BoardMark(state: state, stale: stale) }
        } else {
            RegularCompact(state: state, stale: stale, leading: leading)
        }
    }
}

private struct RegularCompact: View {
    let state: BoardActivityAttributes.ContentState
    let stale: Bool
    let leading: Bool

    var body: some View {
        // Each regular-width region owns its count, including zero. BoardMark summarizes both.
        if state.at <= 0 || stale {
            BoardMark(state: state, stale: stale)
        } else {
            let value = leading ? state.waiting : state.running
            HStack(spacing: 4) {
                CountIcon(waiting: leading)
                Text(value > 99 ? "99+" : String(value)).monospacedDigit()
            }
            .font(.system(size: 16, weight: .semibold))
            .fixedSize()
            .foregroundStyle(leading ? waitColor : runColor)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(leading ? BoardWords.waitCount(value) : BoardWords.runCount(value))
        }
    }
}

/// A ticket with its count printed inside — never a percentage or a shrunken three-digit number.
private struct BoardMark: View {
    let state: BoardActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        Group {
            if state.at <= 0 || stale {
                Image(systemName: "clock").font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(.white)
            } else if state.waiting > 0 {
                TicketShape().fill(waitColor)
                    .frame(width: 24, height: 19)
                    .overlay {
                        Text(state.waiting > 99 ? "99+" : String(state.waiting))
                            .font(.system(size: 13, weight: .bold)).monospacedDigit()
                            .foregroundStyle(.black)
                    }
            } else {
                Image(systemName: "rectangle.split.3x1")
                    .font(.system(size: 19, weight: .semibold))
                    .foregroundStyle(state.running > 0 ? runColor : .white)
            }
        }
        .frame(width: 28, height: 28)
        .accessibilityLabel(state.at <= 0 ? BoardWords.unavailable : stale ? BoardWords.lastSync : "\(BoardWords.waitCount(state.waiting)), \(BoardWords.runCount(state.running))")
    }
}

private struct TicketShape: Shape {
    func path(in rect: CGRect) -> Path {
        let r: CGFloat = 2.5
        var path = Path()
        path.move(to: CGPoint(x: 3, y: 0))
        path.addLine(to: CGPoint(x: rect.maxX - 3, y: 0))
        path.addQuadCurve(to: CGPoint(x: rect.maxX, y: 3), control: CGPoint(x: rect.maxX, y: 0))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY - r))
        path.addArc(center: CGPoint(x: rect.maxX, y: rect.midY), radius: r, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: true)
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - 3))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - 3, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: 3, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: 0, y: rect.maxY - 3), control: CGPoint(x: 0, y: rect.maxY))
        path.addLine(to: CGPoint(x: 0, y: rect.midY + r))
        path.addArc(center: CGPoint(x: 0, y: rect.midY), radius: r, startAngle: .degrees(90), endAngle: .degrees(-90), clockwise: true)
        path.addLine(to: CGPoint(x: 0, y: 3))
        path.addQuadCurve(to: CGPoint(x: 3, y: 0), control: .zero)
        path.closeSubpath()
        return path
    }
}

private struct CountIcon: View {
    let waiting: Bool

    var body: some View {
        if waiting {
            TicketShape().stroke(lineWidth: 1.8).frame(width: 16, height: 12)
        } else {
            Image(systemName: "rectangle.split.3x1").font(.system(size: 16, weight: .semibold))
        }
    }
}

/// Omit the description rather than shrinking or clipping a translated count.
private struct BoardCount: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let value: Int
    let waiting: Bool

    var body: some View {
        HStack(spacing: 5) {
            CountIcon(waiting: waiting).foregroundStyle(waiting ? waitColor : runColor)
            ViewThatFits(in: .horizontal) {
                if !typeSize.isAccessibilitySize {
                    Text(waiting ? BoardWords.waitCount(value) : BoardWords.runCount(value)).fixedSize()
                }
                Text(String(value)).fixedSize()
            }
        }
        .monospacedDigit()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(waiting ? BoardWords.waitCount(value) : BoardWords.runCount(value))
    }
}

private struct BoardActivityView: View {
    @Environment(\.activityFamily) private var family
    let state: BoardActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        if family == .small {
            VStack(alignment: .leading, spacing: 3) {
                if state.at <= 0 {
                    Text(BoardWords.unavailable)
                } else {
                    BoardCount(value: state.waiting, waiting: true).foregroundStyle(waitColor)
                    if stale {
                        SnapshotTime(state: state, stale: true)
                    } else {
                        BoardCount(value: state.running, waiting: false).foregroundStyle(runColor)
                    }
                }
            }
            .font(.headline).monospacedDigit().lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 10)
            .widgetURL(state.cardId.flatMap { URL(string: "digitaq-dev-watch://board/\($0)") })
        } else {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(BoardWords.title).font(.caption.weight(.semibold))
                    Spacer(minLength: 4)
                    SnapshotTime(state: state, stale: stale)
                }
                BoardDetails(state: state, stale: stale)
            }
            .padding(14)
        }
    }
}

private struct BoardDetails: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var typeSize
    let state: BoardActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if state.at <= 0 {
                Text(BoardWords.unavailable).font(.headline)
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        waiting
                        Spacer(minLength: 0)
                        running
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        waiting
                        running
                    }
                }
                if !typeSize.isAccessibilitySize && state.waiting == 0 && state.running == 0 {
                    Text(BoardWords.idle).font(.subheadline.weight(.medium))
                } else if !typeSize.isAccessibilitySize && !state.latest.isEmpty {
                    Text("\(BoardWords.recent) · \(state.latest)")
                        .font(.subheadline.weight(.medium))
                        .lineLimit(1).truncationMode(.tail).privacySensitive()
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var waiting: some View {
        BoardCount(value: state.waiting, waiting: true)
            .font(.title3.weight(.semibold)).monospacedDigit()
            .foregroundStyle(colorScheme == .dark ? waitColor : .primary)
    }

    private var running: some View {
        BoardCount(value: state.running, waiting: false)
            .font(.subheadline.weight(.semibold)).monospacedDigit()
            .foregroundStyle(colorScheme == .dark ? runColor : .secondary)
    }
}

private struct SnapshotTime: View {
    let state: BoardActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        if state.at > 0 {
            HStack(spacing: 3) {
                if stale { Image(systemName: "clock") }
                Text(stale ? BoardWords.lastSync : BoardWords.asOf)
                Text(Date(timeIntervalSince1970: TimeInterval(state.at)), style: .time)
            }
            .font(.caption.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
        }
    }
}

@main
struct DigitaqDevWidgets: WidgetBundle {
    var body: some Widget {
        BoardActivityWidget()
        WaitingWidget()
        WatchMicrophoneWidget()
        T114SayControl()
        T491IdeaControl()
        T114RecordActivity()
    }
}

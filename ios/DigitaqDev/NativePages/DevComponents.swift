// Developer 自有的几件小组件：素材库共用包（DigitaqNativeKit）还没有的，页面卡用到。
// 不是共用包的拷贝（名字不在共用包里）；第三个 App 要用时再收进素材库（见交回里的待办）。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

enum DevTint {
    /// 主动作／选中着色（原 KitCapsule 的 prominent／selected 样式取这个色）。
    static let accent = Color(uiColor: DigitaqChatKit.KitColor.accentFill)
}

/// 标签角标（素材库 ui.badge 的文字版，`.kit-tag-badge`）：号码、类型、状态用。tint 是文字色，底是它的淡色。
struct KitTagBadge: View {
    let text: String
    let icon: String?
    let tint: UIColor
    init(_ text: String, icon: String? = nil, tint: UIColor = DigitaqChatKit.KitColor.ink2Ink) { self.text = text; self.icon = icon; self.tint = tint }
    var body: some View {
        HStack(spacing: 3) {
            if let icon { Image(systemName: icon).font(.caption2) }
            Text(text).font(.caption.weight(.semibold)).lineLimit(1)
        }
        .foregroundStyle(Color(uiColor: tint))
        .padding(.horizontal, 8).padding(.vertical, 2)
        .background(Capsule().fill(Color(uiColor: tint).opacity(0.14)))
    }
}

/// 胶囊输入框（形状法则：能输入的控件一律胶囊，圆角＝高度一半）。secure＝密码框，右端带显示／隐藏。
struct KitTextField: View {
    let title: String
    @Binding var text: String
    let secure: Bool
    let showLabel: String
    let hideLabel: String
    @State private var revealed = false
    @FocusState private var focused: Bool

    init(_ title: String, text: Binding<String>, secure: Bool = false, showLabel: String = "显示", hideLabel: String = "隐藏") {
        self.title = title; self._text = text; self.secure = secure; self.showLabel = showLabel; self.hideLabel = hideLabel
    }

    var body: some View {
        HStack(spacing: 8) {
            Group {
                if secure && !revealed { SecureField(title, text: $text) } else { TextField(title, text: $text) }
            }
            .focused($focused)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .textContentType(secure ? .password : .username)
            if secure {
                Button { revealed.toggle() } label: { Image(systemName: revealed ? "eye.slash" : "eye").foregroundStyle(.secondary) }
                    .buttonStyle(.plain).accessibilityLabel(revealed ? hideLabel : showLabel)
            }
        }
        .padding(.horizontal, 16).frame(minHeight: KitChrome.capsuleHeight)
        .glassEffect(.regular, in: Capsule())
        .contentShape(Capsule())
        .onTapGesture { focused = true }
    }
}

/// 分段条（素材库 ui.progress）：每段一个占比（0–1，各段之和不超过 1）和颜色；底是淡色槽。额度合计条、各账户条共用。
struct KitBar: View {
    struct Segment: Identifiable {
        let id = UUID()
        let fraction: Double
        let color: Color
        init(_ fraction: Double, _ color: Color) { self.fraction = fraction; self.color = color }
    }
    let segments: [Segment]
    let height: CGFloat
    init(segments: [Segment], height: CGFloat = 8) { self.segments = segments; self.height = height }
    init(fraction: Double, color: Color, height: CGFloat = 8) { self.init(segments: [Segment(fraction, color)], height: height) }
    var body: some View {
        Capsule().fill(Color.secondary.opacity(0.18)).frame(height: height)
            .overlay(alignment: .leading) {
                GeometryReader { g in
                    HStack(spacing: 0) {
                        ForEach(segments) { s in Rectangle().fill(s.color).frame(width: g.size.width * CGFloat(max(0, min(1, s.fraction)))) }
                    }
                    .clipShape(Capsule())
                }
            }
    }
}

/// 中间省略（素材库 ui.middle-ellipsis）：在最后一个分隔符（默认 @）前断开，前半段放不下就缩成「…」，后半段始终完整；点一下展开全文。
struct KitMiddleEllipsis: View {
    let text: String
    let separator: Character
    @State private var full = false
    init(_ text: String, separator: Character = "@") { self.text = text; self.separator = separator }
    var body: some View {
        let cut = text.lastIndex(of: separator)
        Group {
            if full || cut == nil || cut == text.startIndex {
                Text(text).lineLimit(full ? nil : 1).truncationMode(.middle)
            } else if let cut {
                HStack(spacing: 0) {
                    Text(String(text[..<cut])).lineLimit(1).truncationMode(.tail)
                    Text(String(text[cut...])).lineLimit(1).fixedSize()
                }
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { full.toggle() }
        .accessibilityLabel(text)
        .accessibilityAddTraits(.isButton)
    }
}

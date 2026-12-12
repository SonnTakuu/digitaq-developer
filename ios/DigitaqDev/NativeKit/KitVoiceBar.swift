// 素材库原生版：录音波形条＋话筒键手势（ui.input-bar 的 kitVoiceWave／kitVoiceRelease／kitVoiceMove 的 SwiftUI 版，T-485）。
// 网页正本：components/input-bar/input-bar.js。照它：一条 3pt 宽的竖条配 5pt 宽的格子，条数随条宽变；高度＝8%＋电平×92%，
// 没有声音（电平在底）时一排矮条＝平的；最新的电平在最右。手势：按下马上进「锁定录音」样子；按满 KIT_VOICE_TAP（1 秒）还没松＝按住说话
// （松手发出；上滑过锁定线＝锁定；左滑过取消线＝取消）；不满 1 秒松手＝点一下＝持续录音（停下后手动发）。
import SwiftUI

/// 波形走向（T-494）：.horizontal＝横排，最新的在右；.vertical＝竖排（放侧边竖轴），条是横条、电平写进宽度，最新的在下、由下往上走。
enum KitVoiceAxis { case horizontal, vertical }

/// 录音波形条。levels＝0…1 的电平，最新的在最后；不够条数的一头补矮条。
/// leadingFade＝起头一端的渐隐长度（pt，缺省 24，横排＝左缘，照网页 .imlv 的 mask: linear-gradient(90deg, transparent, #000 24px)；竖排＝上缘，网页缺省 6px，宿主传 6；0＝不渐隐）。
/// axis＝.vertical 时同一算法转 90°：条数按高度、宽度＝8%＋电平×92%、居中，最新的在下（照网页 .imlv.v）。
struct KitVoiceWave: View {
    let levels: [Float]
    var tint: Color = .red
    var leadingFade: CGFloat = 24
    var axis: KitVoiceAxis = .horizontal
    static let bar: CGFloat = 3, pitch: CGFloat = 5

    var body: some View {
        Canvas { ctx, size in
            if axis == .vertical { drawVertical(ctx, size); return }
            let n = max(1, Int((size.width + 2) / Self.pitch))
            let used = CGFloat(n) * Self.pitch - 2
            let x0 = max(0, size.width - used)            // 条数取整后的余量留在左边，条贴右
            for j in 0..<n {
                let i = levels.count - n + j
                let a: CGFloat = i >= 0 && i < levels.count ? CGFloat(min(1, max(0, levels[i]))) : -1
                let frac = a < 0 ? 0.08 : 0.08 + a * 0.92
                let h = max(Self.bar, size.height * frac)
                let r = CGRect(x: x0 + CGFloat(j) * Self.pitch, y: (size.height - h) / 2, width: Self.bar, height: h)
                ctx.fill(Path(roundedRect: r, cornerRadius: Self.bar / 2), with: .color(tint))
            }
        }
        .mask {
            if leadingFade > 0 {
                if axis == .vertical {
                    VStack(spacing: 0) {
                        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
                            .frame(height: leadingFade)
                        Rectangle()
                    }
                } else {
                    HStack(spacing: 0) {
                        LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
                            .frame(width: leadingFade)
                        Rectangle()
                    }
                }
            } else {
                Rectangle()
            }
        }
        .accessibilityHidden(true)
    }

    /// 竖排：同一算法转 90°。条数按高度取整，余量留在上边，条贴下；最新的电平在最下。
    private func drawVertical(_ ctx: GraphicsContext, _ size: CGSize) {
        let n = max(1, Int((size.height + 2) / Self.pitch))
        let used = CGFloat(n) * Self.pitch - 2
        let y0 = max(0, size.height - used)
        for j in 0..<n {
            let i = levels.count - n + j
            let a: CGFloat = i >= 0 && i < levels.count ? CGFloat(min(1, max(0, levels[i]))) : -1
            let frac = a < 0 ? 0.08 : 0.08 + a * 0.92
            let w = max(Self.bar, size.width * frac)
            let r = CGRect(x: (size.width - w) / 2, y: y0 + CGFloat(j) * Self.pitch, width: w, height: Self.bar)
            ctx.fill(Path(roundedRect: r, cornerRadius: Self.bar / 2), with: .color(tint))
        }
    }
}

/// 竖排录音胶囊（`ui.input-bar.voice` 的 Rc.axis="v"，T-494，产品决定 定）：放侧边竖轴。
/// 自上而下：删除｜红字计时｜波形（由下往上走，上缘渐隐）｜发送。竖轴高度有限，不放停止键和红点（红字计时在走＝在录；要停就发送或删除）。
/// 宽 width（缺省 44＝网页 --imv-w 缺省 --ctl）、高＝父给的高度；两端圆钮 button（缺省 34＝--imv-b）、件间距 gap（缺省 6＝--imv-g）；
/// 空档紧时把 button／gap 调小给波形让高度（T-494 在 130pt 空档里用 30／3，波形约 28pt、6 条）。
/// 颜色、图标、用词由宿主传：tint＝删除、计时、波形的红字色；sendTint＝发送钮底色。玻璃质感用系统玻璃，不另画底。
struct KitVoiceCapsuleV: View {
    let levels: [Float]
    let seconds: TimeInterval
    var width: CGFloat = 44
    var button: CGFloat = 34
    var gap: CGFloat = 6
    var tint: Color = .red
    var sendTint: Color = .accentColor
    var deleteLabel: String = "Delete"
    var sendLabel: String = "Send"
    let onDelete: () -> Void
    let onSend: () -> Void

    static func clock(_ t: TimeInterval) -> String {
        let s = max(0, Int(t)); return String(format: "%d:%02d", s / 60, s % 60)
    }

    var body: some View {
        VStack(spacing: gap) {
            // 点按区＝圆钮本身：用点按手势而不是 Button——Button 在触摸屏上会把命中区向外放宽，
            // 会吃掉紧挨着的时长标签上半部（T-494 返修）。
            Image(systemName: "trash").font(.system(size: button * 0.5, weight: .semibold))
                .foregroundStyle(tint).frame(width: button, height: button).contentShape(Circle())
                .onTapGesture(perform: onDelete)
                .accessibilityElement().accessibilityLabel(deleteLabel).accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, onDelete)
            Text(Self.clock(seconds)).font(.system(size: 12, weight: .semibold).monospacedDigit())
                .foregroundStyle(tint).lineLimit(1).minimumScaleFactor(0.7)
                .contentShape(Rectangle()).onTapGesture {}   // 时长标签自己接住触摸，点了什么都不做
            KitVoiceWave(levels: levels, tint: tint, leadingFade: 6, axis: .vertical)
                .frame(width: width * 0.6).frame(maxHeight: .infinity)
            Image(systemName: "arrow.up").font(.system(size: button * 0.5, weight: .bold))
                .foregroundStyle(.white).frame(width: button, height: button)
                .background(sendTint, in: Circle()).contentShape(Circle())
                .onTapGesture(perform: onSend)
                .accessibilityElement().accessibilityLabel(sendLabel).accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, onSend)
        }
        .padding(.vertical, (width - button) / 2)
        .frame(width: width)
        .glassEffect(.regular, in: Capsule())
    }
}

enum KitVoiceRelease { case tap, send, lock, cancel }

/// 话筒键手势：挂在话筒键上（键本身用 allowsHitTesting(false) 只当画面）。
struct KitVoiceKeyGesture: ViewModifier {
    var tapSeconds: TimeInterval = 1
    var lockDistance: CGFloat = 56
    var cancelDistance: CGFloat = 96
    let onPress: () -> Void
    let onHold: () -> Void
    let onMove: (_ lock: CGFloat, _ cancel: CGFloat) -> Void
    /// heldSeconds：按住的时长（含一直按着的）。
    let onEnd: (KitVoiceRelease, _ heldSeconds: TimeInterval) -> Void

    @State private var downAt: Date?
    @State private var held = false
    @State private var decided = false
    @State private var holdTask: Task<Void, Never>?
    /// 手指在键上＝true；手势结束或被系统取消（来电、控制中心抢走、视图消失）都会自动回 false。
    @GestureState private var touching = false

    func body(content: Content) -> some View {
        content
        .onChange(of: touching) { _, now in
            // 正常松手时 onEnded 已先清了 downAt，这里什么都不做；还有 downAt＝被系统取消了。
            if !now, downAt != nil { cancelledBySystem() }
        }
        .onDisappear { if downAt != nil { cancelledBySystem() } }   // 按着时视图被移走：手势没有 onEnded，也要复位
        .gesture(
            DragGesture(minimumDistance: 0)
                .updating($touching) { _, state, _ in state = true }
                .onChanged { v in
                    if downAt == nil {
                        downAt = Date(); held = false; decided = false
                        onPress()
                        holdTask = Task { @MainActor in
                            try? await Task.sleep(for: .seconds(tapSeconds))
                            guard !Task.isCancelled, downAt != nil, !decided else { return }
                            held = true; onHold()
                        }
                    }
                    guard held, !decided else { return }
                    let dx = min(0, v.translation.width), dy = min(0, v.translation.height)
                    let up = -dy >= -dx
                    let lock = up ? min(1, -dy / lockDistance) : 0
                    let cancel = up ? 0 : min(1, -dx / cancelDistance)
                    onMove(lock, cancel)
                    if lock >= 1 { decided = true; onEnd(.lock, Date().timeIntervalSince(downAt ?? Date())) }
                    else if cancel >= 1 { decided = true; onEnd(.cancel, Date().timeIntervalSince(downAt ?? Date())) }
                }
                .onEnded { _ in
                    holdTask?.cancel(); holdTask = nil
                    let secs = Date().timeIntervalSince(downAt ?? Date())
                    let wasDecided = decided
                    downAt = nil
                    if wasDecided { held = false; return }
                    let kind: KitVoiceRelease = secs < tapSeconds ? .tap : .send
                    held = false
                    onEnd(kind, secs)
                }
        )
    }

    /// 照网页 pointercancel：录满 0.5 秒算锁定（.lock），不满的也给 .lock 并带 heldSeconds，由宿主按 <0.5 秒当 short 丢弃。
    private func cancelledBySystem() {
        holdTask?.cancel(); holdTask = nil
        let secs = Date().timeIntervalSince(downAt ?? Date())
        let wasDecided = decided
        downAt = nil; held = false; decided = false
        if wasDecided { return }
        onEnd(.lock, secs)
    }
}

extension View {
    /// 话筒键手势（点一下＝持续录音；按住＝松手发出，上滑锁定、左滑取消）。
    func kitVoiceKey(onPress: @escaping () -> Void, onHold: @escaping () -> Void,
                     onMove: @escaping (CGFloat, CGFloat) -> Void,
                     onEnd: @escaping (KitVoiceRelease, TimeInterval) -> Void) -> some View {
        modifier(KitVoiceKeyGesture(onPress: onPress, onHold: onHold, onMove: onMove, onEnd: onEnd))
    }
}

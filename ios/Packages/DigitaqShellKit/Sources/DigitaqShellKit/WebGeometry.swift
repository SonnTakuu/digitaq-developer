import UIKit

@MainActor
public enum WebGeometry {
    public struct WindowControls: Equatable {
        public init() {}
        public var w: CGFloat = 0, h: CGFloat = 0
        public var trailing: CGFloat = 0, bottom: CGFloat = 0, rowMid: CGFloat = 0, corner: CGFloat = 0
        public var dict: [String: Any] { ["w": w, "h": h, "trailing": trailing, "bottom": bottom, "rowMid": rowMid, "corner": corner] }
    }

    /// iPad 窗口模式（窗口比屏幕小）：
    /// - 左上：带水平角适配的 margins 左缘（窗口控制按钮右侧，WWDC25 282）→ w；竖向角适配的 margins 上缘（按钮下方）→ h；
    ///   系统给窗口控制按钮留的那一条在普通安全区上缘和竖向角适配安全区上缘之间，取中线 → rowMid（顶部按钮行与系统按钮居中对齐）。
    /// - 右下：拉伸角沿窗口圆角，系统没有单独的区域 API；取窗口圆角半径（containerConcentric 量到的，iOS 26 UICornerConfiguration）
    ///   与 margins 右 / 下缘的较大值 → trailing / bottom，让输入条整个落在圆角方块之外。
    public static func windowControls(in view: UIView) -> WindowControls {
        var r = WindowControls()
        if view.traitCollection.userInterfaceIdiom == .pad, let window = view.window,
           let scene = window.windowScene, window.bounds.size != scene.screen.bounds.size {
            let horizontal: UIEdgeInsets = view.edgeInsets(for: .margins(cornerAdaptation: .horizontal))
            let vertical: UIEdgeInsets = window.edgeInsets(for: .margins(cornerAdaptation: .vertical))
            let verticalSafe: UIEdgeInsets = window.edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
            let corner: CGFloat = windowCornerRadius(in: view)
            r.w = horizontal.left
            r.h = vertical.top
            r.rowMid = (window.safeAreaInsets.top + verticalSafe.top) / 2
            r.corner = corner
            r.trailing = max(horizontal.right, corner)
            r.bottom = max(vertical.bottom, corner)
            return r
        }
        for v in [view.window, view].compactMap({ $0 }) {
            let base = v.safeAreaInsets
            let hz = v.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
            let vt = v.edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
            // 只认左上角：网页的页头左侧按钮在左上，右侧不处理
            if hz.left - base.left > 0.5 { r.w = max(r.w, (hz.left).rounded(.up)) }
            r.h = max(r.h, (vt.top - base.top > 0.5 ? vt.top : base.top).rounded(.up))
        }
        // 以左缘被推开为准：没有推开 = 没有按钮，整组报 0（网页据此完全不动）；h 给网页参考（竖向没推开时取普通安全区上缘）
        if r.w == 0 { return WindowControls() }
        return r
    }

    private static let cornerProbeTag = 0x7106

    /// 窗口右下角的圆角半径：一个隐藏的探针贴在右下角，圆角设成与容器同心（containerConcentric），系统给出的半径即窗口圆角。
    static func windowCornerRadius(in view: UIView) -> CGFloat {
        if let probe = view.viewWithTag(cornerProbeTag) { return probe.effectiveRadius(corner: .bottomRight) }
        let side: CGFloat = 120
        let probe = UIView(frame: CGRect(x: view.bounds.maxX - side, y: view.bounds.maxY - side, width: side, height: side))
        probe.tag = cornerProbeTag
        probe.isHidden = true
        probe.isUserInteractionEnabled = false
        probe.autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin]
        probe.cornerConfiguration = .corners(radius: .containerConcentric())
        view.addSubview(probe)
        return probe.effectiveRadius(corner: .bottomRight)
    }

}

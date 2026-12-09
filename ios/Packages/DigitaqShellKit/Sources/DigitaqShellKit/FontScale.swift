// DigitaqShellKit: native font size = system Dynamic Type × the page's font level (T-071).
import UIKit

/// 原生部件的字号＝系统动态字体倍率 × 用户在设置›外观›字号里选的档（T-071）。
/// 与网页同一套算法：系统倍率＝`-apple-system-body`÷17，钳在 0.85–1.4；档位倍率与网页 FZM 一致。
/// 网页在启动和换档时发 `webkit.messageHandlers.nwebFontLevel.postMessage({level: 0–3})`，存本设备，下次启动先用它。
@MainActor
public enum FontScale {
    /// 档位或系统字号变了（前台时立即发，不用重启）。
    public static let changed = Notification.Name("FontScale.changed")
    public static let multipliers: [CGFloat] = [0.92, 1, 1.12, 1.25]   // 小／标准／大／特大，同网页 FZM
    public static let handlerName = "nwebFontLevel"
    private static let key = "fontScale.level"

    /// 0–3，默认 1（标准）。
    public static var level: Int {
        get { min(max(UserDefaults.standard.object(forKey: key) as? Int ?? 1, 0), multipliers.count - 1) }
        set {
            let v = min(max(newValue, 0), multipliers.count - 1)
            guard v != level else { return }
            UserDefaults.standard.set(v, forKey: key)
            NotificationCenter.default.post(name: changed, object: nil)
        }
    }

    /// 系统字号相对默认（大号，正文 17）的倍率。
    public static var system: CGFloat {
        let tc = UITraitCollection(preferredContentSizeCategory: UIApplication.shared.preferredContentSizeCategory)
        return min(max(UIFont.preferredFont(forTextStyle: .body, compatibleWith: tc).pointSize / 17, 0.85), 1.4)
    }

    public static var factor: CGFloat { system * multipliers[level] }

    /// 写死字号的地方用：`size` 是系统默认字号下的设计值。`cap` 给固定高度的控件（标签栏）封顶，免得文字撑破。
    public static func font(_ size: CGFloat, _ weight: UIFont.Weight = .regular, cap: CGFloat = .infinity) -> UIFont {
        .systemFont(ofSize: size * min(factor, cap), weight: weight)
    }

    /// 用系统文字样式的地方用：默认字号基础上乘用户档，系统字号由 UIFontMetrics 跟（配 adjustsFontForContentSizeCategory 即时跟变）。
    public static func scaled(_ style: UIFont.TextStyle, _ weight: UIFont.Weight = .regular) -> UIFont {
        let large = UITraitCollection(preferredContentSizeCategory: .large)
        let base = UIFont.preferredFont(forTextStyle: style, compatibleWith: large).pointSize
        return UIFontMetrics(forTextStyle: style).scaledFont(for: .systemFont(ofSize: base * multipliers[level], weight: weight))
    }

    /// 档位或系统字号变了时回调（前台）。
    @discardableResult
    public static func observe(_ block: @escaping () -> Void) -> [NSObjectProtocol] {
        [changed, UIContentSizeCategory.didChangeNotification].map {
            NotificationCenter.default.addObserver(forName: $0, object: nil, queue: .main) { _ in MainActor.assumeIsolated { block() } }
        }
    }
}

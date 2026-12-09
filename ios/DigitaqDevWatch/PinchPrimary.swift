// T-394 ⑤: 捏两下（双指轻点两下）当这一屏的主要动作。watchOS 11+，Series 9 / Ultra 2 及以上（型号 Watch7,x 起）。
// 一屏只让一颗按钮 primary；旧表不挂手势、不显示提示语，界面和照常点按钮完全一样。
import SwiftUI

enum Pinch {
    static let supported: Bool = {
        guard #available(watchOS 11, *) else { return false }
        var model = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] ?? ""
        if model.isEmpty {
            var size = 0
            sysctlbyname("hw.machine", nil, &size, nil, 0)
            var raw = [CChar](repeating: 0, count: max(size, 1))
            if size > 0 { sysctlbyname("hw.machine", &raw, &size, nil, 0); model = String(cString: raw) }
        }
        guard model.hasPrefix("Watch"), let major = Int(model.dropFirst(5).prefix { $0.isNumber }) else { return false }
        return major >= 7
    }()
    /// 提示语前 3 次显示（次数存本机）。
    static let hintLimit = 3
    static func hintShown(_ key: String) -> Bool { UserDefaults.standard.integer(forKey: "pinchHint." + key) < hintLimit }
    static func hintUsed(_ key: String) { UserDefaults.standard.set(UserDefaults.standard.integer(forKey: "pinchHint." + key) + 1, forKey: "pinchHint." + key) }
}

extension View {
    /// `primary`：为真且表支持时挂 `.handGestureShortcut(.primaryAction)`；同一屏只允许一颗为真。
    func pinchPrimary(_ primary: Bool) -> some View {
        handGestureShortcut(.primaryAction, isEnabled: primary && Pinch.supported)
    }
}

/// 前 3 次的灰色提示语；不支持的表什么也不画。
struct PinchHint: View {
    let key: String, text: String
    @State private var show = Pinch.supported && Pinch.hintShown("")
    var body: some View {
        if Pinch.supported && show {
            Text(text).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                .padding(.horizontal, 10).padding(.vertical, 3)
                .glassEffect(.regular, in: .capsule)   // 压在内容上也读得清
                .task { Pinch.hintUsed(key) }
        }
    }
    init(key: String, text: String) { self.key = key; self.text = text; _show = State(initialValue: Pinch.supported && Pinch.hintShown(key)) }
}

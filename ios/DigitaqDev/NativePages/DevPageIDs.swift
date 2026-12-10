// Developer 的原生页清单（页编号、开关键前缀、启动参数名）。共用包不含任何系列的页名，由本系列启动时给。
// 开关键前缀与启动参数同合并前（dq.native.page.<编号>、-DQNativePages），所以开关值不丢。
import DigitaqNativeKit

extension NativePageID {
    static let board = NativePageID("board", title: "看板首页")
    static let ticket = NativePageID("ticket", title: "工单窗口")
    static let release = NativePageID("release", title: "版本页")
    static let activity = NativePageID("activity", title: "动态页与总结页")
    static let rules = NativePageID("rules", title: "规则库页")
    static let kit = NativePageID("kit", title: "素材库页")
    static let proto = NativePageID("proto", title: "原型页")
    static let chat = NativePageID("chat", title: "对话页")
    static let panels = NativePageID("panels", title: "简报、运行状况与额度面板")
    static let overlays = NativePageID("overlays", title: "弹层组")
    static let settings = NativePageID("settings", title: "登录与设置")
    static let all: [NativePageID] = [.board, .ticket, .release, .activity, .rules, .kit, .proto, .chat, .panels, .overlays, .settings]
}

@MainActor enum DevNativePages {
    static func configure() {
        NativePages.configure(ids: NativePageID.all, keyPrefix: "dq.native.page.", launchArgument: "DQNativePages", openArgument: nil)
    }
}

import UIKit
import WebKit

/// T-434：网页里选中文字后，页面要的动作放进系统自己的选中菜单（拷贝／查询那一排），不在选区旁另画浮条。
/// 页面用桥消息 `selection.actions` 报「现在选区能做哪些动作」（id＋标题），这里在系统菜单最前面加这几项；点了回调 `onSelectionAction(id)`，
/// 外壳再把 `selection.action {id}` 事件交回页面。选区没了页面会报空表，菜单就回到系统原样。拷贝等系统已有的项不重复做。
@MainActor
public final class SelectionMenuWebView: WKWebView {
    public struct Item: Equatable { public let id: String; public let title: String
        public init(id: String, title: String) { self.id = id; self.title = title } }
    public private(set) var selectionItems: [Item] = []
    public var onSelectionAction: ((String) -> Void)?

    public func setSelectionItems(_ items: [Item]) {
        guard items != selectionItems else { return }
        selectionItems = items
        UIMenuSystem.context.setNeedsRebuild()
        UIMenuSystem.main.setNeedsRebuild()
    }

    public override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .context || builder.system == .main, !selectionItems.isEmpty else { return }
        let actions: [UIMenuElement] = selectionItems.map { item in
            UIAction(title: item.title, image: UIImage(systemName: "quote.opening")) { [weak self] _ in self?.onSelectionAction?(item.id) }
        }
        let group = UIMenu(title: "", identifier: UIMenu.Identifier("digitaq.selection.actions"), options: .displayInline, children: actions)
        if builder.menu(for: .standardEdit) != nil { builder.insertChild(group, atStartOfMenu: .standardEdit) }
        else { builder.insertSibling(group, beforeMenu: .share) }
    }
}

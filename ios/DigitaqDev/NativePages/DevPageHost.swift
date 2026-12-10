// T-431 原生页面的宿主：开关、登记、打开／关闭、跟网页地址、调试菜单里的开关列表。
// 骨架（开关、页面框、接口层、共用组件）在素材库共用包 DigitaqNativeKit（ios/KIT_NATIVE_PIN 钉版本，scripts/kit_native_fetch.sh 取出）；各页界面放在本目录下各自的子目录，
// 在 registerAll() 里各加一行登记。开关全关（默认）时这里每个入口第一步就返回，App 行为与没有原生页时一样。
import DigitaqNativeKit
import SwiftUI
import UIKit
import WebKit

@MainActor
enum NativePageHost {
    /// 与网页同一后端、同一登录（读 WKWebView 的 nweb_sid）。
    static let api: PageAPI = {
        let api = PageAPI.webSession(base: ShellConfig.serverOrigin)
        api.onUnauthorized = { Task { @MainActor in NativePageHost.session.markUnauthorized() } }
        return api
    }()
    static let session: PageSession = {
        let s = PageSession(base: ShellConfig.serverOrigin)
        s.onSignedOut = { NativePageHost.signedOut() }
        return s
    }()

    private static var registered = false
    private static weak var host: WebViewController?
    private static weak var presented: UIViewController?
    private static var presentedID: NativePageID?
    private static var urlWatch: NSKeyValueObservation?
    private static var lastRouted: String?

    /// 页面卡在这里各加一行。route：站内路径（path＋?query＋#hash）→ 参数，nil＝不归这页；tab：顶层标签页才给。例：
    /// `NativePageRegistry.register(.release, tab: ("版本", "shippingbox"), route: { $0.hasPrefix("/#release") ? [:] : nil }) { ReleasePage(ctx: $0) }`
    static func registerAll() {
        guard !registered else { return }
        registered = true
        // 看板首页：网页地址是站根（可带 ?lang 等无关参数），别的页（?cbpage=、#…、?card=…）不归它。
        NativePageRegistry.register(.board, tab: ("看板", "square.grid.2x2"), route: { path in
            let parts = path.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
            guard parts.first == "/", !path.contains("#") else { return nil }
            let other = ["cbpage=", "card=", "ticket=", "mention=", "kit=", "kitdoc=", "view=", "rule=", "cb="]
            let query = parts.count > 1 ? String(parts[1]) : ""
            if other.contains(where: { query.contains($0) }) && !query.contains("cbpage=board") { return nil }
            return [:]
        }) { BoardPage(ctx: $0) }
        // 工单窗口（T-431）：网页地址带 ?ticket=T-nnn（点推送、点看板上的工单都走这条）。带 nativeOff=1 的是「在网页版打开」，不接。
        NativePageRegistry.register(.ticket, route: TicketRoute.params) { TicketPage(ctx: $0) }
        // 版本页（T-431）：网页地址 ?cbpage=rel 走到这里就改开原生页
        NativePageRegistry.register(.release, tab: ("版本", "shippingbox"),
                                    route: { $0.contains("cbpage=rel") ? [:] : nil }) { ReleasePage(ctx: $0) }
        // 规则库页（T-431）：网页地址 ?cbpage=rules[&rule=<文件>][&mention=<编号>][&view=text]
        NativePageRegistry.register(.rules, route: { path in
            guard let q = path.firstIndex(of: "?"), let items = URLComponents(string: String(path[q...]))?.queryItems,
                  items.contains(where: { $0.name == "cbpage" && $0.value == "rules" }) else { return nil }
            return Dictionary(items.compactMap { i in i.value.map { (i.name, $0) } }, uniquingKeysWith: { a, _ in a })
        }) { RulesPage(ctx: $0) }
        // 素材库页：网页地址里 cbpage=kit 就接管（设计规范阅读 kitdoc 仍走网页）。参数 kit／kitzone／kitview 照网页。
        NativePageRegistry.register(.kit, tab: nil, route: { path in
            guard let items = URLComponents(string: "https://x" + path)?.queryItems, items.contains(where: { $0.name == "cbpage" && $0.value == "kit" }),
                  !items.contains(where: { $0.name == "kitdoc" }) else { return nil }
            return Dictionary(items.compactMap { i in i.value.map { (i.name, $0) } }, uniquingKeysWith: { a, _ in a })
        }) { KitPage(ctx: $0) }
        // 动态页与总结页（T-431）：网页里是首页的两个页面 /?cbpage=feed、/?cbpage=digest。
        NativePageRegistry.register(.activity, route: { path in
            guard let q = path.firstIndex(of: "?") else { return nil }
            let query = path[path.index(after: q)...].split(separator: "#", omittingEmptySubsequences: false).first.map(String.init) ?? ""
            let items = URLComponents(string: "x?" + query)?.queryItems
            guard let v = items?.first(where: { $0.name == "cbpage" })?.value, v == "feed" || v == "digest" else { return nil }
            return ["page": v]
        }) { ActivityPage(ctx: $0) }
        // 原型页：网页地址 /#proto（可带 /<对话 id>）；打磨对话本身的设计器仍在网页里。
        NativePageRegistry.register(.proto, tab: nil, route: { path in
            guard path.hasPrefix("/#proto") else { return nil }
            let id = path.dropFirst("/#proto".count).drop(while: { $0 == "/" })
            return id.isEmpty ? [:] : ["id": String(id)]
        }) { ProtoPage(ctx: $0) }
        // 弹层组（T-431）：网页地址里 cbpage=overlays 接管。灵感列表为底，P1 详情、P2 新项目框、P3 输入条号提示、P4 通知条。
        NativePageRegistry.register(.overlays, tab: nil, route: { path in
            guard let items = URLComponents(string: "https://x" + path)?.queryItems, items.contains(where: { $0.name == "cbpage" && $0.value == "overlays" }) else { return nil }
            return [:]
        }) { OverlaysPage(ctx: $0) }
        // 简报、运行状况与额度面板（T-431）：网页地址里 cbpage=digest 就接管。运行状况弹层、额度面板在这页里，没有单独的地址。
        NativePageRegistry.register(.panels, tab: nil, route: { path in
            guard let items = URLComponents(string: "https://x" + path)?.queryItems, items.contains(where: { $0.name == "cbpage" && $0.value == "digest" }) else { return nil }
            return [:]
        }) { PanelsPage(ctx: $0) }
        // 登录与设置：网页地址 /settings… 就接管；未登录时宿主也开它（登录页），见 signedOut()。
        NativePageRegistry.register(.settings, tab: nil, route: { path in
            path == "/settings" || path.hasPrefix("/settings/") || path.hasPrefix("/settings?") ? ["path": path] : nil
        }) { SettingsPage(ctx: $0) }
    }

    // MARK: 外壳接入（WebViewController 调）

    /// viewDidLoad 里调一次：登记各页、跟网页地址（开关开着的页走到它的路径就改开原生页）。
    static func attach(_ host: WebViewController) {
        self.host = host
        DevNativePages.configure()
        registerAll()
        #if DEBUG
        NativePages.shared.applyLaunchOverride()
        #endif
        if NativePages.shared.isOn(.settings) { watchLogin() }
        urlWatch = host.webView.observe(\.url, options: [.new]) { webView, _ in
            DispatchQueue.main.async { NativePageHost.route(webView.url) }
        }
    }

    #if DEBUG
    /// `-DQNativePageOpen <编号>`：启动后直接打开那一页（那一页的开关要开着，可配 `-DQNativePages <编号>`）。截图比对用。
    static func openAtLaunch() {
        guard let raw = ShellConfig.launchArgument("DQNativePageOpen") else { return }
        // 可写成 `ticket:T-001`：冒号后是这一页的主参数（键名＝页编号）。
        let parts = raw.split(separator: ":", maxSplits: 1).map(String.init)
        let id = NativePageID(rawValue: parts[0])
        let params = parts.count > 1 ? [parts[0]: parts[1]] : [:]
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { open(id, params: params) }
    }
    #endif

    /// 点推送：开关开着的页能接这条路径就开原生页。全关时 false。
    static func openPath(_ path: String) -> Bool {
        guard NativePages.shared.anyOn, let (id, params) = NativePageRegistry.match(path: path) else { return false }
        return open(id, params: params)
    }

    // MARK: 打开、关闭

    @discardableResult
    static func open(_ id: NativePageID, params: [String: String] = [:]) -> Bool {
        guard NativePages.shared.isOn(id), let host, host.view.window != nil else { return false }
        if let presented, presented.presentingViewController != nil {
            presented.dismiss(animated: false) { open(id, params: params) }
            return true
        }
        guard host.presentedViewController == nil else { return false }   // 别的面板（调试菜单、手表接力）开着时不抢
        session.start()
        let screen = NativePageScreen(initial: id, params: params, context: context)
        let vc = UIHostingController(rootView: screen)
        vc.modalPresentationStyle = .fullScreen
        host.present(vc, animated: true)
        presented = vc
        presentedID = id
        return true
    }

    static func close(then next: (() -> Void)? = nil) {
        guard let presented, presented.presentingViewController != nil else { next?(); return }
        presented.dismiss(animated: true) { next?() }
    }

    private static func context(_ id: NativePageID, _ params: [String: String]) -> NativePageContext {
        NativePageContext(id: id, params: params, api: api, session: session,
                          close: { close() },
                          openWeb: { path in close { openWeb(path) } },
                          openPage: { next, p, fallback in
                              if NativePages.shared.isOn(next) { close { open(next, params: p) } }
                              else if let fallback { close { openWeb(fallback) } }
                          })
    }

    private static func openWeb(_ path: String) {
        guard let host, let url = URL(string: path, relativeTo: ShellConfig.serverOrigin)?.absoluteURL, ShellConfig.isAllowed(url) else { return }
        host.webView.load(URLRequest(url: url))
    }

    /// 登录与设置开着：开着 App 就盯登录态，没登录（冷启动、退出、401）就开原生登录页。
    private static func watchLogin() {
        session.start()
        retryOpenLogin(5)
    }

    private static func retryOpenLogin(_ left: Int) {
        guard left > 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            if session.state == .signedOut, presentedID != .settings { if !open(.settings) { retryOpenLogin(left - 1) } }
            else if session.state == .unknown { retryOpenLogin(left - 1) }
        }
    }

    /// 已退出（或接口 401）：关原生页，让网页重新加载走它的登录页。
    private static func signedOut() {
        if NativePages.shared.isOn(.settings) {   // 登录与设置开着：由它的原生登录页接手，不让网页登录页顶上来
            if presentedID != .settings || !(presented?.presentingViewController != nil) { if !open(.settings) { retryOpenLogin(5) } }
            return
        }
        guard let presented, presented.presentingViewController != nil else { return }
        presented.dismiss(animated: true) { host?.loadServer(reason: "native_page_unauthorized") }
    }

    /// 网页地址变了：开关开着的页能接这条路径就盖上原生页（同一地址只接一次，关掉后不会马上又弹）。
    private static func route(_ url: URL?) {
        guard NativePages.shared.anyOn, let url, PushOpen.sameOrigin(url, ShellConfig.serverOrigin) else { return }
        var path = url.path.isEmpty ? "/" : url.path
        if let q = url.query { path += "?" + q }
        if let f = url.fragment { path += "#" + f }
        guard path != lastRouted else { return }
        lastRouted = path
        if let (id, params) = NativePageRegistry.match(path: path) { open(id, params: params) }
    }

    // MARK: 开关列表（调试菜单「原生页面」）

    static func showSwitches(from host: UIViewController) {
        weak var sheet: UIViewController?
        let list = NativePageSwitchList(
            onOpen: { id in sheet?.dismiss(animated: true) { open(id) } },
            onDone: { sheet?.dismiss(animated: true) })
        let vc = UIHostingController(rootView: list)
        sheet = vc
        host.present(vc, animated: true)
    }
}

/// 每页一个开关＋「打开」。开关只存在这台设备上；默认全关＝网页版。
private struct NativePageSwitchList: View {
    @State private var pages = NativePages.shared
    let onOpen: (NativePageID) -> Void
    let onDone: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(NativePageID.all) { id in
                        HStack(spacing: 12) {
                            Toggle(id.debugTitle, isOn: Binding(get: { pages.isOn(id) }, set: { pages.set(id, $0) }))
                                .disabled(pages.isForced(id))
                                .accessibilityIdentifier("native.switch.\(id.rawValue)")
                            Button("打开") { onOpen(id) }
                                .buttonStyle(.glass)
                                .disabled(!pages.isOn(id))
                                .accessibilityIdentifier("native.open.\(id.rawValue)")
                        }
                    }
                } footer: {
                    Text("默认全关＝网页版；开着的页在网页走到那一页时改用原生版。只存在这台设备上。启动参数 -DQNativePages 临时打开的项在这里关不掉。")
                }
            }
            .navigationTitle("原生页面")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完成", action: onDone) } }
        }
    }
}

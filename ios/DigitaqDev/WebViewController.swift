import DigitaqNativeKit
// Copied from NWEB ios/NWEBApp/NWEBApp/WebViewController.swift @ d277900 ("ios: build number 5").
// Trimmed for Digitaq Developer: no photo backup / phone sync / photo AI / health / video / player /
// offline photo sets / share-in intents / upload reminder; one server instead of channels.
// To be replaced by the shared Swift package.
import UIKit
import WebKit
import Network

/// 承载网页前端的控制器：WKWebView 铺满全屏、忽略安全区；
/// 把原生量到的屏幕 / 安全区放进 `window.NWEB_NATIVE`；提供 JS 桥、调试菜单、离线兜底。
final class WebViewController: UIViewController {
    private(set) var webView: WKWebView!
    private var bridge: NativeBridge!
    private(set) var container: WebContainer!
    private(set) lazy var chrome = NativeChrome(host: self, onEvent: { [weak self] in self?.emit($0, $1) }, onLayoutChange: { [weak self] in self?.pushNativeInfo() })   // 原生系统控件（约定 31）
    private var lastNativeJSON = ""
    private var lastWindowControls = WindowControls()
    private var started = false
    private var showingOffline = false
    #if DEBUG
    private var diagTimer: Timer?
    #endif
    private let pathMonitor = NWPathMonitor()
    private var networkOK = true
    private let offlineBanner = UIButton(type: .system)
    private let pushRetry = UIButton(type: .system)
    private var initialOpenID: UUID?
    private(set) var documentGeneration = 0

    // MARK: 生命周期

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()                       // 持久化：登录态、IndexedDB、Service Worker
        cfg.allowsInlineMediaPlayback = true
        cfg.allowsPictureInPictureMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []       // 无需手势自动播放
        cfg.preferences.isElementFullscreenEnabled = true
        cfg.limitsNavigationsToAppBoundDomains = ShellConfig.limitsAppBoundNavigation
        cfg.setURLSchemeHandler(OfflineBundle.shared, forURLScheme: OfflineBundle.scheme)

        bridge = NativeBridge(host: self)
        // 原生推送：事件 → 网页；点通知 → 打开那一页（页面还没开始加载、或正显示内置离线界面时返回 false，先存着）
        PushCenter.shared.onEvent = { [weak self] t, p in self?.emit(t, p) }
        NativeChat.shared.host = self
        PushCenter.shared.onOpen = { [weak self] path, id in
            guard let self, self.started, !self.showingOffline, self.webView != nil else { return false }
            self.pushRetry.isHidden = true
            // T-364：对话地址直开原生外框（退回网页模式时照旧走网页）。
            if NativeChat.shared.openPath(path) { PushCenter.shared.finishOpen(id, accepted: true); return true }
            // T-431：开关开着的原生页能接这条路径就开原生页（全关时直接 false，照旧走网页）。
            if NativePageHost.openPath(path) { PushCenter.shared.finishOpen(id, accepted: true); return true }
            PushTrace.record("open_attempt", loading: self.webView.isLoading)
            let generation = self.documentGeneration
            return PushOpen.open(path: path, webView: self.webView, base: ShellConfig.serverOrigin,
                                 isAllowed: { ShellConfig.isAllowed($0) },
                                 isCurrent: { [weak self] in self?.documentGeneration == generation && PushCenter.shared.isCurrentOpen(id) }) { [weak self] result in
                guard let self, PushCenter.shared.isCurrentOpen(id) else { return }
                PushCenter.shared.finishOpen(id, accepted: result == .accepted)
                if result == .refused { self.pushRetry.isHidden = false }
                if result == .waiting {
                    // Waiting for login/loading is not a rejected route. No NWEB_PUSH_ROUTE is called.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                        guard PushCenter.shared.isCurrentOpen(id) else { return }
                        PushCenter.shared.deliverPendingOpen()
                    }
                }
            }
        }
        cfg.userContentController.add(bridge, name: NativeBridge.handlerName)
        cfg.userContentController.add(FontLevelHandler { scheme, host, port in
            OfflineBundle.isOrigin(scheme: scheme, host: host, port: port) || ShellConfig.isAppOrigin(scheme: scheme, host: host, port: port)
        },
                                      name: FontScale.handlerName)

        container = WebContainer(host: self, configuration: cfg, navigationDelegate: self,
                                 isAllowed: { ShellConfig.isAllowed($0) }, mediaHosts: { ShellConfig.allowedHosts })
        container.openLink = { [weak self] in InAppBrowser.open($0, from: self) }
        #if DEBUG && targetEnvironment(simulator)
        container.debugMicrophoneOrigin = ShellConfig.devOrigin
        #endif
        webView = container.webView
        NativePageHost.attach(self)   // T-431 原生页面：开关全关时不做任何事
        container.selectionMenu?.onSelectionAction = { [weak self] id in self?.emit("selection.action", ["id": id]) }   // T-434
        webFontObserver = NotificationCenter.default.addObserver(forName: UIContentSizeCategory.didChangeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.webView.evaluateJavaScript("window.dispatchEvent(new Event('focus'))", completionHandler: nil)
        }
        if NativeChrome.enabled {
            view.addSubview(chrome.overlay)
            if #available(iOS 27.1, *) {
                registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (vc: WebViewController, _) in vc.view.setNeedsLayout() }
            }
        }

        setupOfflineBanner()
        setupPushRetry()
        #if DEBUG
        // T-494 走查：-T494PlanURL <方案页网址> [-T494Card C-487]，启动 2 秒后直接按「打开方案页」的方式开内置 Safari（不用先登录点卡）。
        if let p = ShellConfig.launchArgument("T494PlanURL"), let u = URL(string: p) {
            let card = ShellConfig.launchArgument("T494Card") ?? "C-1"
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in InAppBrowser.openPlan(u, card: card, from: self) }
        }
        #endif
        // WN1：一个看不见的 1×1 探针挂在两条带 corner adaptation 的参考线上。窗口控制按钮出现 / 消失 / 窗口改大小时
        // 参考线移动 → 探针被重新布局 → viewDidLayoutSubviews → pushNativeInfo() 把新的 winctl 交给网页。
        let probe = UIView()
        probe.isUserInteractionEnabled = false
        probe.isHidden = true
        probe.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(probe)
        NSLayoutConstraint.activate([
            probe.leadingAnchor.constraint(equalTo: view.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal)).leadingAnchor),
            probe.topAnchor.constraint(equalTo: view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).topAnchor),
            probe.widthAnchor.constraint(equalToConstant: 1),
            probe.heightAnchor.constraint(equalToConstant: 1),
        ])
        #if DEBUG
        // 隐藏的调试菜单：三指长按。
        let press = UILongPressGestureRecognizer(target: self, action: #selector(debugPress(_:)))
        press.numberOfTouchesRequired = 3
        press.minimumPressDuration = 0.8
        press.delegate = self
        view.addGestureRecognizer(press)
        #endif

        pathMonitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async { self?.networkChanged(path.status == .satisfied) }
        }
        pathMonitor.start(queue: DispatchQueue(label: "nweb.path"))

    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        pushNativeInfo()
        if NativeChrome.enabled { chrome.layout() }
        startIfNeeded()
    }

    /// 约定 31：让系统按竖轴排版（默认值就是 automatic，这里写明外壳的选择）。
    @available(iOS 27.1, *)
    override var preferredVerticalBarBehavior: UIVerticalBarBehavior { .automatic }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        pushNativeInfo()
    }

    override var prefersHomeIndicatorAutoHidden: Bool { false }

    // MARK: Duo 系统列

    /// 手机上左 / 右安全区 ≥ 40 的那一侧就是 Duo 的系统列（App 内实测：外屏竖向右 84、展开态右 84）。
    /// 外壳不改写安全区：`env(safe-area-inset-right)` 保持真实值，前端按 `NWEB_NATIVE.column` 自己布局
    /// （这一列可画也可点，模拟器实测见 handover/OUTBOX.md #002-a、#004）。
    var systemColumn: (side: String, width: CGFloat)? {
        guard UIDevice.current.userInterfaceIdiom == .phone, let safe = view.window?.safeAreaInsets else { return nil }
        if safe.right >= 40 { return ("right", safe.right) }
        if safe.left >= 40 { return ("left", safe.left) }
        return nil
    }

    private func startIfNeeded() {
        guard !started, view.window != nil else { return }
        started = true
        #if DEBUG
        if let preset = ShellConfig.launchArgument("NWEBChromeDemo") {
            loadChromeDemo(preset: preset)
        } else if ShellConfig.forceOffline {
            loadOffline(reason: "forced")
        } else {
            loadServer()
        }
        if ShellConfig.diagEnabled {
            diagTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.dumpDiag(reason: "timer") }
        }
        if ShellConfig.debugMenuAtLaunch {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.showDebugMenu() }
        }
        NativePageHost.openAtLaunch()   // T-431：-DQNativePageOpen <编号>
        #else
        loadServer()
        #endif
    }

    // MARK: 加载

    func loadServer(reason: String = "initial_or_user") {
        showingOffline = false
        offlineBanner.isHidden = true
        var url = ShellConfig.startURL
        if reason == "web_content_recovery", let current = webView.url, PushOpen.sameOrigin(current, ShellConfig.serverOrigin) { url = current }
        // 原生推送：点通知把 App 冷启动、或页面没准备好时点的通知 → 这次加载直接去那一页（只认当前服务器下的站内路径）
        if let p = PushCenter.shared.takePendingOpen() {
            if NativeChat.shared.openPath(p) { PushCenter.shared.finishOpen(PushCenter.shared.openID, accepted: true) }
            else if let t = PushRules.target(path: p, base: ShellConfig.serverOrigin), ShellConfig.isAllowed(t) {
                // Dispatch the one-shot mic action locally after login/readiness;
                // never put its nonce in the HTTP request or run the cold consumer twice.
                url = URLComponents(url: t, resolvingAgainstBaseURL: false)?.queryItems?.contains(URLQueryItem(name: "collab", value: "voice")) == true ? ShellConfig.serverOrigin : t
            }
            else { PushCenter.shared.finishOpen(PushCenter.shared.openID, accepted: true) }
        }
        initialOpenID = PushCenter.shared.pendingOpen == nil ? nil : PushCenter.shared.openID
        PushTrace.record("load_" + reason, loading: webView.isLoading)
        refreshUserScript()
        webView.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 20))
    }

    func loadOffline(reason: String) {
        guard let url = OfflineBundle.entryURL, OfflineBundle.shared.isAvailable else {
            NSLog("[DigitaqDev] offline bundle missing; reason=%@", reason)
            return
        }
        PushTrace.record("load_offline", loading: webView.isLoading)
        showingOffline = true
        pushRetry.isHidden = true
        offlineBanner.isHidden = false
        refreshUserScript()
        webView.load(URLRequest(url: url))
        NSLog("[DigitaqDev] loaded bundled frontend; reason=%@", reason)
    }

    #if DEBUG
    /// 原生控件桥的调试声明页（不依赖网页）。
    func loadChromeDemo(preset: String = "full") {
        guard let entry = OfflineBundle.entryURL,
              let url = NativeChromeDemo.url(base: entry, preset: preset) else { return }
        showingOffline = false
        offlineBanner.isHidden = true
        refreshUserScript()
        PushTrace.record("load_chrome_demo", loading: webView.isLoading)
        webView.load(URLRequest(url: url))
    }
    #endif

    private func networkChanged(_ ok: Bool) {
        let was = networkOK
        networkOK = ok
        if ok, !was, showingOffline, !ShellConfig.forceOffline {
            loadServer(reason: "network_recovered")              // 网络回来：仍以服务器版本为准
        }
        pushNativeInfo()
    }

    private var fontObservers: [NSObjectProtocol] = []
    private var webFontObserver: NSObjectProtocol?

    private func setupOfflineBanner() {
        var c = UIButton.Configuration.filled()
        c.title = "离线 · 正在使用内置界面　点此重试"
        c.baseBackgroundColor = .systemOrange
        c.baseForegroundColor = .white
        c.cornerStyle = .capsule
        c.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 14, bottom: 6, trailing: 14)
        c.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { a in
            var a = a
            a.font = FontScale.font(13, .semibold, cap: 1.5)
            return a
        }
        offlineBanner.configuration = c
        offlineBanner.isHidden = true
        offlineBanner.translatesAutoresizingMaskIntoConstraints = false
        offlineBanner.addAction(UIAction { [weak self] _ in self?.loadServer() }, for: .touchUpInside)
        view.addSubview(offlineBanner)
        let bottom = offlineBanner.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -(NativeChrome.barHeight + 22))
        NSLayoutConstraint.activate([
            offlineBanner.centerXAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerXAnchor),
            bottom,
        ])
        fontObservers = FontScale.observe { [weak self] in
            bottom.constant = -(NativeChrome.barHeight + 22)
            self?.offlineBanner.setNeedsUpdateConfiguration()
        }
    }

    #if DEBUG
    private func reloadForDebug() {
        PushTrace.record("reload_user", loading: webView.isLoading)
        webView.reload()
    }
    #endif

    private func setupPushRetry() {
        pushRetry.configuration = offlineBanner.configuration
        var c = pushRetry.configuration
        c?.title = BoardWords.t("通知未打开 · 重试打开", "通知を開けませんでした · 再試行", "Notification Not Opened · Retry Open")
        pushRetry.configuration = c
        pushRetry.isHidden = true
        pushRetry.translatesAutoresizingMaskIntoConstraints = false
        pushRetry.addAction(UIAction { _ in PushCenter.shared.deliverPendingOpen() }, for: .touchUpInside)
        view.addSubview(pushRetry)
        NSLayoutConstraint.activate([
            pushRetry.centerXAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerXAnchor),
            pushRetry.leadingAnchor.constraint(greaterThanOrEqualTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            pushRetry.trailingAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            pushRetry.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            pushRetry.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -(NativeChrome.barHeight + 22)),
        ])
    }

    // MARK: window.NWEB_NATIVE

    /// 原生量到的值（单位：点 = CSS px）。safe 取窗口的安全区（WKWebView 铺满整个窗口）。
    func nativeInfo() -> [String: Any] {
        let win = view.window
        let screen = win?.windowScene?.screen.bounds ?? view.bounds
        let safe = win?.safeAreaInsets ?? view.safeAreaInsets
        // 只报这个 App 真有的能力：推送、原生控件。NWEB 的照片 / 备份 / 视频 / 播放器 / 套图离线 / 健康不报，网页看不到入口。
        var caps: [String: Any] = ["push": PushBridge.capability]
        if NativeChrome.enabled { caps["chrome"] = chrome.capability() }
        caps["planVoice"] = true   // T-494: 方案页在内置 Safari 里打开，上面挂边看边说的竖录音键（plan.open）
        caps["selectionMenu"] = true   // T-434: 选中文字的动作放进系统选中菜单（selection.actions / selection.action）
        caps["idea"] = IdeaHost.shared.capability   // T-275: 待上传 N 条, lock screen choice, native capture sheet
        return [
            "platform": "ios",
            "chat": NativeChat.shared.enabled ? "native" : "web",
            "shell": ShellConfig.shellVersion,
            "offline": showingOffline,
            "online": networkOK,
            "caps": caps,
            "idiom": UIDevice.current.userInterfaceIdiom == .pad ? "pad" : (UIDevice.current.userInterfaceIdiom == .phone ? "phone" : "other"),
            "screen": ["w": screen.width, "h": screen.height],
            "window": ["w": win?.bounds.width ?? 0, "h": win?.bounds.height ?? 0],
            "view": ["w": webView.bounds.width, "h": webView.bounds.height],
            "safe": ["top": safe.top, "right": safe.right, "bottom": safe.bottom, "left": safe.left],
            "scale": win?.windowScene?.screen.scale ?? 0,
            // Duo 的系统列：哪一侧、多宽；没有就是 null。
            "column": systemColumn.map { ["side": $0.side, "width": $0.width] as [String: Any] } ?? NSNull(),
            // iPadOS 26 窗口模式左上角的窗口控制按钮（WN1）：页头左侧要让开的区域；全屏 / iPhone 上 w = h = 0。
            "winctl": windowControls.dict,
        ]
    }

    // MARK: iPadOS 26 窗口控制按钮（WN1）

    /// 按官方做法（WWDC25「Make your UIKit app more flexible」、UIView.LayoutRegion）量左上角窗口控制按钮占的地方：
    /// 带 corner adaptation 的安全区比普通安全区多出来的那一截就是控制按钮——
    /// `.horizontal`：左缘被推到按钮右侧（页头这类顶部横条用这个，w = 内容可以开始的 x）；
    /// `.vertical`：上缘被推到按钮下方（h = 按钮下缘的 y）。
    /// 窗口里没有控制按钮（全屏、iPhone、外接屏）时两者与普通安全区相同，得 0。
    /// 同时在窗口和本视图上量、取大的：网页铺满本视图，本视图又铺满窗口，两者坐标一致；
    /// 外层 SwiftUI 用了 ignoresSafeArea，以防哪一层的安全区被吃掉。
    typealias WindowControls = WebGeometry.WindowControls
    var windowControls: WindowControls { WebGeometry.windowControls(in: view) }

    private func nativeScript(_ json: String) -> String {
        """
        (function(){var v=\(json);var first=!window.NWEB_NATIVE;window.NWEB_NATIVE=v;\
        if(!first){try{window.dispatchEvent(new CustomEvent('nwebnativechange',{detail:v}))}catch(e){}}})();
        """
    }

    private func refreshUserScript() {
        let json = Self.json(nativeInfo())
        let ucc = webView.configuration.userContentController
        ucc.removeAllUserScripts()
        var src = nativeScript(json) + NativeBridge.helperScript + "\n;"
        if initialOpenID != nil { src = PushOpen.initialRouteScript + src }
        #if DEBUG && targetEnvironment(simulator)
        if let c = ShellConfig.devCookie, let origin = ShellConfig.devOrigin {
            src += "if(location.origin===\(Self.json([origin.absoluteString]))[0])document.cookie=\(Self.json([c + "; path=/; SameSite=Strict"]))[0];"
            // The page script alone did not sign the shell in (its first request goes out before the script runs);
            // put the same session into the cookie store too, so the next load and the shared keychain copy get it.
            if let eq = c.firstIndex(of: "="), let host = origin.host,
               let cookie = HTTPCookie(properties: [.name: String(c[..<eq]), .value: String(c[c.index(after: eq)...]),
                                                    .domain: host, .path: "/"]) {
                webView.configuration.websiteDataStore.httpCookieStore.setCookie(cookie)
            }
        }
        #endif
        #if DEBUG
        if ShellConfig.diagEnabled {
            // 走查用：记下每次触点落在哪、落到了什么元素上（验证系统列能不能点）。
            src += "window.__nwebTaps=window.__nwebTaps||[];addEventListener('pointerdown',function(e){var t=e.target;window.__nwebTaps.push({x:Math.round(e.clientX),y:Math.round(e.clientY),el:(t.tagName||'')+(t.id?'#'+t.id:'')+(t.className&&t.className.baseVal===undefined?'.'+String(t.className).split(' ').join('.'):'')})},true);"
        }
        #endif
        ucc.addUserScript(WKUserScript(source: src, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addUserScript(WKUserScript(source: WebContainer.viewportScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    /// 旋转 / 折叠 / 安全区 / 网络变化时：更新下次加载用的注入脚本，并通知当前页面。
    private func pushNativeInfo() {
        guard isViewLoaded, webView != nil, view.window != nil else { return }
        let json = Self.json(nativeInfo())
        guard json != lastNativeJSON else { return }
        lastNativeJSON = json
        refreshUserScript()
        // The outgoing offline page reloads itself on an online update, cancelling the HTTPS navigation.
        let script = nativeScript(json)
        let update = showingOffline ? script : "if (!(location.protocol === '\(OfflineBundle.scheme):' && window.NWEB_NATIVE?.offline)) { \(script) }"
        webView.evaluateJavaScript(update, completionHandler: nil)
        // WN1：窗口控制按钮的区域变了（进出窗口模式、改窗口大小）→ 另发一条 nwebnative 事件（NWEB_NATIVE.winctl 已同步更新）
        let wc = windowControls
        if wc != lastWindowControls {
            lastWindowControls = wc
            emit("window.controls", wc.dict)
        }
    }

    static func json(_ object: Any) -> String { ShellJSON.encode(object) }

    /// chat.mode.set 之后：重发 native.info，再重载网页（网页按新的 `chat` 字段决定画不画自己的对话面板）。
    func chatModeChanged() {
        pushNativeInfo()
        DispatchQueue.main.async { [weak self] in self?.loadServer(reason: "chat_mode") }
    }

    /// 给页面发事件：`window.addEventListener('nwebnative', e => e.detail.type / e.detail.payload)`
    func emit(_ type: String, _ payload: [String: Any]) {
        guard let webView else { return }   // 推送令牌等事件可能早于网页视图建好
        let json = Self.json(["type": type, "payload": payload])
        webView.evaluateJavaScript("try{window.dispatchEvent(new CustomEvent('nwebnative',{detail:\(json)}))}catch(e){}", completionHandler: nil)
    }

    #if DEBUG
    // MARK: 调试菜单

    @objc private func debugPress(_ g: UILongPressGestureRecognizer) {
        if g.state == .began { showDebugMenu() }
    }

    func showDebugMenu() {
        guard presentedViewController == nil else { return }
        let info = nativeInfo()
        let msg = "外壳 \(ShellConfig.shellVersion) · \(ShellConfig.serverOrigin.host ?? "?")\(showingOffline ? "（离线）" : "")\nscreen \(Self.json(info["screen"] ?? [:]))\nsafe \(Self.json(info["safe"] ?? [:]))"
        let a = UIAlertController(title: "Digitaq Dev 调试", message: msg, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "重新加载", style: .default) { [weak self] _ in self?.reloadForDebug() })
        a.addAction(UIAlertAction(title: "回到首页", style: .default) { [weak self] _ in self?.loadServer() })
        a.addAction(UIAlertAction(title: "用内置界面打开（离线）", style: .default) { [weak self] _ in self?.loadOffline(reason: "menu") })
        if NativeChrome.enabled {
            a.addAction(UIAlertAction(title: "原生控件演示页", style: .default) { [weak self] _ in self?.loadChromeDemo() })
        }
        // T-431：每页一个原生开关（默认全关＝网页版），PM 验图时逐页打开。
        a.addAction(UIAlertAction(title: "原生页面（已开 \(NativePages.shared.onIDs.count) 页）", style: .default) { [weak self] _ in
            guard let self else { return }
            NativePageHost.showSwitches(from: self)
        })
        a.addAction(UIAlertAction(title: "写出诊断数据", style: .default) { [weak self] _ in self?.dumpDiag(reason: "menu") })
        a.addAction(UIAlertAction(title: "推送：状态", style: .default) { [weak self] _ in   // 权限、令牌（只显示前后 4 位）、环境、最近错误
            Task { @MainActor in
                let d = await PushCenter.shared.debugInfo()
                let st = d["status"] as? [String: Any] ?? [:]
                let msg = ["权限 \(d["authorization"] ?? "?") · 状态 \(st["state"] ?? "?")",
                           "令牌 \(d["token"] ?? "")",
                           "环境 \(d["env"] ?? "?")",
                           "最近错误 \(d["lastError"] ?? "")",
                           "最近收到 \(d["lastReceived"] ?? "")",
                           "最近点开 \(d["lastOpened"] ?? "")"].joined(separator: "\n")
                let b = UIAlertController(title: "推送：状态", message: msg, preferredStyle: .alert)
                b.addAction(UIAlertAction(title: "好", style: .cancel))
                self?.present(b, animated: true)
            }
        })
        a.addAction(UIAlertAction(title: "关闭", style: .cancel))
        present(a, animated: true)
    }

    // MARK: 诊断（量数据用）

    private static let diagJS = """
    (function(){try{
    var p=document.createElement('div');
    p.style.cssText='position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.documentElement.appendChild(p);var c=getComputedStyle(p);
    var env={top:c.paddingTop,right:c.paddingRight,bottom:c.paddingBottom,left:c.paddingLeft};p.remove();
    var r=getComputedStyle(document.documentElement),se=document.scrollingElement||document.documentElement,vv=window.visualViewport;
    var vids=[].map.call(document.querySelectorAll('video'),function(v){var w=null;try{w=typeof v.webkitSupportsPresentationMode==='function'?v.webkitSupportsPresentationMode('picture-in-picture'):null}catch(e){w='err'}return {paused:v.paused,t:Math.round(v.currentTime*10)/10,muted:v.muted,rs:v.readyState,pipSupported:w,presentationMode:v.webkitPresentationMode||null,disablePiP:!!v.disablePictureInPicture,playsInline:!!v.playsInline,autoPiP:!!v.autoPictureInPicture}});
    return JSON.stringify({href:location.href,title:document.title,inner:{w:innerWidth,h:innerHeight},screen:{w:screen.width,h:screen.height},dpr:devicePixelRatio,
    vv:vv?{w:vv.width,h:vv.height,top:vv.offsetTop}:null,env:env,standalone:!!navigator.standalone,
    displayMode:['standalone','fullscreen','minimal-ui','browser'].filter(function(m){return matchMedia('(display-mode: '+m+')').matches}),
    htmlClass:document.documentElement.className,vars:{use:r.getPropertyValue('--use'),uh:r.getPropertyValue('--uh'),gx:r.getPropertyValue('--gx'),gy:r.getPropertyValue('--gy')},
    scroll:{sw:se.scrollWidth,cw:se.clientWidth,sh:se.scrollHeight,ch:se.clientHeight},
    sw:('serviceWorker' in navigator),swCtl:!!(navigator.serviceWorker&&navigator.serviceWorker.controller),idb:('indexedDB' in window),push:('PushManager' in window),notif:('Notification' in window),
    pip:{enabled:document.pictureInPictureEnabled===true,hasRequest:typeof HTMLVideoElement.prototype.requestPictureInPicture==='function',element:!!document.pictureInPictureElement,log:window.__nwebPip||[]},bridge:!!(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.nweb),taps:window.__nwebTaps||[],native:window.NWEB_NATIVE||null,videos:vids,ua:navigator.userAgent})
    }catch(e){return JSON.stringify({error:String(e)})}})()
    """

    func dumpDiag(reason: String, completion: (([String: Any]) -> Void)? = nil) {
        Task { @MainActor [weak self] in
            let push = await PushCenter.shared.debugInfo()   // 原生推送：令牌已打码
            self?.dumpDiag(reason: reason, push: push, completion: completion)
        }
    }

    private func dumpDiag(reason: String, push: [String: Any], completion: (([String: Any]) -> Void)?) {
        webView.evaluateJavaScript(Self.diagJS) { [weak self] result, error in
            guard let self else { return }
            var out: [String: Any] = [
                "push": push,
                "reason": reason,
                "time": ISO8601DateFormatter().string(from: Date()),
                "native": self.nativeInfo(),
                "viewSafe": ["top": self.view.safeAreaInsets.top, "right": self.view.safeAreaInsets.right, "bottom": self.view.safeAreaInsets.bottom, "left": self.view.safeAreaInsets.left],
                "appBound": self.webView.configuration.limitsNavigationsToAppBoundDomains,
                "device": UIDevice.current.name,
                "chrome": self.chrome.diag(),
            ]
            if let s = result as? String, let d = s.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) {
                out["page"] = o
            } else if let error {
                out["pageError"] = error.localizedDescription
            }
            if let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
               let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
                try? d.write(to: dir.appendingPathComponent("nweb-diag.json"))
            }
            completion?(out)
        }
    }
    #endif
}

// MARK: - 导航

extension WebViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let isMain = action.targetFrame?.isMainFrame ?? true
        // 点了站内独立页（/glasses）的链接：用内置浏览器弹层，不替换主页面。
        if isMain, action.navigationType == .linkActivated, let u = action.request.url, InAppBrowser.isStandalone(u), InAppBrowser.open(u, from: self) {
            decisionHandler(.cancel)
            return
        }
        if isMain, !ShellConfig.isAllowed(action.request.url) {
            // 服务器以外的地址：http(s) 用系统内置浏览器（有「完成」，回到原处）；邮件、电话交给系统。
            if let u = action.request.url, !InAppBrowser.open(u, from: self), u.scheme == "mailto" || u.scheme == "tel" {
                UIApplication.shared.open(u)
            }
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        container.selectionMenu?.setSelectionItems([])   // T-434: 换页后旧选区的动作不留在系统菜单里
        documentGeneration += 1
        PushCenter.shared.finishOpen(PushCenter.shared.openID, accepted: false)
        PushTrace.record("main_document_start", loading: webView.isLoading)
        chrome.pageWillNavigate()                                // 原生控件：新页面还没声明，旧的收起
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        PushTrace.record("main_document_finish", loading: webView.isLoading)
        if initialOpenID != nil {
            // The initial document has already received its document-start script.
            // Keep native pending through login, but never intercept later documents.
            initialOpenID = nil
            refreshUserScript()
        }
        PushCenter.shared.deliverPendingOpen()
        IdeaHost.shared.web = self
        IdeaHost.shared.webReady()
        NativeChat.shared.stateChanged()   // T-364：新文档拿到当前的 chat.state
        NativeChat.shared.refreshUnread()
        #if DEBUG
        if let js = ShellConfig.evalAtLaunch {
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { webView.evaluateJavaScript(js, completionHandler: nil) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.dumpDiag(reason: "didFinish") }
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleLoadFailure(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleLoadFailure(error)
    }

    private func handleLoadFailure(_ error: Error) {
        let e = error as NSError
        NSLog("[DigitaqDev] load failed %@ %ld %@", e.domain, e.code, e.localizedDescription)
        guard e.domain == NSURLErrorDomain, !showingOffline else { return }
        let offlineCodes: Set<Int> = [
            NSURLErrorNotConnectedToInternet, NSURLErrorTimedOut, NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost,
            NSURLErrorNetworkConnectionLost, NSURLErrorDNSLookupFailed, NSURLErrorInternationalRoamingOff, NSURLErrorDataNotAllowed,
            NSURLErrorSecureConnectionFailed,
        ]
        if offlineCodes.contains(e.code) { loadOffline(reason: "error \(e.code)") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        documentGeneration += 1
        PushTrace.record("web_content_process_terminated", loading: webView.isLoading)
        PushCenter.shared.finishOpen(PushCenter.shared.openID, accepted: false)
        loadServer(reason: "web_content_recovery")
    }
}

// MARK: - 网页的弹窗、新窗口、媒体权限

#if DEBUG
extension WebViewController: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
#endif

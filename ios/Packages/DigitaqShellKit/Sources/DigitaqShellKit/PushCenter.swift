// DigitaqShellKit: shared APNs push center (generic part).
// App-specific foreground filtering goes through `suppressForeground`.
import UIKit
import UserNotifications

/// 原生推送（APNs）。设计见 `ios/PUSH.md` 第三节，桥协议见 `ios-wt/push/PUSH-NATIVE.md`（合并后 `ios/PUSH-NATIVE.md`）。
///
/// 分工：
/// - 原生只管：问系统要通知权限、拿设备令牌、把令牌交给网页、前台怎么显示、点通知后打开哪一页、角标。
/// - 网页负责：用自己的登录态把令牌登记到后端（`POST /api/push/apns/subscribe`），令牌变了 / 被收回 / 退出登录时注销。
///   原生不碰登录态，后端只收到在这个 App 里登录过的令牌。
///
/// 没有 aps-environment 权限（安装包没有 Push Notifications 能力）时：
/// `registerForRemoteNotifications` 走失败回调，状态记成 `no_entitlement`，App 照常运行、不弹任何东西；
/// 加上能力重新装，同一段代码直接拿到令牌，不用改代码。
///
/// 苹果要求（PUSH.md 第七节有出处）：
/// - 通知中心的 delegate 必须在启动结束前设好，否则会漏掉「点通知把 App 冷启动」的那一下 → `start()` 放在 didFinishLaunching。
/// - 不要拿缓存的令牌代替登记，每次启动都重新登记 → `start()` 里已授权就调 `registerForRemoteNotifications()`。
///   （本地记下上一次的令牌只用来发现「令牌变了」，好让网页注销旧的。令牌不是秘密，但日志里不写全。）
@MainActor
public final class PushCenter: NSObject, UNUserNotificationCenterDelegate {
    public static let shared = PushCenter()
    private static let lastTokenKey = "NWEBPushLastToken"

    /// 原生 → 网页的事件出口（WebViewController 设成 `emit`）。
    public var onEvent: ((String, [String: Any]) -> Void)?
    /// 点通知后要打开的站内路径（WebViewController 设）。返回 false＝页面还没准备好，先存着，第一次加载时用。
    public var onOpen: ((String, UUID) -> Bool)?
    /// Product-specific notification actions; completion is held until the request finishes.
    public var onAction: ((String, String?, [AnyHashable: Any]) async -> Void)?

    public private(set) var tokenHex: String?
    public private(set) var lastError: String?
    private var lastErrorDetail: String?
    private var lastErrorAt: Date?
    private var lastReceived: String?
    private var lastOpened: String?
    public private(set) var pendingOpen: String?
    public private(set) var openID = UUID()
    private var delivering = false
    private var seenResponses: [String] = []
    private var enableWaiters: [([String: Any]) -> Void] = []
    private var revokeSent = false
    private var started = false

    private var center: UNUserNotificationCenter { UNUserNotificationCenter.current() }
    /// Foreground presentation filter: return true to swallow the notification (nothing shown, page not told).
    /// Called on the main actor before foreground presentation.
    public var suppressForeground: ((UNNotification) -> Bool)?

    private var storedToken: String? { UserDefaults.standard.string(forKey: Self.lastTokenKey) }

    // MARK: 启动

    /// 在 `application(_:didFinishLaunchingWithOptions:)` 里调用（必须在启动结束前）。
    public func start() {
        guard !started else { return }
        started = true
        PushTrace.record("process_start")
        center.delegate = self
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { PushCenter.shared.becameActive() }
        }
        Task { @MainActor in
            let s = await self.center.notificationSettings()
            // 已经允许过的才在启动时登记；第一次问权限只在网页里用户点了按钮之后（push.enable）。
            if Self.isAllowed(s.authorizationStatus) {
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
        startDebugHookIfAsked()
    }

    private static func isAllowed(_ s: UNAuthorizationStatus) -> Bool {
        s == .authorized || s == .provisional || s == .ephemeral
    }

    /// 回到前台：清角标（第一版后端不发数字角标，见 PUSH.md 3.5；以后要带数字时由网页经 push.badge 设）；
    /// 发现用户在系统设置里关了通知 → 告诉网页把令牌注销（每次运行只发一次）。
    private func becameActive() {
        Task { @MainActor in
            let s = await self.center.notificationSettings()
            if Self.isAllowed(s.authorizationStatus), s.badgeSetting == .enabled {
                try? await self.center.setBadgeCount(0)
            }
            if s.authorizationStatus == .denied, let old = self.storedToken, !self.revokeSent {
                self.revokeSent = true
                self.tokenHex = nil
                NSLog("[NWEB push] notifications turned off in Settings; asking page to unsubscribe %@", PushRules.mask(old))
                self.onEvent?("push.revoked", ["token": old, "reason": "denied"])
            }
        }
    }

    // MARK: 权限与令牌

    /// 网页调 `push.enable`：问权限（系统只会弹一次；以后再调只回当前状态）→ 登记 → 等令牌或失败（最多 10 秒）。
    public func enable(reply: @escaping ([String: Any]) -> Void) {
        Task { @MainActor in
            let before = await self.center.notificationSettings().authorizationStatus
            if before == .notDetermined {
                do { _ = try await self.center.requestAuthorization(options: [.alert, .sound, .badge]) }
                catch { self.recordError("auth_failed", error) }
            }
            let now = await self.center.notificationSettings().authorizationStatus
            guard Self.isAllowed(now) else { return reply(await self.status()) }
            self.enableWaiters.append(reply)
            UIApplication.shared.registerForRemoteNotifications()
            // 没网、APNs 不通时系统可能很久不回调：10 秒后先按当前状态回复，令牌到了再用 push.token 事件补发。
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { MainActor.assumeIsolated { PushCenter.shared.flushWaiters() } }
        }
    }

    /// AppDelegate 转进来。
    public func didRegister(deviceToken: Data) {
        let hex = PushRules.hex(deviceToken)
        let old = storedToken
        tokenHex = hex
        lastError = nil
        lastErrorDetail = nil
        revokeSent = false
        UserDefaults.standard.set(hex, forKey: Self.lastTokenKey)
        NSLog("[NWEB push] registered token %@ env=%@", PushRules.mask(hex), PushEnvironment.current)
        if let old, old != hex {
            // 令牌变了（恢复备份、换机、重装系统后会变）：先让网页注销旧的，再登记新的。
            onEvent?("push.revoked", ["token": old, "reason": "changed"])
        }
        var p = tokenPayload(hex)
        if let old, old != hex { p["previous"] = old }
        onEvent?("push.token", p)
        flushWaiters()
    }

    public func didFailToRegister(error: Error) {
        let e = error as NSError
        recordError(PushRules.failureKind(domain: e.domain, code: e.code), error)
        NSLog("[NWEB push] register failed %@ %ld → %@", e.domain, e.code, lastError ?? "")
        flushWaiters()
    }

    private func recordError(_ kind: String, _ error: Error) {
        let e = error as NSError
        lastError = kind
        lastErrorDetail = "\(e.domain) \(e.code)"
        lastErrorAt = Date()
    }

    private func flushWaiters() {
        guard !enableWaiters.isEmpty else { return }
        let ws = enableWaiters
        enableWaiters = []
        Task { @MainActor in
            let s = await self.status()
            ws.forEach { $0(s) }
        }
    }

    public func tokenPayload(_ hex: String) -> [String: Any] {
        ["token": hex, "env": PushEnvironment.current, "topic": Bundle.main.bundleIdentifier ?? "",
         "device": UIDevice.current.userInterfaceIdiom == .pad ? "iPad · App" : "iPhone · App"]
    }

    /// `push.status`：网页设置页据此画「本设备」那一行。
    /// state：ask（还没问过）/ denied（拒绝了，或在系统设置里关了）/ on（已允许且有令牌）/ pending（已允许，令牌还没到）
    ///        / no_entitlement（安装包没有推送权限）/ failed（登记失败，多半没网）
    public func status() async -> [String: Any] {
        let s = await center.notificationSettings()
        let state: String
        switch s.authorizationStatus {
        case .notDetermined: state = "ask"
        case .denied: state = "denied"
        default:
            if tokenHex != nil { state = "on" }
            else if let e = lastError, e == "no_entitlement" { state = "no_entitlement" }
            else if lastError != nil { state = "failed" }
            else { state = "pending" }
        }
        var out: [String: Any] = ["state": state, "alerts": s.alertSetting == .enabled,
                                  "lockScreen": s.lockScreenSetting == .enabled, "badge": s.badgeSetting == .enabled]
        if let t = tokenHex { out.merge(tokenPayload(t)) { a, _ in a } }
        if state == "denied", let old = storedToken { out["revoked"] = old }   // 网页漏了 push.revoked 事件时的兜底
        if let e = lastError { out["error"] = e }
        return out
    }

    /// 调试菜单「推送：状态」和诊断用：令牌只显示前后各 4 位。
    public func debugInfo() async -> [String: Any] {
        let s = await center.notificationSettings()
        let auth: String
        switch s.authorizationStatus {
        case .notDetermined: auth = "notDetermined"
        case .denied: auth = "denied"
        case .authorized: auth = "authorized"
        case .provisional: auth = "provisional"
        case .ephemeral: auth = "ephemeral"
        @unknown default: auth = "unknown"
        }
        var st = await status()
        st.removeValue(forKey: "token"); st.removeValue(forKey: "revoked")
        let f = ISO8601DateFormatter()
        return ["status": st, "authorization": auth, "token": PushRules.mask(tokenHex), "env": PushEnvironment.current,
                "lastError": lastError.map { "\($0)（\(lastErrorDetail ?? "")）" + (lastErrorAt.map { " " + f.string(from: $0) } ?? "") } ?? "（无）",
                "lastReceived": lastReceived ?? "（无）", "lastOpened": lastOpened ?? "（无）",
                "pendingOpen": pendingOpen != nil, "routeTrace": PushTrace.rows]
    }

    /// 打开系统设置里本 App 的通知页（用户之前点了「不允许」时，网页给一个按钮调它）。
    public func openSettings() {
        if let u = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(u) }
    }

    // MARK: 角标

    public func setBadge(_ n: Int) {
        center.setBadgeCount(max(0, n)) { _ in }
    }

    // MARK: UNUserNotificationCenterDelegate

    /// App 在前台时来了通知：照样出横幅、进通知列表、响声音（PM 的卡不能因为正开着 App 就不提示），同时告诉网页去刷新。
    /// 聊天：后端已经不推「正在看这个会话」的人，这里不再二次判断。
    nonisolated public func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let payload = PushRules.eventPayload(notification.request.content.userInfo)
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                let pc = PushCenter.shared
                if pc.suppressForeground?(notification) == true {
                    completionHandler([])
                    return
                }
                pc.handleReceived(payload)
                completionHandler([.banner, .list, .sound])
            }
        }
    }

    /// 点了通知（App 在前台、后台或被冷启动都走这里）。
    nonisolated public func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let responseID = response.notification.request.identifier + ":" + String(response.notification.date.timeIntervalSince1970)
        let action = response.actionIdentifier
        let isTap = action == UNNotificationDefaultActionIdentifier
        nonisolated(unsafe) let info = response.notification.request.content.userInfo
        let payload = PushRules.eventPayload(info)
        if !isTap && action != UNNotificationDismissActionIdentifier {
            let text = (response as? UNTextInputNotificationResponse)?.userText
            Task { @MainActor in
                await PushCenter.shared.onAction?(action, text, info)
                completionHandler()
            }
            return
        }
        DispatchQueue.main.async {
            MainActor.assumeIsolated { if isTap { PushCenter.shared.handleOpen(payload, via: "tap", responseID: responseID) } }
            completionHandler()
        }
    }

    private func handleReceived(_ payload: [String: Any]) {
        lastReceived = ISO8601DateFormatter().string(from: Date())
        PushTrace.record("received")
        onEvent?("push.received", payload)
    }

    /// Single routing authority. No push.opened event may independently route the page.
    public func handleOpen(_ payload: [String: Any], via: String, responseID: String? = nil) {
        guard let path = PushRules.safePath(payload["url"]) else { PushTrace.record("invalid_target"); return }
        // Real responses use request ID + delivery date, shared by scene and delegate.
        // Synthetic/action callers may supply the same ID; no URL/time-window dedupe.
        let identity: String?
        if let ts = payload["ts"] as? NSNumber {
            identity = ShellJSON.encode([payload["kind"] ?? "", payload["tag"] ?? "", ts, path])
        } else { identity = responseID }
        if let responseID = identity {
            guard !seenResponses.contains(responseID) else { PushTrace.record("duplicate_response"); return }
            seenResponses.append(responseID)
            seenResponses = Array(seenResponses.suffix(64))
        }
        openID = UUID()
        pendingOpen = path
        delivering = false
        lastOpened = "pending"
        PushTrace.record("open_pending")
        // Do not dispatch push.opened to the page: it is not the routing authority.
        deliverPendingOpen()
    }

    public func isCurrentOpen(_ id: UUID) -> Bool { openID == id && pendingOpen != nil }

    public func deliverPendingOpen() {
        guard !delivering, let path = pendingOpen else { return }
        delivering = true
        if onOpen?(path, openID) != true { delivering = false }
    }

    public func finishOpen(_ id: UUID, accepted: Bool) {
        guard isCurrentOpen(id) else { return }
        delivering = false
        if accepted { pendingOpen = nil; lastOpened = "page_accepted" }
        PushTrace.record(accepted ? "page_accepted" : "target_retained")
    }

    /// Read, do not consume: first navigation may fail or stop at login.
    public func takePendingOpen() -> String? { pendingOpen }

    // MARK: 调试钩子（只在模拟器上的 Debug 构建里有效）

    /// `-NWEBPushOpen "/路径"`：模拟「点了一条带这个 url 的通知」，走和真点击同一段处理。
    /// `-NWEBPushOpenDelay 秒`：默认 0＝启动时立即（冷启动路径）；给 8 之类＝页面加载好以后（热启动路径）。
    /// 模拟器里系统的「允许通知」框命令行点不了、通知也点不了，用它验证深链分发。
    private func startDebugHookIfAsked() {
        #if DEBUG && targetEnvironment(simulator)
        guard let path = ShellArguments.value("NWEBPushOpen") else { return }
        let delay = Double(ShellArguments.value("NWEBPushOpenDelay") ?? "0") ?? 0
        let info: [AnyHashable: Any] = ["kind": "debug", "url": path, "tag": "debug", "ts": NSNumber(value: Date().timeIntervalSince1970 * 1000)]
        let payload = PushRules.eventPayload(info)
        if delay <= 0 { handleOpen(payload, via: "debug-hook") }
        else {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                MainActor.assumeIsolated { PushCenter.shared.handleOpen(payload, via: "debug-hook") }
            }
        }
        #endif
    }
}

/// 这个安装包登记到的是 APNs 的哪个环境：sandbox / production / none（有描述文件但没有推送权限）。
/// 后端按它选 api.sandbox.push.apple.com 或 api.push.apple.com；判断错了后端还会用另一个环境重试一次（PUSH.md 4.4）。
public enum PushEnvironment {
    public static let current: String = {
        #if targetEnvironment(simulator)
        return "sandbox"
        #else
        let data = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision").flatMap { try? Data(contentsOf: $0) }
        return PushRules.environment(provision: data)
        #endif
    }()
}

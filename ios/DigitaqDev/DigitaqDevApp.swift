// Adapted from NWEB ios/NWEBApp/NWEBApp/NWEBApp.swift and the AppDelegate in BackgroundSync.swift @ d277900
// ("ios: build number 5"). Digitaq Developer keeps only native push; there are no background tasks,
// background transfers or photo modules. To be replaced by the shared Swift package.
import DigitaqNativeKit
import SwiftUI
import UIKit
import WidgetKit

/// Digitaq Developer iOS shell: SwiftUI lifecycle + one full-screen WKWebView hosting the web client.
@main
struct DigitaqDevApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    @StateObject private var receiver = WatchChatReceiver()
    @ObservedObject private var phoneVoice = T114PhoneVoice.shared
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            NativeChatRoot(receiver: receiver)
                .onContinueUserActivity(WatchChatContinuation.type) { receiver.target = WatchChatContinuation($0) }
                .sheet(item: $receiver.target) { target in WatchChatReceipt(receiver: receiver, target: target).id(target.id) }
                .task(id: scenePhase) {
                    if scenePhase == .active { await phoneVoice.retryPendingIdeas() }
                }
                .alert(BoardWords.t("记想法", "アイデア音声メモ", "Voice idea"), isPresented: Binding(
                    get: { phoneVoice.ideaRecorderNotice != nil },
                    set: { if !$0 { phoneVoice.ideaRecorderNotice = nil } }
                ), presenting: phoneVoice.ideaRecorderNotice) { notice in
                    if notice == .pending {
                        Button(BoardWords.t("重试", "再試行", "Retry")) {
                            Task { await phoneVoice.retryPendingIdeas() }
                        }
                        Button(BoardWords.t("稍后", "あとで", "Later"), role: .cancel) {}
                    } else {
                        Button(BoardWords.t("好", "OK", "OK"), role: .cancel) {}
                    }
                } message: { notice in
                    switch notice {
                    case .micDenied:
                        Text(BoardWords.t("请在系统设置中允许麦克风访问，以便录下想法。", "アイデアを録音するには、「設定」でマイクへのアクセスを許可してください。", "Allow microphone access in Settings to record an idea."))
                    case .unavailable:
                        Text(BoardWords.t("无法开始录音，请稍后重试。", "録音を開始できません。しばらくしてからお試しください。", "Couldn’t start recording. Try again later."))

                    case .pending:
                        Text(BoardWords.t("没能存进想法池。录音还在本机，联网后可重试。", "アイデアに保存できませんでした。録音はこの端末にあります。接続後に再試行できます。", "Couldn’t save the idea. The recording is still on this device. Retry when you’re back online."))
                    case .notSaved:
                        Text(BoardWords.t("未能将这段录音加入上传队列。", "この録音をアップロード待ちにできませんでした。", "Couldn’t queue this recording for upload."))
                    }
                }
                .onOpenURL { url in
                    switch url.absoluteString {
                    case "digitaqdev://t114/board": T114PhoneVoice.route(record: false)
                    case "digitaqdev://t114/record" where T114PhoneVoice.shared.hasPMTake: T114PhoneVoice.route(record: true)
                    default: break
                    }
                }
        }
    }
}

struct WebScreen: UIViewControllerRepresentable {
    let receiver: WatchChatReceiver
    func makeUIViewController(context: Context) -> WebViewController {
        let host = WebViewController(); receiver.host = host; return host
    }

    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}

/// WidgetKit supplies its own activity when a widget has no URL. Only that
/// dedicated widget opens the microphone; a public URL cannot start recording.
final class LockWidgetScene: NSObject, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        for activity in options.userActivities { self.scene(scene, continue: activity) }
    }
    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        if activity.userInfo?[WidgetCenter.UserInfoKey.kind] as? String == "dd.lock.record" {
            T114PhoneVoice.route(record: true)
        }
    }
}

/// Only for native push: the notification delegate must be set before launch finishes, and APNs registration results land here.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = LockWidgetScene.self
        return config
    }
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        NWEBLegacyCleanup.runOnce()   // T-157
        NotificationActions.registerCategories()
        T114PhoneVoice.shared.install()
        PushCenter.shared.onAction = { action, text, info in
            await NotificationActions.handle(actionId: action, text: text, info: info)
        }
        PushCenter.shared.start()
        LiveBoard.start()   // T-088 看板进度实时活动
        WatchLink.shared.start()   // T-088 手表 App 的登录
        IdeaHost.shared.start()   // T-275 记灵感：本机待上传的灵感联网后自动上传
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushCenter.shared.didRegister(deviceToken: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        PushCenter.shared.didFailToRegister(error: error)
    }
}

// Adapted from NWEB ios/NWEBApp/NWEBApp/NWEBApp.swift and the AppDelegate in BackgroundSync.swift @ d277900
// ("ios: build number 5"). Digitaq Developer keeps only native push; there are no background tasks,
// background transfers or photo modules. To be replaced by the shared Swift package.
import SwiftUI
import UIKit
import WidgetKit

/// Digitaq Developer iOS shell: SwiftUI lifecycle + one full-screen WKWebView hosting the web client.
@main
struct DigitaqDevApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    @StateObject private var receiver = WatchChatReceiver()

    var body: some Scene {
        WindowGroup {
            WebScreen(receiver: receiver)
                .ignoresSafeArea()
                .onContinueUserActivity(WatchChatContinuation.type) { receiver.target = WatchChatContinuation($0) }
                .sheet(item: $receiver.target) { target in WatchChatReceipt(receiver: receiver, target: target).id(target.id) }
                .onOpenURL { url in
                    switch url.absoluteString {
                    case "digitaqdev://t114/board": T114PhoneVoice.route(record: false)
                    case "digitaqdev://t114/record" where T114PhoneVoice.shared.hasTake: T114PhoneVoice.route(record: true)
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

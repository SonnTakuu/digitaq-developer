// Adapted from NWEB ios/NWEBApp/NWEBApp/NWEBApp.swift and the AppDelegate in BackgroundSync.swift @ d277900
// ("ios: build number 5"). Digitaq Developer keeps only native push; there are no background tasks,
// background transfers or photo modules. To be replaced by the shared Swift package.
import SwiftUI
import UIKit

/// Digitaq Developer iOS shell: SwiftUI lifecycle + one full-screen WKWebView hosting the web client.
@main
struct DigitaqDevApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
        }
    }
}

struct WebScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebViewController {
        WebViewController()
    }

    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}

/// Only for native push: the notification delegate must be set before launch finishes, and APNs registration results land here.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        PushCenter.shared.start()
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushCenter.shared.didRegister(deviceToken: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        PushCenter.shared.didFailToRegister(error: error)
    }
}

// Verification-only (never compiled into the app by default; verify.sh copies it in temporarily).
// -T157Seed: schedule what the old NWEB shell scheduled, plus one Developer-owned request.
// -T157Dump: run the real cleanup, then write the pending/delivered lists to Documents/t157-<tag>.json.
import UIKit
import UserNotifications

enum T157Probe {
    static func run() {
        let args = ProcessInfo.processInfo.arguments
        let c = UNUserNotificationCenter.current()
        if args.contains("-T157Seed") {
            Task {
                c.requestAuthorization(options: [.provisional, .alert, .sound]) { _, _ in }; try? await Task.sleep(nanoseconds: 1_000_000_000)
                // exactly DailyUploadReminder.updateFallback()
                let item = UILocalNotification()
                item.fireDate = Date().addingTimeInterval(86_400)
                item.timeZone = .current; item.repeatCalendar = .current; item.repeatInterval = .day
                item.alertTitle = "照片备份"; item.alertBody = "打开 App，看看有没有照片需要上传。"
                item.soundName = UILocalNotificationDefaultSoundName
                item.userInfo = ["kind": "backup.reminder", "url": "/photos/library"]
                UIApplication.shared.scheduleLocalNotification(item)
                // DailyUploadReminder.receiveWake() request shape, delayed so it stays pending
                let a = UNMutableNotificationContent(); a.title = "照片备份"; a.body = "还有照片没传完，点开继续备份。"
                a.userInfo = ["kind": "backup.reminder", "url": "/photos/library"]
                try? await c.add(UNNotificationRequest(identifier: "backup.reminder.now", content: a,
                    trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3600, repeats: false)))
                // Developer's own (same shape as NotificationActions failure notice)
                let b = UNMutableNotificationContent(); b.title = "DD own"; b.body = "keep me"
                try? await c.add(UNNotificationRequest(identifier: "dd.failed.keep", content: b,
                    trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3600, repeats: false)))
                UserDefaults.standard.set(Data("x".utf8), forKey: "NWEBUploadReminderFallback")
                UserDefaults.standard.set(Data("x".utf8), forKey: "NWEBUploadReminderDay")
                UserDefaults.standard.set("tok", forKey: "NWEBPushLastToken")
                try? await Task.sleep(nanoseconds: 1_500_000_000)
                await dump("seeded")
            }
        } else if args.contains("-T157Dump") {
            NWEBLegacyCleanup.runOnce()
            Task { try? await Task.sleep(nanoseconds: 3_000_000_000); await dump("after") }
        }
    }

    static func dump(_ tag: String) async {
        let c = UNUserNotificationCenter.current()
        let p = await c.pendingNotificationRequests()
        let d = await c.deliveredNotifications()
        let ui = (UIApplication.shared.scheduledLocalNotifications ?? []).map {
            "UILocalNotification kind=\($0.userInfo?["kind"] ?? "-") repeat=\($0.repeatInterval.rawValue)" }
        let u = UserDefaults.standard
        let out: [String: Any] = [
            "pendingUN": p.map { "\($0.identifier) kind=\($0.content.userInfo["kind"] ?? "-") title=\($0.content.title)" },
            "delivered": d.map { $0.request.identifier }, "scheduledLocal": ui,
            "defaults": ["NWEBUploadReminderDay": u.object(forKey: "NWEBUploadReminderDay") != nil,
                         "NWEBUploadReminderFallback": u.object(forKey: "NWEBUploadReminderFallback") != nil,
                         "NWEBPushLastToken": u.object(forKey: "NWEBPushLastToken") != nil,
                         "marker": u.bool(forKey: NWEBLegacyCleanup.doneKey)]]
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
            .write(to: dir.appendingPathComponent("t157-\(tag).json"))
    }
}

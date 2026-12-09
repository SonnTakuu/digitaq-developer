// T-157: earlier Developer builds shipped the NWEB shell under this same bundle id. Their scheduled
// notifications, background-task requests and settings survive an upgrade and nothing here cancels them
// (the daily "有没有照片需要上传" reminder kept firing). Runs once per install, then leaves a marker.
import BackgroundTasks
import UIKit
import UserNotifications

enum NWEBLegacyCleanup {
    static let doneKey = "DDNWEBLegacyCleanupDone"
    /// userInfo["kind"] values the NWEB shell used for its notifications (local and delivered).
    static let kinds: Set<String> = ["backup.reminder", "backup.reminder.check", "health.candidate", "video.publish"]
    /// Request identifiers the NWEB shell used (exact or prefix).
    static let idPrefixes = ["backup.reminder", "health.candidate.", "video.publish"]
    /// UserDefaults keys only the NWEB shell wrote. NWEBPushLastToken / NWEBPushTrace are
    /// still used by Developer's shared shell and stay.
    static let defaultsKeys = ["NWEBUploadReminderDay", "NWEBUploadReminderFallback", "NWEBCandidateNotificationSettings",
        "NWEBBackupExtensionLast", "NWEBBackupLastResult", "NWEBBackupUploadPathAvailable", "NWEBUploadPathAvailable",
        "NWEBHealthEnabled", "NWEBHealthLastNotificationDay", "NWEBOfflineRefresh", "NWEBSavedChannel", "NWEBDefaultChannel",
        "NWEBPhotoAIAuto", "NWEBPhotoAINet", "NWEBVideoSmartEager", "NWEBNativeVideo", "NWEBPlayerRenderer", "NWEBPlayerVolume"]

    static func isLegacy(kind: Any?, identifier: String) -> Bool {
        if let k = kind as? String, kinds.contains(k) { return true }
        return idPrefixes.contains { identifier.hasPrefix($0) }
    }

    static func runOnce(defaults: UserDefaults = .standard, center: UNUserNotificationCenter = .current()) {
        guard !defaults.bool(forKey: doneKey) else { return }
        let app = UIApplication.shared
        for n in app.scheduledLocalNotifications ?? [] where isLegacy(kind: n.userInfo?["kind"], identifier: "") {
            app.cancelLocalNotification(n)
        }
        BGTaskScheduler.shared.cancelAllTaskRequests()   // Developer registers no background tasks
        for k in defaultsKeys { defaults.removeObject(forKey: k) }
        Task {
            let pending = await center.pendingNotificationRequests()
            center.removePendingNotificationRequests(withIdentifiers:
                pending.filter { isLegacy(kind: $0.content.userInfo["kind"], identifier: $0.identifier) }.map(\.identifier))
            let delivered = await center.deliveredNotifications()
            center.removeDeliveredNotifications(withIdentifiers:
                delivered.filter { isLegacy(kind: $0.request.content.userInfo["kind"], identifier: $0.request.identifier) }
                    .map(\.request.identifier))
            defaults.set(true, forKey: doneKey)
        }
    }
}

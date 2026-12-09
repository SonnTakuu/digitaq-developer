import UserNotifications

extension BoardModel: UNUserNotificationCenterDelegate {
    func enableNotifications() async {
        guard signedIn else { return }
        let center = UNUserNotificationCenter.current()
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound])
        }
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound] }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                             withCompletionHandler completion: @escaping () -> Void) {
        let target = response.actionIdentifier == UNNotificationDefaultActionIdentifier ? Self.destination(response.notification.request.content.userInfo) : nil
        Task { @MainActor in
            if let target { self.open = Open(destination: target) }
            completion() // WatchKit finishes activating its scene here; call back on the main thread.
        }
    }
    nonisolated static func destination(_ info: [AnyHashable: Any]) -> Destination {
        func id(_ value: Any?) -> String? {
            guard let s = value as? String, (1...64).contains(s.utf8.count), s.utf8.allSatisfy({ (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45 || $0 == 95 }) else { return nil }; return s
        }
        if info["kind"] as? String == "collab.card" {
            if let card = info["card"] as? [String: Any], let key = id(card["id"]) { return .card(key) }
            if let ids = info["watchCards"] as? [String], !ids.isEmpty, ids.allSatisfy({ id($0) != nil }), Set(ids).count == ids.count { return .batch(ids) }
        }
        if let m = info["watchMessage"] as? [String: Any], let conv = id(m["conv"]), let key = id(m["id"]), let seq = m["seq"] as? Int, seq > 0 {
            return .chat(.init(conv: conv, id: key, seq: seq))
        }
        return .missing
    }
}

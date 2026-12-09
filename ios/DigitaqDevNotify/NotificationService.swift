// T-088: notification service extension. A card notification arrives with `mutable-content`
// and the card's buttons in `card.acts`; this registers a category for that card and points
// the notification at it, so the buttons show on the lock screen and on Apple Watch.
import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var content: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        handler = contentHandler
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
              let card = CardActions.card(content.userInfo) else {
            contentHandler(request.content)
            return
        }
        self.content = content
        let center = UNUserNotificationCenter.current()
        center.getNotificationCategories { existing in
            center.setNotificationCategories(CardActions.merged(existing, adding: CardActions.category(card)))
            // 读回一次再交出通知：登记是异步的，系统按类别找按钮前要先生效。
            center.getNotificationCategories { _ in
                content.categoryIdentifier = card.category
                self.finish(content)
            }
        }
    }

    /// 时间快到了（扩展的处理时间有限）：原样交出，用启动时登记的「回复」类别。
    override func serviceExtensionTimeWillExpire() {
        if let content { finish(content) }
    }

    private func finish(_ content: UNNotificationContent) {
        guard let h = handler else { return }
        handler = nil
        h(content)
    }
}

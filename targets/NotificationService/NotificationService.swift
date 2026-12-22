// Hands a countdown push (Rez about to act, a hire to undo) to Notifee before
// iOS shows it (docs/NOTIFICATIONS_DESIGN.md), so a press on its Stop / Undo
// button reaches the app's notification code — Firebase's own handler never
// says which button was pressed. The server marks those pushes with
// `notifee_options` (skofy-backend app/core/firebase.py); every other push is
// shown exactly as it came.
import UserNotifications
import RNNotifeeCore

class NotificationService: UNNotificationServiceExtension {
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttemptContent: UNMutableNotificationContent?

  override func didReceive(_ request: UNNotificationRequest,
                           withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    self.contentHandler = contentHandler
    bestAttemptContent = request.content.mutableCopy() as? UNMutableNotificationContent
    guard let content = bestAttemptContent else {
      contentHandler(request.content)
      return
    }
    NotifeeExtensionHelper.populateNotificationContent(request, with: content, withContentHandler: contentHandler)
  }

  override func serviceExtensionTimeWillExpire() {
    // Out of time: shown as it came, never lost.
    if let contentHandler = contentHandler, let content = bestAttemptContent {
      contentHandler(content)
    }
  }
}

/**
 * Hands countdown pushes to Notifee so their Stop / Undo button reaches the
 * app (docs/NOTIFICATIONS_DESIGN.md). Built by @bacons/apple-targets; its
 * pod is in pods.rb.
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = () => ({
  type: 'notification-service',
  name: 'NotificationService',
  deploymentTarget: '15.1',
});

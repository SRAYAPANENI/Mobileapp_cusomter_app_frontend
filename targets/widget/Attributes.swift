// The two lock-screen cards (docs/NOTIFICATIONS_DESIGN.md), as the widget
// draws them. The same definitions live in
// modules/dodorez-live-activity/ios/LiveActivityAttributes.swift (the app
// side): ActivityKit matches the two by name and fields, and the server's
// pushes (skofy-backend app/services/live_activity_service.py) fill the same
// fields. Change one, change all three.
import ActivityKit
import Foundation

/// Rez about to act, or a hire to undo: counts down, with Stop / Undo.
@available(iOS 16.1, *)
struct CountdownAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var title: String
    var body: String
    /// When it acts, in seconds since 1970.
    var actAt: Double
    /// "Stop" or "Undo".
    var button: String
    /// The stop token: opens only this one thing.
    var token: String
    /// "counting", "stopped" or "over".
    var state: String
  }

  var key: String
  var kind: String
  var ref: String
  var route: String
  var role: String
  var stopUrl: String
}

/// A hired job, step by step.
@available(iOS 16.1, *)
struct JobTrackerAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var steps: [String]
    var at: Int
    /// "", "DONE", "CANCELLED" or "DISPUTED".
    var ended: String
    var title: String
    var body: String
    /// The other person: the provider for a customer, the customer for a provider.
    var who: String
    var byAgent: Bool
  }

  var jobId: String
  var jobTitle: String
  var role: String
}

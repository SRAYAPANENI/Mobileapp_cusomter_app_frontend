// The app's side of the lock-screen cards (docs/NOTIFICATIONS_DESIGN.md):
// hands the server the keys Apple gives this iPhone (to start a card by push,
// and to move each card on), starts and ends cards while the app is open, and
// says when one ends. The cards are drawn by targets/widget.
import ActivityKit
import ExpoModulesCore
import Foundation

public class DodorezLiveActivityModule: Module {
  private let lock = NSLock()
  private var watched = Set<String>()
  private var observing = false

  public func definition() -> ModuleDefinition {
    Name("DodorezLiveActivity")

    Events("onStartToken", "onActivityToken", "onActivityEnded")

    Function("isSupported") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    /// Starting by push needs iOS 17.2: before it, the app starts cards itself.
    Function("canStartByPush") { () -> Bool in
      if #available(iOS 17.2, *) { return true }
      return false
    }

    Function("observe") {
      self.observe()
    }

    Function("keys") { () -> [String] in
      guard #available(iOS 16.2, *) else { return [] }
      return Activity<CountdownAttributes>.activities.map { $0.attributes.key }
        + Activity<JobTrackerAttributes>.activities.map { "job:\($0.attributes.jobId)" }
    }

    AsyncFunction("startCountdown") { (attributes: [String: Any], state: [String: Any]) in
      guard #available(iOS 16.2, *) else { return }
      guard let attrs = Self.countdownAttributes(attributes), let content = Self.countdownState(state) else { return }
      if Activity<CountdownAttributes>.activities.contains(where: { $0.attributes.key == attrs.key }) { return }
      _ = try? Activity.request(
        attributes: attrs,
        content: ActivityContent(state: content, staleDate: Date(timeIntervalSince1970: content.actAt)),
        pushType: .token)
    }

    AsyncFunction("showJob") { (attributes: [String: Any], state: [String: Any]) in
      guard #available(iOS 16.2, *) else { return }
      guard let attrs = Self.jobAttributes(attributes), let content = Self.jobState(state) else { return }
      let showing = Activity<JobTrackerAttributes>.activities.filter { $0.attributes.jobId == attrs.jobId }
      if showing.isEmpty {
        if !content.ended.isEmpty { return }
        _ = try? Activity.request(attributes: attrs, content: ActivityContent(state: content, staleDate: nil),
                                  pushType: .token)
        return
      }
      for activity in showing {
        if content.ended.isEmpty {
          await activity.update(ActivityContent(state: content, staleDate: nil))
        } else {
          await activity.end(ActivityContent(state: content, staleDate: nil),
                             dismissalPolicy: .after(Date().addingTimeInterval(15 * 60)))
        }
      }
    }

    AsyncFunction("end") { (key: String) in
      guard #available(iOS 16.2, *) else { return }
      await DodorezLiveActivities.end(key: key)
    }
  }

  // ── Keys from Apple, handed to the app's JavaScript for the server ───────

  private func observe() {
    lock.lock()
    let first = !observing
    observing = true
    lock.unlock()
    guard first, #available(iOS 16.2, *) else { return }

    if #available(iOS 17.2, *) {
      Task {
        for await data in Activity<CountdownAttributes>.pushToStartTokenUpdates {
          self.sendEvent("onStartToken", ["attributes": "Countdown", "token": data.hex])
        }
      }
      Task {
        for await data in Activity<JobTrackerAttributes>.pushToStartTokenUpdates {
          self.sendEvent("onStartToken", ["attributes": "JobTracker", "token": data.hex])
        }
      }
    }
    Task {
      for activity in Activity<CountdownAttributes>.activities { self.watch(activity, key: activity.attributes.key) }
      for await activity in Activity<CountdownAttributes>.activityUpdates {
        self.watch(activity, key: activity.attributes.key)
      }
    }
    Task {
      for activity in Activity<JobTrackerAttributes>.activities { self.watch(activity, key: "job:\(activity.attributes.jobId)") }
      for await activity in Activity<JobTrackerAttributes>.activityUpdates {
        self.watch(activity, key: "job:\(activity.attributes.jobId)")
      }
    }
  }

  @available(iOS 16.2, *)
  private func watch<T: ActivityAttributes>(_ activity: Activity<T>, key: String) {
    lock.lock()
    let isNew = watched.insert(activity.id).inserted
    lock.unlock()
    guard isNew else { return }
    // One card per key: two pushes can start the same one before the server
    // has this card's key, so an older card for it is ended. Only on a card
    // still going: one that ended stays ended.
    if activity.activityState == .active {
      let mine = activity.id
      Task {
        for other in Activity<T>.activities where other.id != mine && Self.key(of: other) == key
          && other.activityState == .active {
          await other.end(nil, dismissalPolicy: .immediate)
        }
      }
    }
    Task {
      for await token in activity.pushTokenUpdates {
        self.sendEvent("onActivityToken", ["key": key, "token": token.hex])
      }
    }
    Task {
      for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
        // The server forgets every key it has for this card: not while
        // another card for it still shows (the one that replaced it).
        let stillShowing = Activity<T>.activities.contains {
          $0.id != activity.id && Self.key(of: $0) == key && $0.activityState == .active
        }
        if !stillShowing { self.sendEvent("onActivityEnded", ["key": key]) }
      }
    }
  }

  @available(iOS 16.2, *)
  private static func key<T: ActivityAttributes>(of activity: Activity<T>) -> String {
    if let a = activity.attributes as? CountdownAttributes { return a.key }
    if let a = activity.attributes as? JobTrackerAttributes { return "job:\(a.jobId)" }
    return ""
  }

  // ── From the JavaScript's dictionaries ───────────────────────────────────

  @available(iOS 16.2, *)
  private static func countdownAttributes(_ d: [String: Any]) -> CountdownAttributes? {
    guard let key = d["key"] as? String else { return nil }
    return CountdownAttributes(
      key: key, kind: d["kind"] as? String ?? "", ref: d["ref"] as? String ?? "",
      route: d["route"] as? String ?? "", role: d["role"] as? String ?? "",
      stopUrl: d["stopUrl"] as? String ?? "")
  }

  @available(iOS 16.2, *)
  private static func countdownState(_ d: [String: Any]) -> CountdownAttributes.ContentState? {
    guard let actAt = (d["actAt"] as? NSNumber)?.doubleValue else { return nil }
    return CountdownAttributes.ContentState(
      title: d["title"] as? String ?? "", body: d["body"] as? String ?? "", actAt: actAt,
      button: d["button"] as? String ?? "Stop", token: d["token"] as? String ?? "",
      state: d["state"] as? String ?? "counting")
  }

  @available(iOS 16.2, *)
  private static func jobAttributes(_ d: [String: Any]) -> JobTrackerAttributes? {
    guard let jobId = d["jobId"] as? String else { return nil }
    return JobTrackerAttributes(jobId: jobId, jobTitle: d["jobTitle"] as? String ?? "", role: d["role"] as? String ?? "")
  }

  @available(iOS 16.2, *)
  private static func jobState(_ d: [String: Any]) -> JobTrackerAttributes.ContentState? {
    guard let steps = d["steps"] as? [String], steps.count >= 2,
          let at = (d["at"] as? NSNumber)?.intValue, at >= 0, at < steps.count else { return nil }
    return JobTrackerAttributes.ContentState(
      steps: steps, at: at, ended: d["ended"] as? String ?? "", title: d["title"] as? String ?? "",
      body: d["body"] as? String ?? "", who: d["who"] as? String ?? "", byAgent: d["byAgent"] as? Bool ?? false)
  }
}

/// For the card's Stop / Undo button (targets/widget/_shared): it runs in the
/// app, so it ends its own card here once the server has answered.
public enum DodorezLiveActivities {
  @available(iOS 16.2, *)
  public static func end(key: String) async {
    for activity in Activity<CountdownAttributes>.activities where activity.attributes.key == key {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    for activity in Activity<JobTrackerAttributes>.activities where "job:\(activity.attributes.jobId)" == key {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
  }

  /// The button's answer, on the card for a few seconds, then it goes.
  @available(iOS 16.2, *)
  public static func answered(key: String, title: String, body: String) async {
    for activity in Activity<CountdownAttributes>.activities where activity.attributes.key == key {
      var state = activity.content.state
      state.title = title
      state.body = body
      state.state = "stopped"
      await activity.end(ActivityContent(state: state, staleDate: nil),
                         dismissalPolicy: .after(Date().addingTimeInterval(8)))
    }
  }
}

private extension Data {
  var hex: String { map { String(format: "%02x", $0) }.joined() }
}

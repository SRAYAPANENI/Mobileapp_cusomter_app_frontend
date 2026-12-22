// Dodorez on the lock screen and in the Dynamic Island (docs/NOTIFICATIONS_DESIGN.md):
// the cards "Clear" in Notification Centre doesn't reach.
//
// - Countdown: Rez about to act (or a hire to undo), ticking down on its own,
//   with Stop / Undo that works without opening the app (iOS 17+; before it,
//   a tap opens the app where it can be stopped).
// - Job: a hired job, step by step, until it's done.
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct DodorezWidgets: WidgetBundle {
  var body: some Widget {
    CountdownLiveActivity()
    JobLiveActivity()
  }
}

// ── The app's look ──────────────────────────────────────────────────────────

enum Brand {
  static let yellow = Color(red: 1.0, green: 0.808, blue: 0.282)      // #FFCE48
  static let ink = Color(red: 0.067, green: 0.067, blue: 0.067)       // #111111
  static let card = Color(red: 0.11, green: 0.11, blue: 0.118)        // #1C1C1E
  static let muted = Color(red: 0.612, green: 0.639, blue: 0.686)     // #9CA3AF
  static let done = Color(red: 0.020, green: 0.588, blue: 0.412)      // #059669
}

/// Where a tap goes: the app's own screen for it (expo-router deep link).
enum Links {
  static let scheme = AppLinks.scheme

  static func url(_ route: String) -> URL? {
    let path = route.hasPrefix("/") ? String(route.dropFirst()) : route
    return URL(string: "\(scheme)://\(path)")
  }
}

// ── Countdown ───────────────────────────────────────────────────────────────

/// Ticks down by itself (the system draws it); "0:00" once its time has passed.
struct CountdownClock: View {
  let actAt: Double
  let stale: Bool

  var body: some View {
    let end = Date(timeIntervalSince1970: actAt)
    if !stale && end > Date() {
      Text(timerInterval: Date()...end, countsDown: true)
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
    } else {
      Text("0:00").monospacedDigit()
    }
  }
}

struct CountdownButton: View {
  let attributes: CountdownAttributes
  let state: CountdownAttributes.ContentState
  let stale: Bool

  private var canPress: Bool { !attributes.stopUrl.isEmpty && !state.token.isEmpty }

  var body: some View {
    if state.state == "counting" && !stale {
      if #available(iOS 17.0, *) {
        if canPress {
          Button(intent: StopCountdownIntent(key: attributes.key, token: state.token, url: attributes.stopUrl,
                                             undo: state.button == "Undo")) {
            Text(state.button)
              .font(.subheadline.weight(.semibold))
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .tint(Brand.yellow)
          .foregroundColor(Brand.ink)
        } else {
          OpenToStop(route: attributes.route, button: state.button)
        }
      } else {
        OpenToStop(route: attributes.route, button: state.button)
      }
    }
  }
}

/// Before iOS 17 a card can't run the button itself: it opens the app there.
struct OpenToStop: View {
  let route: String
  let button: String

  var body: some View {
    if let link = Links.url(route) {
      Link(destination: link) {
        Text("Open to \(button.lowercased())")
          .font(.subheadline.weight(.semibold))
          .frame(maxWidth: .infinity)
          .padding(.vertical, 8)
          .background(Brand.yellow, in: Capsule())
          .foregroundColor(Brand.ink)
      }
    }
  }
}

struct CountdownLockScreen: View {
  let context: ActivityViewContext<CountdownAttributes>

  var body: some View {
    let state = context.state
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline) {
        Label("Dodorez", systemImage: "sparkles")
          .font(.caption.weight(.semibold))
          .foregroundColor(Brand.yellow)
        Spacer()
        if state.state == "counting" {
          CountdownClock(actAt: state.actAt, stale: context.isStale)
            .font(.title3.weight(.semibold))
            .foregroundColor(.white)
            .frame(maxWidth: 90, alignment: .trailing)
        }
      }
      Text(state.title)
        .font(.headline)
        .foregroundColor(.white)
        .lineLimit(2)
      if !state.body.isEmpty {
        Text(state.body)
          .font(.subheadline)
          .foregroundColor(Brand.muted)
          .lineLimit(2)
      }
      if context.isStale && state.state == "counting" {
        Text("Its time has passed — open the app to see what it did.")
          .font(.caption)
          .foregroundColor(Brand.muted)
      }
      CountdownButton(attributes: context.attributes, state: state, stale: context.isStale)
    }
    .padding(16)
  }
}

struct CountdownLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: CountdownAttributes.self) { context in
      CountdownLockScreen(context: context)
        .activityBackgroundTint(Brand.card)
        .activitySystemActionForegroundColor(Brand.yellow)
        .widgetURL(Links.url(context.attributes.route))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: "sparkles").foregroundColor(Brand.yellow).font(.title3)
        }
        DynamicIslandExpandedRegion(.trailing) {
          if context.state.state == "counting" {
            CountdownClock(actAt: context.state.actAt, stale: context.isStale)
              .font(.title3.weight(.semibold))
              .frame(maxWidth: 80, alignment: .trailing)
          }
        }
        DynamicIslandExpandedRegion(.center) {
          Text(context.state.title).font(.subheadline.weight(.semibold)).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(spacing: 8) {
            if !context.state.body.isEmpty {
              Text(context.state.body).font(.caption).foregroundColor(Brand.muted).lineLimit(2)
            }
            CountdownButton(attributes: context.attributes, state: context.state, stale: context.isStale)
          }
        }
      } compactLeading: {
        Image(systemName: "sparkles").foregroundColor(Brand.yellow)
      } compactTrailing: {
        CountdownClock(actAt: context.state.actAt, stale: context.isStale)
          .frame(maxWidth: 44)
          .foregroundColor(Brand.yellow)
      } minimal: {
        Image(systemName: "timer").foregroundColor(Brand.yellow)
      }
      .widgetURL(Links.url(context.attributes.route))
      .keylineTint(Brand.yellow)
    }
  }
}

// ── A hired job ─────────────────────────────────────────────────────────────

struct StepsBar: View {
  let steps: [String]
  let at: Int
  let ended: String

  var body: some View {
    HStack(spacing: 4) {
      ForEach(steps.indices, id: \.self) { i in
        Capsule()
          .fill(i <= at || ended == "DONE" ? (ended == "CANCELLED" ? Brand.muted : Brand.yellow) : Color.white.opacity(0.18))
          .frame(height: 5)
      }
    }
  }
}

struct JobLockScreen: View {
  let context: ActivityViewContext<JobTrackerAttributes>

  var body: some View {
    let s = context.state
    let step = s.steps.indices.contains(s.at) ? s.steps[s.at] : ""
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text(context.attributes.jobTitle)
          .font(.caption.weight(.semibold))
          .foregroundColor(Brand.yellow)
          .lineLimit(1)
        Spacer()
        Text(JobWords.who(context.attributes.role, s))
          .font(.caption)
          .foregroundColor(Brand.muted)
          .lineLimit(1)
      }
      Text(JobWords.headline(s, step: step))
        .font(.headline)
        .foregroundColor(.white)
        .lineLimit(2)
      if !s.body.isEmpty {
        Text(s.body).font(.subheadline).foregroundColor(Brand.muted).lineLimit(2)
      }
      StepsBar(steps: s.steps, at: s.at, ended: s.ended)
      HStack {
        Text(s.steps.first ?? "").font(.caption2).foregroundColor(Brand.muted)
        Spacer()
        Text(s.steps.last ?? "").font(.caption2).foregroundColor(Brand.muted)
      }
    }
    .padding(16)
  }
}

enum JobWords {
  static func headline(_ s: JobTrackerAttributes.ContentState, step: String) -> String {
    switch s.ended {
    case "DONE": return "Done"
    case "CANCELLED": return "Cancelled"
    case "DISPUTED": return "In a dispute — Dodorez is looking into it"
    default: return s.title.isEmpty ? step : s.title
    }
  }

  static func who(_ role: String, _ s: JobTrackerAttributes.ContentState) -> String {
    if s.who.isEmpty { return "" }
    return role == "provider" ? "For \(s.who)" : (s.byAgent ? "Booked for you · \(s.who)" : s.who)
  }
}

struct JobLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: JobTrackerAttributes.self) { context in
      JobLockScreen(context: context)
        .activityBackgroundTint(Brand.card)
        .activitySystemActionForegroundColor(Brand.yellow)
        .widgetURL(Links.url(AppLinks.jobRoute(context.attributes.jobId)))
    } dynamicIsland: { context in
      let s = context.state
      let step = s.steps.indices.contains(s.at) ? s.steps[s.at] : ""
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: "figure.walk").foregroundColor(Brand.yellow)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(JobWords.headline(s, step: step)).font(.subheadline.weight(.semibold)).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Text(context.attributes.jobTitle).font(.caption).foregroundColor(Brand.muted).lineLimit(1)
            StepsBar(steps: s.steps, at: s.at, ended: s.ended)
          }
        }
      } compactLeading: {
        Image(systemName: "figure.walk").foregroundColor(Brand.yellow)
      } compactTrailing: {
        Text("\(min(s.at + 1, s.steps.count))/\(s.steps.count)").monospacedDigit().foregroundColor(Brand.yellow)
      } minimal: {
        Image(systemName: "figure.walk").foregroundColor(Brand.yellow)
      }
      .widgetURL(Links.url(AppLinks.jobRoute(context.attributes.jobId)))
      .keylineTint(Brand.yellow)
    }
  }
}

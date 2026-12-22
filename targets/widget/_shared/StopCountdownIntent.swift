// The Stop / Undo button on a countdown card (docs/NOTIFICATIONS_DESIGN.md).
//
// In _shared: built into the widget (which shows the button) and into the
// app (where iOS runs it — a LiveActivityIntent runs in the app's process,
// started in the background if it's closed). It sends the card's stop token
// to the server — the token is the key, so it needs no login — then shows the
// answer on the card for a moment and ends it.
import AppIntents
import Foundation

#if canImport(DodorezLiveActivity)
import DodorezLiveActivity
#endif

@available(iOS 17.0, *)
struct StopCountdownIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Stop or undo"
  static var description = IntentDescription("Stops what your agent is about to do, or undoes its hire.")
  static var isDiscoverable: Bool = false

  @Parameter(title: "Key") var key: String
  @Parameter(title: "Token") var token: String
  @Parameter(title: "URL") var url: String
  @Parameter(title: "Undo") var undo: Bool

  init() {}

  init(key: String, token: String, url: String, undo: Bool) {
    self.key = key
    self.token = token
    self.url = url
    self.undo = undo
  }

  func perform() async throws -> some IntentResult {
    let (ok, message) = await send()
    #if canImport(DodorezLiveActivity)
    if ok {
      await DodorezLiveActivities.answered(
        key: key, title: undo ? "Undone" : "Stopped",
        body: undo ? "The job is open to applicants again." : "It won't go ahead — it's your call now.")
    } else {
      await DodorezLiveActivities.answered(key: key, title: undo ? "Couldn't undo it" : "Couldn't stop it",
                                           body: message)
    }
    #endif
    return .result()
  }

  /// The server's answer: done, or why not in its own words.
  private func send() async -> (Bool, String) {
    let fallback = "Open the app to see where it stands."
    guard let endpoint = URL(string: url) else { return (false, fallback) }
    var request = URLRequest(url: endpoint, timeoutInterval: 15)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["token": token])
    guard let (data, response) = try? await URLSession.shared.data(for: request),
          let http = response as? HTTPURLResponse else {
      return (false, "No connection — " + fallback.lowercased())
    }
    if (200..<300).contains(http.statusCode) { return (true, "") }
    let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    return (false, json?["message"] as? String ?? fallback)
  }
}

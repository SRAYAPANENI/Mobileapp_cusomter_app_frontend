// This app's own links, for a tap on a card (expo-router deep links).
// The one file that differs between the two apps' widgets.
enum AppLinks {
  /// app.json's "scheme".
  static let scheme = "skofycustomerapp"

  /// A hired job: where it's tracked.
  static func jobRoute(_ jobId: String) -> String { "/track-provider?jobId=\(jobId)" }
}

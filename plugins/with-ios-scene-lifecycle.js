const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

// iOS 27 stops any app built with its SDK that hasn't adopted the UIScene
// lifecycle: it crashes at launch, before JS runs (UIKit's
// UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption). Expo SDK 54's
// AppDelegate template predates that rule.
//
// React Native still starts in didFinishLaunching, into the same window: a
// VoIP push or a background location update launches the app with no scene at
// all, and JS has to run then too. The scene only puts that window on screen.
// With scenes UIKit no longer calls the app delegate for links or for
// active/background changes, so those are passed on to it (Expo modules,
// React Native's Linking and Firebase listen there).
const MARKER = 'class SceneDelegate';

function withSceneDelegate(config) {
  return withAppDelegate(config, (config) => {
    const { contents, language } = config.modResults;
    if (contents.includes(MARKER)) return config;
    if (language !== 'swift' || !/var window: UIWindow\?/.test(contents)) {
      throw new Error('with-ios-scene-lifecycle: expected a Swift AppDelegate with `var window: UIWindow?`');
    }
    config.modResults.contents = `${contents}
@objc(SceneDelegate)
${MARKER}: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene, let appWindow = appDelegate?.window else { return }
    appWindow.windowScene = windowScene
    appWindow.frame = windowScene.coordinateSpace.bounds
    window = appWindow
    appWindow.makeKeyAndVisible()

    // Opened by a link while not running: not in launchOptions any more.
    open(connectionOptions.urlContexts)
    connectionOptions.userActivities.forEach { resume($0) }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    open(URLContexts)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    resume(userActivity)
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    appDelegate?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    appDelegate?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    appDelegate?.applicationDidEnterBackground(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    appDelegate?.applicationWillEnterForeground(UIApplication.shared)
  }

  private func open(_ contexts: Set<UIOpenURLContext>) {
    for context in contexts {
      var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
      if let source = context.options.sourceApplication { options[.sourceApplication] = source }
      if let annotation = context.options.annotation { options[.annotation] = annotation }
      _ = appDelegate?.application(UIApplication.shared, open: context.url, options: options)
    }
  }

  private func resume(_ userActivity: NSUserActivity) {
    _ = appDelegate?.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}
`;
    return config;
  });
}

function withSceneManifest(config) {
  return withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          { UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: 'SceneDelegate' },
        ],
      },
    };
    return config;
  });
}

module.exports = (config) => withSceneManifest(withSceneDelegate(config));

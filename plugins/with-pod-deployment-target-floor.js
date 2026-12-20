const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

// Several third-party pods (SDWebImage, GoogleUtilities/GoogleDataTransport's
// privacy-manifest resource bundles, react-native-maps, PromisesObjC, RNSVG's
// privacy bundle) still declare their OWN old IPHONEOS_DEPLOYMENT_TARGET
// (9.0-12.4) in their podspecs. react_native_post_install's own deployment-
// target handling doesn't touch these — Apple's current Xcode toolchain
// hard-errors ("range of supported deployment target versions is 15.0 to
// 27.0.x") instead of just warning like older Xcode did, so the archive
// build fails outright without this floor.
const MARKER = '# with-pod-deployment-target-floor';

module.exports = function withPodDeploymentTargetFloor(config) {
  return withDangerousMod(config, [
    'ios',
    async (config) => {
      const podfilePath = path.join(config.modRequest.platformProjectRoot, 'Podfile');
      let contents = fs.readFileSync(podfilePath, 'utf-8');
      if (contents.includes(MARKER)) return config;

      const snippet = `
    ${MARKER}
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        current = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current && Gem::Version.new(current) < Gem::Version.new('15.1')
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
        end
      end
    end
`;

      const anchor = ':ccache_enabled => ccache_enabled?(podfile_properties),\n    )';
      if (!contents.includes(anchor)) {
        throw new Error('with-pod-deployment-target-floor: could not find react_native_post_install call in Podfile to anchor on');
      }
      contents = contents.replace(anchor, `${anchor}\n${snippet}`);
      fs.writeFileSync(podfilePath, contents);
      return config;
    },
  ]);
};

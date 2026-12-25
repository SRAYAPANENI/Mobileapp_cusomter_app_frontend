#!/usr/bin/env node
// Runs this app's Maestro flows (ui-tests/flows/) on the Android emulator,
// against the backend on this PC — never the live server.
//
//   python skofy-backend/scripts/local_stack.py up     # first
//   node ui-tests/build-apk.js                          # after app changes
//   node ui-tests/run.js [flow.yaml ...] [--no-install]
//
// Checks the backend answers and an emulator is connected, installs the UI
// test APK, puts the emulator where the test provider works, then runs the
// flows. Results (JUnit XML, screenshots) go to ui-tests/results/.
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const APP = path.resolve(__dirname, '..');
const APP_ID = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')).expo.android.package;
const APK = path.join(APP, 'android', 'app', 'build', 'outputs', 'apk', 'uitest', 'app-uitest.apk');
const RESULTS = path.join(__dirname, 'results');
const EMULATOR_HOME = { lat: 37.422, lng: -122.0841 };   // skofy-backend/scripts/local_stack.py
const MAESTRO = process.env.MAESTRO_BIN || path.join(
  process.env.LOCALAPPDATA || os.homedir(), 'maestro-cli', 'maestro', 'bin',
  process.platform === 'win32' ? 'maestro.bat' : 'maestro');

const args = process.argv.slice(2);
const install = !args.includes('--no-install');
const flows = args.filter((a) => !a.startsWith('--'));

function fail(message) {
  console.error(message);
  process.exit(1);
}

function adb(...a) {
  return execFileSync('adb', a, { encoding: 'utf8', timeout: 600_000 }).trim();
}

function health() {
  return new Promise((resolve) => {
    http.get('http://127.0.0.1:8200/v1/health', (r) => resolve(r.statusCode === 200)).on('error', () => resolve(false));
  });
}

(async () => {
  if (!(await health())) fail('The UI backend isn\'t answering on 127.0.0.1:8200. Run: python skofy-backend/scripts/local_stack.py up');
  if (!/\bdevice$/m.test(adb('devices'))) fail('No emulator is connected (adb devices).');
  if (adb('shell', 'getprop', 'sys.boot_completed') !== '1') fail('The emulator is still booting.');
  if (!fs.existsSync(MAESTRO)) fail(`Maestro isn't at ${MAESTRO} (set MAESTRO_BIN).`);

  if (install) {
    if (!fs.existsSync(APK)) fail('No UI test APK yet. Run: node ui-tests/build-apk.js');
    console.log(`Installing ${path.relative(APP, APK)} ...`);
    adb('install', '-r', APK);
  }
  adb('emu', 'geo', 'fix', String(EMULATOR_HOME.lng), String(EMULATOR_HOME.lat));
  // A slow emulator throws "System UI isn't responding" over the app, which
  // hides it from Maestro. Those system pop-ups mean nothing for the app.
  adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1');
  // The flows sign the same test accounts in on the server, and a new sign-in
  // ends the old session (one device per role). The other Dodorez app, left
  // running from its own flows, then reacts in the background (signed out,
  // a permission request) and can come over this app. Stop it first.
  const family = APP_ID.slice(0, APP_ID.lastIndexOf('.') + 1);
  for (const line of adb('shell', 'pm', 'list', 'packages', family).split('\n')) {
    const other = line.replace(/^package:/, '').trim();
    if (other && other !== APP_ID) adb('shell', 'am', 'force-stop', other);
  }

  fs.mkdirSync(RESULTS, { recursive: true });
  const targets = flows.length ? flows : [path.join(__dirname, 'flows')];
  const run = [
    'test', ...targets, '--format', 'junit', '--output', path.join(RESULTS, 'report.xml'),
    '--test-output-dir', RESULTS, '-e', `APP_ID=${APP_ID}`,
  ];
  const env = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
  try {
    if (process.platform === 'win32') {
      execFileSync('cmd.exe', ['/d', '/c', MAESTRO, ...run], { stdio: 'inherit', env });
    } else {
      execFileSync(MAESTRO, run, { stdio: 'inherit', env });
    }
  } catch {
    fail(`\nUI tests FAILED - screenshots and logs in ${RESULTS}`);
  }
  console.log('\nUI tests PASSED');
})();

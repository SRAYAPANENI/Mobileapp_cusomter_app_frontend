#!/usr/bin/env node
// Builds the UI test APK: the release app, pointed at the backend on this PC
// (skofy-backend/scripts/local_stack.py up) instead of the live server.
//
//   node ui-tests/build-apk.js            -> android/app/build/outputs/apk/uitest/app-uitest.apk
//
// The real APK (assembleRelease) is never touched: the uitest build type
// (plugins/with-ui-test-build.js) has its own output folder. Afterwards this
// checks that the test APK holds the test address, and clears Metro's cache,
// so a later real build can't reuse code compiled with the test address in it.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.resolve(__dirname, '..');
const ANDROID = path.join(APP, 'android');
const API = process.env.UI_TEST_API_URL || 'http://10.0.2.2:8200/v1';
const ABI = process.env.UI_TEST_ABI || 'x86_64';
const APK = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'uitest', 'app-uitest.apk');

if (!/^http:\/\/(10\.0\.2\.2|127\.0\.0\.1|localhost)(:\d+)?\/v1$/.test(API)) {
  console.error(`The UI test build only points at this PC, not ${API}.`);
  process.exit(1);
}
if (!fs.existsSync(path.join(ANDROID, 'app', 'src', 'uitest'))) {
  console.error('android/ has no uitest build type yet. Run: npx expo prebuild --platform android --no-install');
  process.exit(1);
}

function clearMetroCache() {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (name.startsWith('metro-') || name.startsWith('haste-map')) {
      fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
    }
  }
}

const gradlew = path.join(ANDROID, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const env = { ...process.env, EXPO_PUBLIC_UI_TEST_API_URL: API, NODE_ENV: 'production' };
// gradlew.bat runs through cmd on Windows; the arguments are fixed, never user input.
const run = (args) => (process.platform === 'win32'
  ? execFileSync('cmd.exe', ['/d', '/c', gradlew, ...args], { cwd: ANDROID, env, stdio: 'inherit' })
  : execFileSync(gradlew, args, { cwd: ANDROID, env, stdio: 'inherit' }));

clearMetroCache();
try {
  // A running Gradle daemon keeps the environment it started with.
  run(['--stop']);
  // The emulator's own processor (x86_64): the real builds are arm64 only
  // (plugins/with-real-device-architecture.js), and React Native's loader
  // won't use an x86_64 emulator's arm64 translation — the app dies on start.
  run([':app:assembleUitest', '--no-daemon', `-PreactNativeArchitectures=${ABI}`]);
} finally {
  clearMetroCache();
}

// The JS bundle inside the APK must carry the test address, and not the
// live server's: a test that signs in on the live server would make accounts there.
const bundle = readZipEntry(APK, 'assets/index.android.bundle');
if (!bundle || !bundle.includes(Buffer.from(API))) {
  console.error(`Built, but the bundle doesn't hold ${API}: don't use this APK.`);
  process.exit(1);
}
if (!readZipEntry(APK, `lib/${ABI}/libreactnative.so`)) {
  console.error(`Built, but the APK has no ${ABI} code: it would close on start on the emulator.`);
  process.exit(1);
}
console.log(`\nUI test APK: ${APK}\nAPI: ${API}  ABI: ${ABI}`);

/** One file out of a zip (an APK is one), by its central directory. */
function readZipEntry(file, name) {
  const zlib = require('zlib');
  const buf = fs.readFileSync(file);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) return null;
  let at = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const entry = buf.toString('utf8', at + 46, at + 46 + nameLen);
    if (entry === name) {
      const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(dataAt, dataAt + size);
      return method === 0 ? data : zlib.inflateRawSync(data);
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

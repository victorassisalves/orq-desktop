// Checks that the built app embeds the current front of src/: looks in the release binary for
// the hash build.rs wrote. On macOS it also checks the binary inside Shipmaster.app.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { frontHash } = require('./front-hash.cjs');

const root = path.join(__dirname, '..');
const hash = frontHash(path.join(root, 'src'));
const exe = process.platform === 'win32' ? 'orq-desktop.exe' : 'orq-desktop';
const release = path.join(root, 'src-tauri', 'target', 'release');
const bins = [path.join(release, exe)];
if (process.platform === 'darwin') bins.push(path.join(release, 'bundle', 'macos', 'Shipmaster.app', 'Contents', 'MacOS', exe));

let failed = false;
for (const bin of bins) {
  if (!fs.existsSync(bin)) {
    console.error('check-bundle: ' + bin + ' does not exist; run npm run build:app');
    failed = true;
  } else if (!fs.readFileSync(bin).includes(Buffer.from(hash))) {
    console.error('check-bundle: ' + bin + ' embeds another front (expected ' + hash + '); run npm run build:app again');
    failed = true;
  }
}
if (failed) process.exit(1);
console.log('check-bundle: the app embeds the current front (' + hash.slice(0, 7) + ')');

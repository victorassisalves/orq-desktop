// Builds the app with this system's bundles, then checks the front it embeds:
// macOS -> Shipmaster.app (productName in tauri.conf.json); Linux -> .deb and AppImage; Windows -> NSIS installer.
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const BUNDLES = { darwin: 'app', linux: 'deb,appimage', win32: 'nsis' };
const bundles = BUNDLES[process.platform];
if (!bundles) {
  console.error('build: no bundle for ' + process.platform + ' (macOS, Linux and Windows only)');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx', ['tauri', 'build', '--bundles', bundles]);
run(process.execPath, [path.join(__dirname, 'check-bundle.cjs')]);

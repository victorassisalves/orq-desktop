// Type-checks and lints (clippy) the Rust side for Windows (MSVC) from macOS or Linux, in Node
// so `npm run check` needs no POSIX shell. Needs the target
// (`rustup target add x86_64-pc-windows-msvc`). With --required (npm run check:windows) a
// missing target fails; without it (inside npm run check) it is skipped with a notice. On
// Windows itself the normal clippy already covers it, so it is skipped there.
// scripts/fake-rc.sh stands in for llvm-rc (cargo runs it; this check is skipped on Windows): the resource step is not what this check is for.
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const required = process.argv.includes('--required');
const TARGET = 'x86_64-pc-windows-msvc';

if (process.platform === 'win32') {
  console.error('check:windows skipped: this is Windows, where rust:clippy already lints the Windows code');
  process.exit(0);
}
const list = spawnSync('rustup', ['target', 'list', '--installed'], { encoding: 'utf8' });
if (list.status !== 0 || !list.stdout.split('\n').includes(TARGET)) {
  const msg = 'rustup target ' + TARGET + ' is not installed (rustup target add ' + TARGET + ')';
  if (required) {
    console.error('check:windows failed: ' + msg);
    process.exit(1);
  }
  console.error('check:windows skipped: ' + msg);
  process.exit(0);
}
const env = { ...process.env, RC_x86_64_pc_windows_msvc: path.join(root, 'scripts', 'fake-rc.sh') };
const r = spawnSync('cargo', ['clippy', '--manifest-path', 'src-tauri/Cargo.toml', '--target', TARGET, '--all-targets', '--locked', '--', '-D', 'warnings'], {
  cwd: root,
  env,
  stdio: 'inherit',
});
process.exit(r.status === null ? 1 : r.status);

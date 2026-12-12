#!/bin/sh
# Type-checks the Rust side for Windows (MSVC) from macOS or Linux. Needs the target
# (`rustup target add x86_64-pc-windows-msvc`); skips with a notice when it is missing.
# fake-rc.sh stands in for llvm-rc: the resource step is not what this check is for.
set -eu
cd "$(dirname "$0")/.."
if ! rustup target list --installed 2>/dev/null | grep -qx x86_64-pc-windows-msvc; then
  echo "check:windows skipped: rustup target x86_64-pc-windows-msvc is not installed" >&2
  exit 0
fi
RC_x86_64_pc_windows_msvc="$PWD/scripts/fake-rc.sh" \
  cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-msvc --all-targets --locked

#!/bin/sh
# Type-checks and lints (clippy) the Rust side for Windows (MSVC) from macOS or Linux. Needs the target
# (`rustup target add x86_64-pc-windows-msvc`). With --required (npm run check:windows) a
# missing target fails; without it (inside npm run check) it is skipped with a notice.
# fake-rc.sh stands in for llvm-rc: the resource step is not what this check is for.
set -eu
cd "$(dirname "$0")/.."
if ! rustup target list --installed 2>/dev/null | grep -qx x86_64-pc-windows-msvc; then
  if [ "${1:-}" = "--required" ]; then
    echo "check:windows failed: rustup target x86_64-pc-windows-msvc is not installed (rustup target add x86_64-pc-windows-msvc)" >&2
    exit 1
  fi
  echo "check:windows skipped: rustup target x86_64-pc-windows-msvc is not installed" >&2
  exit 0
fi
RC_x86_64_pc_windows_msvc="$PWD/scripts/fake-rc.sh" \
  cargo clippy --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-msvc --all-targets --locked -- -D warnings

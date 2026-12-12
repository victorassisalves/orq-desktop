#!/bin/sh
# A stand-in for llvm-rc, for `cargo check --target x86_64-pc-windows-msvc` on macOS and Linux
# only (npm run check:windows). cargo check never links, so the Windows resource file only has
# to exist. Never use this for a real Windows build.
for a in "$@"; do
  if [ "$a" = "/?" ]; then echo "OVERVIEW: Resource Converter (stand-in) /no-preprocess"; exit 0; fi
done
while [ $# -gt 0 ]; do
  if [ "$1" = "/fo" ]; then : > "$2"; exit 0; fi
  shift
done
exit 0

#!/bin/sh
# Copies orq's five v1 JSON examples (orq item 085, crates/orq-cli/tests/fixtures/json-v1/)
# into fixtures/orq-v1/, and records in fixtures/orq-v1/SOURCE the commit they came from.
# Reads with `git show`: the orq checkout is never changed.
#
#   scripts/sync-orq-fixtures.sh [orq checkout] [ref]
#
# Defaults: ../shipcraft-orchestrator next to this repo, and origin/main (fetch it first).
# orq's rule (ADR-012, json-snapshots amendment): these files change only by a new key or a
# text value; a key is never renamed, removed, or given another type. tests/orq-v1.test.js
# runs each through SHAPES and the eight screens.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
orq=${1:-"$here/../shipcraft-orchestrator"}
ref=${2:-origin/main}
src=crates/orq-cli/tests/fixtures/json-v1
out="$here/fixtures/orq-v1"
commit=$(git -C "$orq" rev-parse --verify "$ref^{commit}")
mkdir -p "$out"
for schema in orq-status orq-pending orq-report orq-error orq-answer; do
  git -C "$orq" show "$commit:$src/$schema.json" > "$out/$schema.json.tmp"
  mv "$out/$schema.json.tmp" "$out/$schema.json"
done
{
  echo "commit $commit"
  echo "subject $(git -C "$orq" log -1 --format=%s "$commit")"
  echo "path $src"
} > "$out/SOURCE"
echo "fixtures/orq-v1: the five v1 examples from orq $(git -C "$orq" rev-parse --short "$commit")"

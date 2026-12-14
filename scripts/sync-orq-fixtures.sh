#!/bin/sh
# Copies orq's five v1 JSON examples (orq item 085, crates/shipmaster-cli/tests/fixtures/json-v1/,
# crates/orq-cli/ before the crates were renamed at orq 3152a17)
# into fixtures/orq-v1/, and records in fixtures/orq-v1/SOURCE the commit they came from; and,
# once orq has them, item 117's five orq-watch golden files into fixtures/orq-watch/.
# Reads with `git show`: the orq checkout is never changed.
#
#   scripts/sync-orq-fixtures.sh [orq checkout] [ref] [out]
#
# Defaults: ../shipcraft-orchestrator next to this repo, origin/main (fetch it first), and
# fixtures/orq-v1. Another `out` (fixtures/shipmaster-v1: the examples once the binary is
# shipmaster, orq item 123) takes only the five v1 examples, never the orq-watch files.
# orq's rule (ADR-012, json-snapshots amendment): these files change only by a new key or a
# text value; a key is never renamed, removed, or given another type. tests/orq-v1.test.js
# runs each through SHAPES and the eight screens.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
orq=${1:-"$here/../shipcraft-orchestrator"}
ref=${2:-origin/main}
out="$here/${3:-fixtures/orq-v1}"
commit=$(git -C "$orq" rev-parse --verify "$ref^{commit}")
# The crates are named shipmaster-* since orq 3152a17 (ADR-016, step R3); an older ref has orq-cli.
src=crates/shipmaster-cli/tests/fixtures/json-v1
git -C "$orq" cat-file -e "$commit:$src" 2>/dev/null || src=crates/orq-cli/tests/fixtures/json-v1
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
echo "${3:-fixtures/orq-v1}: the five v1 examples from orq $(git -C "$orq" rev-parse --short "$commit")"
[ "${3:-fixtures/orq-v1}" = fixtures/orq-v1 ] || exit 0
# orq item 117's five orq-watch golden files, once orq has them. Until then fixtures/orq-watch/
# holds copies hand-written from the item's doc, and stays as it is.
watch="$here/fixtures/orq-watch"
if git -C "$orq" cat-file -e "$commit:$src/orq-watch-live.json" 2>/dev/null; then
  for state in live finished dead no-run paged; do
    git -C "$orq" show "$commit:$src/orq-watch-$state.json" > "$watch/orq-watch-$state.json.tmp"
    mv "$watch/orq-watch-$state.json.tmp" "$watch/orq-watch-$state.json"
  done
  {
    echo "commit $commit"
    echo "subject $(git -C "$orq" log -1 --format=%s "$commit")"
    echo "path $src"
  } > "$watch/SOURCE"
  echo "fixtures/orq-watch: the five orq-watch golden files from orq $(git -C "$orq" rev-parse --short "$commit")"
else
  echo "fixtures/orq-watch: orq $(git -C "$orq" rev-parse --short "$commit") has no orq-watch golden files yet; kept as they are"
fi

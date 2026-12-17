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
# fixtures/orq-v1. Another `out` takes only what that commit has in json-v1, never the files of
# fixtures/orq-watch: fixtures/shipmaster-v1 holds orq item 123's five orq-* examples (the
# binary is shipmaster, the schemas still orq-*), and fixtures/shipmaster-124 holds item 124's
# ten shipmaster-* examples (the schemas and the program's own `by` are shipmaster);
# fixtures/shipmaster-133 holds item 133's (the status entries gain `closure`),
# fixtures/shipmaster-135 item 135's (they gain `listed`, the report's items `delivered`), and
# fixtures/shipmaster-138 item 138's (the pending entries gain `merged`; 0.49.0's are the same
# files). fixtures/shipmaster-141 is not from here: its SOURCE says how it was made.
# fixtures/shipmaster-145 item 145's (they gain `accepts`; main has the same files), and
# fixtures/shipmaster-149 item 149's (the status entries gain `message`), from main at 21a3e16,
# where items 146, 147 and 150 changed none. fixtures/shipmaster-146-147 is not from here: its
# SOURCE says how it was made. The orq-*
# folders stay as the compatibility case while the app takes both prefixes.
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
# Since orq item 124 (b7326b5) the files and their schemas are named shipmaster-*, and the five
# watch files sit beside them; before, orq-*.
prefix=orq
git -C "$orq" cat-file -e "$commit:$src/shipmaster-status.json" 2>/dev/null && prefix=shipmaster
names="status pending report error answer"
[ "$prefix" = shipmaster ] && names="$names watch-live watch-finished watch-dead watch-no-run watch-paged"
mkdir -p "$out"
for name in $names; do
  git -C "$orq" show "$commit:$src/$prefix-$name.json" > "$out/$prefix-$name.json.tmp"
  mv "$out/$prefix-$name.json.tmp" "$out/$prefix-$name.json"
done
{
  echo "commit $commit"
  echo "subject $(git -C "$orq" log -1 --format=%s "$commit")"
  echo "path $src"
} > "$out/SOURCE"
echo "${3:-fixtures/orq-v1}: the $prefix-* v1 examples from orq $(git -C "$orq" rev-parse --short "$commit")"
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

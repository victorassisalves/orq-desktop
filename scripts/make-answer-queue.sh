#!/bin/sh
# Builds a throwaway queue whose one item (p1 901) waits for a person: a refused red attempt.
# Usage: make-answer-queue.sh <new dir>; prints the queue file. For the end-to-end answer test
# (src-tauri/src/commands.rs, ORQ_DESKTOP_E2E_ORQ) and fixtures/answer/. Mirrors orq's crates/shipmaster-cli/tests/answer.rs fixture.
set -eu
R=$1
mkdir -p "$R/queues"
P="$R/p1"
git init -q "$P"
git -C "$P" config user.email t@example.invalid
git -C "$P" config user.name t
printf 'baseline\n' > "$P/README.md"
git -C "$P" add --all && git -C "$P" commit -qm baseline
mkdir -p "$P/docs/items"
printf '# Item 901: w\n\nLane: mechanical\n' > "$P/docs/items/item-901-w.md"
git -C "$P" add --all && git -C "$P" commit -qm item
git -C "$P" worktree add -q "$P.orq/item-901" -b item/901-w
mkdir -p "$P/.git/orq"
cat > "$P/.git/orq/journal.jsonl" <<J
{"v":1,"kind":"start","item":"901","phase":"red","attempt":1,"agent":"codex","model":null,"effort":null,"at":"2026-01-05T10:00:00.000Z","pack":"none","red_commit":null,"lock":null}
{"v":1,"kind":"end","item":"901","phase":"red","attempt":1,"at":"2026-01-05T10:05:00.000Z","result":"refused","exit":null,"timed_out":false,"session":null,"tokens":{"input":0,"cache_read":0,"cache_write":0,"output":0,"reasoning":0},"cost_usd":null,"red_commit":null,"lock":null}
J
cat > "$R/queues/q.toml" <<Q
[projects.p1]
path = "$P"
[queue]
now = ["p1 901"]
next = []
later = []
Q
echo "$R/queues/q.toml"

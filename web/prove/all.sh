#!/usr/bin/env bash
# all.sh DIR OUT: builds both cores, makes the footage in DIR, and runs every proof. Pictures go to OUT. Needs `scar` in the PATH, python3 with
# numpy, bun and Chromium.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); d=$1; o=$2
"$here/../core/build.sh"; "$here/../core/build.sh" --no-html
[ -s "$d/joins.json" ] || bash "$here/footage.sh" "$d"
cp "$here"/../../edit/prove/*.json "$d/"; cp "$here/mixed.json" "$d/"; bash "$here/wrong.sh" "$d"
python3 "$here/../../edit/prove/words.py" "$(command -v scar)" "$d" | tail -1
cd "$here"; bun install --frozen-lockfile >/dev/null; bunx tsc -p .
bun words.ts "$d"/{broken,duck,hard,minute,mix,tel,ten,mixed,type,joins,looks,colours}.json "$d"/wrong-*.json
bun compare.ts "$o" "$d"/{mixed,colours,looks,type,joins}.json
CORE=$here/../build/core-small.wasm bun compare.ts "$o/small" "$d"/{mixed,looks}.json
bun edits.ts "$d" "$o/words"
bun pc.ts "$d" "$o"
bun long.ts
bun hour.ts

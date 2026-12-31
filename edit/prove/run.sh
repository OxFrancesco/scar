#!/usr/bin/env bash
# run.sh [DIR]: proves the edit command on made footage: cuts and sync measured from the finished videos, ducking, and a timeline with mistakes.
# Needs python3 with numpy. Leaves videos and sheets in DIR to look at.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); d=${1:-$here/../../out/prove}; b=$here/../scar
mkdir -p "$d"; [ -f "$d/long.json" ] || bash "$here/footage.sh" "$d"; cp "$here"/*.json "$d/"; cd "$d"
for t in ten hard tel; do echo "== $t"; "$b" render $t.json $t.mp4; python3 "$here/measure.py" $t.json $t.mp4; done
echo "== mix"; "$b" sheet mix.json mix.png >/dev/null; "$b" render mix.json mix.mp4
echo "== duck: the music has to be 20 dB lower while the voice is on, at 1 to 3 and 7 to 9 s"; "$b" render duck.json duck.mp4
for t in 5 2 8; do ffmpeg -nostdin -v info -ss $t -t 0.5 -i duck.mp4 -af "bandpass=f=1500:width_type=h:w=100,bandpass=f=1500:width_type=h:w=100,volumedetect" -f null - 2>&1 | sed -n "s/.*mean_volume/  music at $t s/p"; done
echo "== keep: nothing may be lost"; bash "$here/keep.sh" "$d"
echo "== reuse: what an edit in one place draws again"; python3 "$here/reuse.py" "$b" "$d"
echo "== heard: loudness that's kept has to be the right one"; python3 "$here/heard.py" "$b" "$d"
echo "== words: struck, brought back and moved"; python3 "$here/words.py" "$b" "$d"
echo "== odd: what's allowed but unusual"; python3 "$here/odd.py" "$b" "$d"
echo "== broken"; if "$b" check broken.json; then echo "that should have failed"; exit 1; fi

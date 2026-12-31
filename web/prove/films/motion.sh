#!/usr/bin/env bash
# motion.sh FILM: proves that films without `move`, `flip`, `mask` and `blend` are what they were, and that a kept render notices each of these settings. FILM is the folder that studio.sh made. BASE names a build
# (The number of workers is fixed, because where they share out the frames shows in the bytes.)
# of the edit program from before them, for the first part, and OLD more films to compare. PART=old or PART=noticed runs one of the two.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$here/../../..; d=$(realpath "$1"); s=$root/edit/scar; cd "$d"; cp "$here/motion.json" .
sum() { ffmpeg -nostdin -v error -i "$1" -map 0 -f md5 -; }
if [ -n "${BASE:-}" ] && [ "${PART:-old}" = old ]; then
  old() { local f; for f in "$@"; do while [ "$(jobs -rp | wc -l)" -ge 4 ]; do wait -n; done; ( cd "$(dirname "$f")"; b=$(basename "$f" .json); "$BASE" render "$b.json" "$b.was.mp4" --draft --no-cache --jobs 3 --load full > /dev/null; "$s" render "$b.json" "$b.now.mp4" --draft --no-cache --jobs 3 --load full > /dev/null; [ "$(sum "$b.was.mp4")" = "$(sum "$b.now.mp4")" ] && echo "ok  $b is the same as before" || echo "BAD $b changed" ) & done; wait; }
  old film.json $OLD
fi
[ "${PART:-noticed}" = noticed ] || exit 0
python3 - "$s" <<'P'
import json, os, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
s, bad = sys.argv[1], 0
base = {"size": [640, 360], "fps": 15, "clips": [{"id": "c", "src": "a.mp4", "in": 0, "out": 2}], "layers": [{"id": "l", "type": "image", "src": "photo.png", "box": [100, 60, 300, 200]}]}
env = {**os.environ, "SCAR_CACHE": os.path.abspath("kept")}; shutil.rmtree("kept", ignore_errors=True)
def render(t, name="one"):
    json.dump(t, open(name + ".json", "w")); r = subprocess.run([s, "render", name + ".json", name + ".mp4", "--json"], capture_output=True, text=True, env=env); a = json.loads(r.stdout)
    if not a["ok"]: raise SystemExit(a)
    return a["reused"], subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", name + ".mp4", "-map", "0:v", "-f", "md5", "-"], capture_output=True, text=True).stdout
render(base)
again = render(base); print("ok " if again[0] == 30 else "BAD", "the same film again:", again[0], "of 30 reused"); bad += again[0] != 30; seen = {again[1]}
key = [{"t": 0, "v": 0}, {"t": 1, "v": 40}]; soft = {"shape": "ellipse", "soft": 20}; many = {"shape": "polygon", "points": [[0, 0], [1, 0], [0.5, 1]]}
steps = [("move", {"x": 30}), ("move", {"x": 31}), ("move", {"y": 30}), ("move", {"scale": 0.7}), ("move", {"scaleX": 0.7}), ("move", {"scaleY": 0.7}), ("move", {"rotation": 9}), ("move", {"rotation": 9, "anchorX": 0}), ("move", {"rotation": 9, "anchorY": 0}), ("move", {"opacity": 0.5}), ("move", {"cropLeft": 40}), ("move", {"cropRight": 40}), ("move", {"cropTop": 40}), ("move", {"cropBottom": 40}), ("move", {"cropLeft": 40, "cropSoft": 20}), ("move", {"cropLeft": 40, "cropSoft": -20}), ("move", {"x": key}), ("move", {"x": [key[0], {**key[1], "ease": "linear"}]}), ("move", {"x": key, "blur": 0.5}), ("move", {"x": key, "blur": 0.9}), ("flip", "across"), ("flip", "down"), ("flip", "both"), ("mask", {"shape": "rectangle"}), ("mask", {"shape": "rectangle", "radius": 20}), ("mask", {"shape": "rectangle", "rotation": 20}), ("mask", {"shape": "ellipse"}), ("mask", soft), ("mask", {**soft, "invert": True}), ("mask", {**soft, "x": 0.4}), ("mask", many), ("mask", {**many, "points": [[0, 0], [1, 0], [0.4, 1]]})] + [("blend", b) for b in "multiply screen overlay soft-light hard-light add darken lighten difference color-dodge color-burn".split()]
all_ = [(on, k, v) for on in ["clips", "layers"] for k, v in steps if on == "layers" or k != "blend"]
def one(i):
    on, k, v = all_[i]; t = json.loads(json.dumps(base)); t[on][0][k] = v; return render(t, f"one-{i}")
with ThreadPoolExecutor(4) as pool: results = list(pool.map(one, range(len(all_))))
for (on, k, v), (reused, sum_) in zip(all_, results):
    # A key holds its first value on frame 0 alone, which may look like the film without it.
    ok = reused <= 1 and sum_ not in seen; seen.add(sum_); bad += not ok
    if not ok: print("BAD", on, k, json.dumps(v), "reused", reused)
print(f"ok  every setting is noticed ({len(all_)})" if not bad else f"{bad} went wrong"); sys.exit(bad > 0)
P

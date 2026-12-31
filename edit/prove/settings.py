#!/usr/bin/env python3
"""settings.py SCAR DIR: turns each setting that the timeline's editor writes on, one after the other, and renders with a cache that's kept and with none.
Both have to be the same to the last bit, and different from the film without the setting. DIR has the footage of footage.sh."""
import copy, json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
scar, d = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); t = tempfile.mkdtemp(prefix="scar-settings-"); env = {**os.environ, "SCAR_CACHE": t + "/cache"}; bad = 0
base = {"size": [640, 360], "fps": 30, "clips": [{"id": "a", "src": "a.mp4", "in": 1, "out": 3}, {"id": "b", "src": "b.mp4", "in": 2, "out": 4}, {"id": "s", "src": "said.mp4", "in": 3, "out": 5}],
        "layers": [{"id": "v", "type": "video", "src": "c.mp4", "start": 0.5, "end": 3, "box": [400, 20, 200, 112], "track": "V2"}, {"id": "w", "type": "text", "text": "Words", "start": 1, "end": 4, "track": "V3"}], "audio": [{"id": "m", "src": "music.mp3", "volume": 0.4, "end": 5}]}
def film(change):
    f = copy.deepcopy(base); change(f)
    for x in f["clips"] + f["layers"] + f["audio"]:
        if "src" in x: x["src"] = f"{d}/{x['src']}"
    return f
def sums(name, f, *more):
    j, o = f"{t}/{name}.json", f"{t}/{name}{len(more)}.mp4"; json.dump(f, open(j, "w")); r = subprocess.run([scar, "render", j, o, "--crf", "0", *more], capture_output=True, text=True, env=env)
    if r.returncode: raise SystemExit(f"{name}: {r.stderr}")
    of = lambda s: subprocess.run(["ffmpeg", "-v", "error", "-i", o, "-map", f"0:{s}", "-f", "md5", "-"], capture_output=True, text=True).stdout.strip(); a = of("v"), of("a"); os.remove(o); return a
def put(which, i, **k): return lambda f: f[which][i].update(k)
def freeze(f): c = f["clips"][1]; del c["out"]; c.update(freeze=True, duration=2)
WHAT = [("a clip off", put("clips", 1, off=True), "va"), ("a clip off that moves", put("clips", 1, off=True, move={"x": [{"t": 0, "v": 0}, {"t": 1, "v": 90}]}), "va"), ("a layer off", put("layers", 0, off=True), "v"), ("a title off", put("layers", 1, off=True), "v"), ("a sound off", put("audio", 0, off=True), "a"), ("a frozen clip", freeze, "va"), ("a frozen layer", put("layers", 0, freeze=True), "v"),
        ("a sound at another speed", put("audio", 0, speed=1.5), "a"), ("V2 hidden", lambda f: f.update(tracks=[{"id": "V2", "hide": True}]), "v"), ("V2 hidden, with a layer that only finds itself there", lambda f: ([l.pop("track") for l in f["layers"]], f.update(tracks=[{"id": "V2", "hide": True}])), "v"), ("a sound off that's alone on its track, with a fader", lambda f: (f["audio"][0].update(off=True), f.update(tracks=[{"id": "A1", "volume": "3dB"}])), "a"), ("V1 hidden", lambda f: f.update(tracks=[{"id": "V1", "hide": True}]), "v"), ("a gap", lambda f: f["clips"].__setitem__(1, {"duration": 2}), "va"),
        ("a link, a lock and markers", lambda f: (f["clips"][0].update(link="x"), f["audio"][0].update(link="x"), f.update(tracks=[{"id": "V2", "lock": True, "name": "B"}], markers=[{"t": 1, "color": "red", "note": "n"}])), "")]
first = sums("base", film(lambda f: None))
def one(q):
    name, change, differs = q; f = film(change); k = name.replace(" ", "-").replace(",", ""); a, b = sums(k, f), sums(k, f, "--no-cache"); same = a == b; moved = "".join(c for c, x, y in zip("va", a, first) if x != y); return name, same, moved == differs, moved
with ThreadPoolExecutor(3) as pool:
    for name, same, right, moved in pool.map(one, WHAT):
        good = same and right; bad += not good; print(f"{'ok  ' if good else 'BAD '} {name}{'' if same else ': the cache gives something else'}{'' if right else ': it changes ' + (moved or 'nothing')}")
print(f"{len(WHAT)} settings, {bad} wrong"); sys.exit(bad > 0)

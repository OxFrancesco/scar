#!/usr/bin/env python3
"""desk_cache.py SCAR DIR: changes every setting for sound, one after another, in a film that a cache already has. Each time the sound has to be another one than
before, and the one that a render without a cache makes. Rendering the same again has to take it from the cache and give the same."""
import copy, json, os, shutil, subprocess, sys, tempfile, threading
from concurrent.futures import ThreadPoolExecutor
scar, src = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); d = tempfile.mkdtemp(prefix="scar-desk-"); os.chdir(d); bad = 0
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=a=0.2:c=pink:r=48000:d=4:s=5", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*400*t)*lt(mod(t,1),0.5)':s=48000:d=4", "-filter_complex", "[0][1]amix=2:normalize=0,aformat=channel_layouts=stereo", "a.wav"], check=True)
shutil.copy(f"{src}/speech.mp4", "talk.mp4")
base = {"size": [64, 64], "fps": 30, "clips": [{"id": "c", "src": "talk.mp4", "in": 0.5, "out": 3.5, "volume": 0.5}], "layers": [{"id": "l", "type": "video", "src": "talk.mp4", "in": 1, "start": 0, "end": 2, "track": "V2", "volume": 0.3}],
  "audio": [{"id": "a", "src": "a.wav", "track": "A1", "end": 3, "volume": 0.5, "fadeIn": 1, "fadeOut": 1}], "tracks": [{"id": "clips"}, {"id": "V2"}, {"id": "A1"}, {"id": "main"}]}
band = lambda **k: {"bands": [{"type": "bell", "freq": 900, "gain": 6, "q": 1, **k}]}
# Each worker has a folder and a cache of its own.
mine = threading.local(); made = iter(range(99))
def here():
    if not hasattr(mine, "at"): mine.at = f"{d}/w{next(made)}"; os.mkdir(mine.at); [os.symlink(f"{d}/{f}", f"{mine.at}/{f}") for f in ("a.wav", "talk.mp4")]
    return mine.at
def sound(doc, out, *more):
    w = here(); out = f"{w}/{out}"; env = {**os.environ, "SCAR_CACHE": f"{w}/kept"}
    json.dump(doc, open(f"{w}/f.json", "w")); r = subprocess.run([scar, "render", f"{w}/f.json", out, "--load", "full", *more], capture_output=True, text=True, env=env)
    if r.returncode: sys.exit(f"{r.stdout}{r.stderr}")
    return subprocess.run(["ffmpeg", "-v", "error", "-i", out, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
def kept(): return {f for _, _, fs in os.walk(f"{here()}/kept") for f in fs if f.endswith(".part")}
def put(doc, path, v):
    o = copy.deepcopy(doc); at = o
    for k in path[:-1]: at = at[k]
    at[path[-1]] = v; return o
T = lambda i, k: ("tracks", i, k); L = lambda l, k: (l, 0, k); steps = [(l, L(l, k), v) for l in ("clips", "layers", "audio") for k, v in (("pan", .5), ("pitch", 3), ("denoise", .7), ("levels", [{"t": 1, "volume": .2}]))] + [("audio", L("audio", "fadeInCurve"), .5), ("audio", L("audio", "fadeOutCurve"), -.5), ("layers", L("layers", "fadeIn"), 1), ("layers", L("layers", "fadeOut"), 1), ("audio", L("audio", "track"), "A2")]
for i, n in enumerate(("clips", "V2", "A1", "main")): steps += [(n, T(i, k), v) for k, v in (("volume", "-3dB"), ("pan", -.4), ("mute", True), ("eq", band()), ("compressor", {"threshold": -40}), ("gate", {"threshold": -10}), ("deesser", {"freq": 1000, "threshold": -60}))]
steps += [("A1", T(2, "solo"), True), ("main", T(3, "limiter"), {"ceiling": -20})]
# Every number inside a part of the strip counts as well.
parts = {"eq": [band(freq=901), band(gain=6.1), band(q=1.1), band(type="notch"), {**band(), "on": False}, {"bands": [{"type": "low-pass", "freq": 900, "slope": 24}]}], "compressor": [{"threshold": -40, k: v} for k, v in (("ratio", 3), ("knee", 10), ("attack", 20), ("release", 400), ("gain", 2), ("threshold", -39))], "gate": [{"threshold": -24, k: v} for k, v in (("range", 10), ("attack", 20), ("hold", 100), ("release", 400), ("threshold", -20))], "deesser": [{"freq": 1000, "threshold": -60, k: v} for k, v in (("range", 4), ("freq", 1100), ("threshold", -45))]}
first = {"eq": band(), "compressor": {"threshold": -40}, "gate": {"threshold": -24}, "deesser": {"freq": 1000, "threshold": -60}}
work = [(f"{who} {'.'.join(map(str, p[2:]))}", base, put(base, p, v)) for who, p, v in steps] + [(f"A1 {k} {json.dumps(v)}", put(base, T(2, k), first[k]), put(base, T(2, k), v)) for k, all in parts.items() for v in all] + [(f"limiter {json.dumps(v)}", put(base, T(3, "limiter"), {"ceiling": -20}), put(base, T(3, "limiter"), v)) for v in ({"ceiling": -19}, {"ceiling": -20, "release": 900})]
def check(job):
    name, before, after = job; was = sound(before, "b.mp4"); a = sound(after, "o.mp4"); n = kept(); again = sound(after, "o.mp4"); moved = kept() - n; plain = sound(after, "p.mp4", "--no-cache")
    # Moving a sound to a track that's set the same is heard the same.
    good = a == again == plain and not moved and (a != was or name.endswith("track"))
    if not good: print(f"BAD  {name}: {'heard' if a != was else 'NOT NOTICED'}, {'as without a cache' if a == plain else 'ANOTHER SOUND than without a cache'}, {'kept' if not moved else 'made twice'}", flush=True)
    return not good
with ThreadPoolExecutor(6) as p: bad = sum(p.map(check, work))
print(f"{len(work)} settings, {bad} wrong"); os.chdir("/"); shutil.rmtree(d); sys.exit(bool(bad))

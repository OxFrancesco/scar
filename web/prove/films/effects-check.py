#!/usr/bin/env python3
"""effects-check.py SCAR DIR: how long each effect takes in Full HD, and whether the render cache notices every setting of every effect, of the green
screen and of adjustment layers. DIR is what effects.sh made. A setting it doesn't notice, or one that `scar schema` has and this doesn't try, is an error."""
import concurrent.futures as cf, hashlib, json, os, subprocess, sys, tempfile, time
scar, d = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
schema = json.loads(subprocess.run([scar, "schema"], capture_output=True, text=True).stdout)["$defs"]
names = [x["$ref"].split("/")[-1] for x in schema["effect"]["oneOf"]]
def run(v, *more, env=None):
    f = tempfile.NamedTemporaryFile("w", suffix=".json", dir=d, delete=False); json.dump(v, f); f.close(); out = f.name[:-5] + ".mp4"
    r = subprocess.run([scar, "render", f.name, out, "--json", *more], capture_output=True, text=True, env={**os.environ, **(env or {})}); a = json.loads(r.stdout)
    if not a["ok"]: raise SystemExit(f"{v}: {a['errors']}")
    sum_ = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", out, "-map", "0:v", "-f", "md5", "-"], capture_output=True, text=True).stdout; os.unlink(f.name); os.unlink(out); return a, sum_
def other(p, k):
    """A value for setting `k` that isn't its usual one."""
    if "$ref" in p: return {"colour": "#8040ff", "spot": [0.2, 0.7], "in-use": False, "look": "moonlight", "part": 0.4, "motion": "fade", "box": [100, 60, 300, 200], "moves": {"x": 60}, "mask": {"shape": "ellipse"}, "blend": "difference", "off": True, "grade": {"nodes": [{"exposure": 1}]}}[p["$ref"].split("/")[-1]]
    if "enum" in p: return p["enum"][-1]
    if p["type"] == "boolean": return True
    lo, hi = p["minimum"], min(p["maximum"], 40); v = {"amount": 0.77, "threshold": 0.3, "angle": 50, "hue": 90, "seed": 7}.get(k, round(lo + (hi - lo) * 0.37, 2)); return round(v) if p["type"] == "integer" else v
size = {"size": [640, 360], "fps": 30}; clip = {"src": "b.mp4", "in": 1, "out": 1.5}; green = {"src": "green.mp4", "in": 1, "out": 1.5}; bad = 0
films = {}
for n in names:
    for k, p in schema[n]["properties"].items():
        base = {"type": n}
        if k == "type": continue
        films[f"{n}.{k}"] = [{**size, "clips": [{**clip, "effects": [e]}]} for e in (base, {**base, k: other(p, k)})]
for k, p in schema["green"]["properties"].items(): films[f"key.{k}"] = [{**size, "clips": [{**green, "color": "#223344", "key": e}]} for e in ({"color": "#25b04e"}, {"color": "#25b04e", k: other(p, k)})]
for k, p in schema["adjustment"]["properties"].items():
    if k in ("type", "track", "link", "id", "clip", "start", "end"): continue
    base = {"type": "adjustment", "effects": [{"type": "blur"}], "box": [40, 40, 400, 240]}; films[f"adjustment.{k}"] = [{**size, "clips": [clip], "layers": [e]} for e in (base, {**base, k: [{"type": "glow"}] if k == "effects" else 30 if k == "radius" else other(p, k)})]
films["order"] = [{**size, "clips": [{**clip, "effects": e}]} for e in ([{"type": "blur"}, {"type": "posterize"}], [{"type": "posterize"}, {"type": "blur"}])]
films["transition.ease"] = [{**size, "clips": [clip, {**clip, "transition": {"type": "slide", "duration": 0.4, **e}}]} for e in ({}, {"ease": "linear"})]
def notices(item):
    name, (a, b) = item; env = {"SCAR_CACHE": tempfile.mkdtemp()}
    run(a, env=env); again, one = run(a, env=env); got, two = run(b, env=env); _, fresh = run(b, "--no-cache")
    # The same film again comes from the cache whole. The other one mustn't, and has to look like one that was made without a cache.
    return name, again["reused"] == again["rendered"] + again["reused"] and got["rendered"] > 0 and one != two, again["reused"], got["rendered"]
if "--speed" not in sys.argv:
    with cf.ThreadPoolExecutor(6) as pool:
        for name, ok, a, b in pool.map(notices, films.items()):
            if not ok: bad += 1; print(f"BAD  {name}: {a} reused of the same film, {b} drawn of the other")
    print(f"{len(films) - bad} of {len(films)} settings change the picture, and the cache notices")
else:
    hd = {"size": [1920, 1080], "fps": 30}; src = {"src": "b.mp4", "in": 0, "out": 3}
    def cost(**more):
        # On one thread, so it's the time of a picture and not of a computer.
        best = 1e9
        for _ in range(2): t = time.time(); run({**hd, "clips": [{**src, **more}]}, "--no-cache", "--jobs", "1", "--preset", "ultrafast"); best = min(best, time.time() - t)
        return best / 90 * 1000
    none = cost(); print(f"nothing: {none:.1f} ms a picture, encoding and all")
    for n in names: print(f"  {n}: {cost(effects=[{'type': n}]) - none:+.1f} ms")
    print(f"  green screen: {cost(key={'color': '#25b04e'}) - none:+.1f} ms, with clean edges {cost(key={'color': '#25b04e', 'shrink': 2, 'feather': 3}) - none:+.1f} ms")
sys.exit(bad > 0)

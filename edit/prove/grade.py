#!/usr/bin/env python3
"""grade.py DIR: draws graded frames with `scar still` and compares every pixel with the same sums written out in numpy, without tables. DIR has what
web/prove/films/scene.py made. With --films it only writes three timelines there with all of
these grades, for web/prove/compare.ts, which looks whether the page draws the same. It also looks whether films without a grade stay as they are and whether the render cache notices every setting."""
import concurrent.futures as cf, json, os, subprocess, sys, tempfile, numpy as np
d = os.path.abspath(sys.argv[1]); scar = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scar"); W, H = 960, 540; t = tempfile.mkdtemp(prefix="scar-grade-"); bad = []
def run(*a): return subprocess.run([scar, *a], capture_output=True, text=True)
def film(name, **clip):
    p = f"{d}/_{name}.json"; json.dump({"size": [W, H], "fps": 30, "clips": [{"id": "s", "src": "scene.mp4", "in": 0, "out": 1, **clip}]}, open(p, "w")); return p
def still(name, **clip):
    p = film(name, **clip); r = run("still", p, "0", f"{t}/{name}.png"); os.remove(p)
    if r.returncode: raise SystemExit(f"{name}: {r.stderr}")
    return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", f"{t}/{name}.png", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout, np.uint8).reshape(H, W, 3).astype(float) / 255
luma = lambda c: c @ np.array([.2126, .7152, .0722])
light = lambda x: np.where(abs(x) <= .04045, x / 12.92, np.sign(x) * ((abs(x) + .055) / 1.055) ** 2.4)
video = lambda x: np.where(abs(x) <= .0031308, x * 12.92, np.sign(x) * (1.055 * np.maximum(abs(x), 1e-9) ** (1 / 2.4) - .055))
def through(points, x):
    p = np.array(points, float); X, Y = p[:, 0], p[:, 1]; h, s = np.diff(X), np.diff(Y) / np.diff(X); m = np.r_[s[0], np.zeros(len(X) - 2), s[-1]]
    for i in range(1, len(X) - 1):
        if s[i - 1] * s[i] > 0: m[i] = 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / s[i - 1] + (h[i] + 2 * h[i - 1]) / s[i])
    i = np.clip(np.searchsorted(X, x) - 1, 0, len(h) - 1); k = np.clip((x - X[i]) / h[i], 0, 1)
    return (2 * k**3 - 3 * k**2 + 1) * Y[i] + (k**3 - 2 * k**2 + k) * h[i] * m[i] + (3 * k**2 - 2 * k**3) * Y[i + 1] + (k**3 - k**2) * h[i] * m[i + 1]
around = lambda pts, x: through([[a - 360, b] for a, b in pts] + pts + [[a + 360, b] for a, b in pts], x)
def hue(c):
    hi, lo = c.max(-1), c.min(-1); k = np.maximum(hi - lo, 1e-9); r, g, b = c[..., 0], c[..., 1], c[..., 2]
    return np.where(hi == r, (g - b) / k, np.where(hi == g, (b - r) / k + 2, (r - g) / k + 4)) * 60 % 360, hi - lo
def node(c, n):
    four = lambda k, z: np.array(n.get(k, [z] * 4), float); T, M = n.get("temperature", 0) / 100, n.get("tint", 0) / 100
    k = np.exp2([T * .7 + M * .25, -M * .5, M * .25 - T * .9]); k = k / luma(k) * 2.0 ** n.get("exposure", 0); c = video(light(c) * k)
    o, l, g, m = four("offset", 0), four("lift", 0), four("gain", 1), four("gamma", 0); c = c + o[:3] + o[3]; c = c * g[:3] * g[3] + (l[:3] + l[3]) * (1 - c)
    c = np.where(c > 0, np.maximum(c, 1e-9) ** np.exp2(-2 * (m[:3] + m[3])), c); k, p = n.get("contrast", 1), n.get("pivot", .435)
    if k > 1: c = np.where((c <= 0) | (c >= 1), c, np.where(c < p, p * (np.clip(c, 0, 1) / p) ** k, 1 - (1 - p) * ((1 - np.clip(c, 0, 1)) / (1 - p)) ** k))
    else: c = p + (c - p) * k
    q = n.get("curves", {})
    if "master" in q: c = through(q["master"], np.clip(c, 0, 1))
    c = np.stack([through(q[w], np.clip(c[..., i], 0, 1)) if w in q else c[..., i] for i, w in enumerate(("red", "green", "blue"))], -1)
    y = luma(c); x = np.clip(y, 0, 1); a = np.clip((x - .35) / .65, 0, 1); s, h = n.get("shadows", 0) / 100, n.get("highlights", 0) / 100
    e = h * .28 * a * a * (3 - 2 * a) + s * (2 if s > 0 else .95) * x * (1 - x) ** 3; c = c * np.where(y > .001, (y + e) / np.maximum(y, .001), 1)[..., None]; y = luma(c)
    sat = np.full_like(y, n.get("saturation", 1)); turn = np.full_like(y, n.get("hue", 0)); up = np.zeros_like(y); a, much = hue(c); w = np.clip(much * 12, 0, 1)
    if "luminanceSaturation" in q: sat = sat * through(q["luminanceSaturation"], np.clip(y, 0, 1))
    if "hueHue" in q: turn = turn + around(q["hueHue"], a)
    if "hueSaturation" in q: sat = sat * (1 + (around(q["hueSaturation"], a) - 1) * w)
    if "hueLuminance" in q: up = around(q["hueLuminance"], a) * w
    u, v, r = (c[..., 2] - y) / 1.8556 * sat, (c[..., 0] - y) / 1.5748 * sat, np.radians(turn); u, v = u * np.cos(r) - v * np.sin(r), u * np.sin(r) + v * np.cos(r); y = y * (1 + up)
    return np.stack([y + 1.5748 * v, y - .187324 * u - .468124 * v, y + 1.8556 * u], -1)
fade = lambda out, soft: np.where(out <= 0, 1, np.where(out >= soft, 0, (lambda k: k * k * (3 - 2 * k))(1 - out / max(soft, 1e-9))))
def mask(c, n):
    m = np.ones((H, W))
    if "pick" in n:
        p = n["pick"]; a, much = hue(c); y = luma(c); h = p.get("hue", [0, 360, 0])
        if h[1] < 360: far = abs(a - h[0]) % 360; m = m * fade(np.minimum(far, 360 - far) - h[1] / 2, h[2]) * np.clip(much * 25, 0, 1)
        for k, x in (("saturation", much), ("luminance", y)): r = p.get(k, [0, 1, 0]); m = m * fade(np.maximum(r[0] - x, x - r[1]), r[2])
        if p.get("invert"): m = 1 - m
    if "window" in n:
        w = n["window"]; Y, X = np.mgrid[0:H, 0:W] + .5; r = np.radians(w.get("turn", 0)); X, Y = X - w["x"] * W, Y - w["y"] * H; u, v = X * np.cos(r) + Y * np.sin(r), Y * np.cos(r) - X * np.sin(r); a, b = w.get("width", .25) * W, w.get("height", .25) * H
        e = v if w["shape"] == "gradient" else (lambda p, q: np.hypot(np.maximum(p, 0), np.maximum(q, 0)) + np.minimum(np.maximum(p, q), 0))(abs(u) - a, abs(v) - b) if w["shape"] == "box" else (lambda k: k * (k - 1) / np.maximum(np.hypot(u / a**2, v / b**2), 1e-6))(np.hypot(u / a, v / b))
        k = np.clip(.5 - e / max(w.get("soft", .1) * H, 1), 0, 1); k = k * k * (3 - 2 * k); m = m * (1 - k if w.get("invert") else k)
    return 1 - m if n.get("outside") else m
def exact(c, nodes):
    was = c
    for n in nodes:
        if n.get("off"): continue
        join = n.get("join")
        if not join: was = c
        v = node(was, n); k = (mask(was, n) * n.get("amount", 1))[..., None]; c = c + (v - was) * k if join == "parallel" else c + (v - c) * k
    return np.clip(c, 0, 1)
G = {
 "wheels": [{"lift": [.03, 0, -.04, -.03], "gamma": [0, .02, .05, .08], "gain": [1.08, 1, .9, 1.1], "offset": [.01, 0, .02, -.02]}], "light": [{"exposure": .8, "temperature": 35, "tint": -20}], "contrast": [{"contrast": 1.7, "pivot": .4}], "flat": [{"contrast": .6, "saturation": .5}],
 "colour": [{"saturation": 1.6, "hue": 25}], "ends": [{"highlights": -70, "shadows": 60}], "deep": [{"highlights": 50, "shadows": -60}], "curves": [{"curves": {"master": [[0, .03], [.3, .22], [.7, .82], [1, .97]], "red": [[0, 0], [.5, .58], [1, 1]], "blue": [[0, .1], [1, .85]]}}],
 "hues": [{"curves": {"hueHue": [[0, 0], [120, 40], [240, -20]], "hueSaturation": [[0, 1.4], [120, .5], [220, 1.6]], "hueLuminance": [[30, .1], [220, -.35]], "luminanceSaturation": [[0, .2], [.5, 1.2], [1, .4]]}}],
 "two": [{"gain": [1, 1, 1, 1.5], "saturation": 1.2}, {"gain": [1, 1, 1, .7], "contrast": 1.3}], "part": [{"amount": .4, "saturation": 0, "exposure": 1}, {"off": True, "exposure": 5}],
 "pick": [{"pick": {"hue": [20, 40, 15], "saturation": [.12, 1, .05]}, "hue": 120, "saturation": 1.3}], "round": [{"exposure": -.4}, {"window": {"shape": "round", "x": .33, "y": .48, "width": .14, "height": .32, "turn": 20, "soft": .15}, "exposure": 1.1}],
 "box": [{"window": {"shape": "box", "x": .6, "y": .6, "width": .2, "height": .2, "turn": -30, "soft": .1, "invert": True}, "saturation": 0}], "sky": [{"window": {"shape": "gradient", "x": .5, "y": .5, "turn": 8, "soft": .3}, "temperature": -60, "amount": .8}],
 "beside": [{"window": {"shape": "round", "x": .3, "y": .5}, "exposure": .7}, {"join": "parallel", "outside": True, "window": {"shape": "round", "x": .3, "y": .5}, "saturation": 0}, {"join": "layer", "pick": {"luminance": [.8, 1, .1]}, "tint": 80}]}
if "--films" in sys.argv:
    # Half of the clips lie in a box or show their edges, and half are zoomed.
    for part in (0, 1):
        some = list(G.items())[part::2]; clips = [{"id": k, "src": "scene.mp4", "in": .5, "out": 1.5, "grade": {"nodes": n}, **({"zoom": [{"t": 0, "scale": 1}, {"t": 1, "scale": 1.8, "x": .3, "y": .5}]} if i % 2 else {"box": [60, 40, 800, 440], "radius": 30})} for i, (k, n) in enumerate(some)]
        json.dump({"size": [W, H], "fps": 30, "background": "#808080", "clips": clips, "layers": [{"id": "over", "type": "video", "src": "scene.mp4", "box": [700, 330, 240, 135], "radius": 20, "opacity": .8, "enter": "pop", "grade": {"nodes": G["pick"] + G["round"]}}, {"id": "still", "type": "image", "src": "scene.png", "box": [10, 330, 240, 135], "grade": {"nodes": G["curves"]}}]}, open(f"{d}/all{part}.json", "w"))
    # Together with a green screen, which goes before the grade, and with effects, which come after it: on clips, on layers, and on what an adjustment changes.
    screen, fx = {"color": "#5f8f3a", "shrink": 1}, [{"type": "vignette"}, {"type": "glow", "strength": .4}]; small = {"type": "video", "src": "scene.mp4", "box": [620, 300, 300, 169], "radius": 20, "enter": "pop"}
    clips = [{"effects": fx, "grade": {"nodes": G["wheels"] + G["round"]}}, {"key": screen, "color": "#203060", "grade": {"nodes": G["wheels"] + G["pick"]}}, {"key": screen, "color": "#203060", "effects": fx, "grade": {"nodes": G["round"]}, "look": "golden-hour", "zoom": [{"t": 0, "scale": 1}, {"t": 1, "scale": 1.7, "x": .3, "y": .5}]}, {"effects": fx, "box": [60, 40, 700, 394], "radius": 30, "grade": {"nodes": G["box"]}}]
    layers = [{**small, "start": 0, "end": 1, "key": screen, "effects": fx, "grade": {"nodes": G["round"]}}, {**small, "start": 1, "end": 3, "key": screen, "grade": {"nodes": G["colour"]}}, {**small, "type": "image", "src": "scene.png", "start": 3, "end": 4, "effects": fx, "grade": {"nodes": G["hues"]}}, {"type": "adjustment", "start": 2, "end": 3, "box": [100, 60, 400, 300], "radius": 40, "opacity": .8, "grade": {"nodes": G["round"]}}, {"type": "adjustment", "start": 3, "end": 4, "effects": [{"type": "grain"}], "grade": {"nodes": G["curves"]}}]
    json.dump({"size": [W, H], "fps": 30, "clips": [{"id": f"c{i}", "src": "scene.mp4", "in": .5, "out": 1.5, **c} for i, c in enumerate(clips)], "layers": layers}, open(f"{d}/all2.json", "w"))
    sys.exit()
pool = cf.ThreadPoolExecutor(8); plain = still("plain"); drawn = {k: pool.submit(still, k, grade={"nodes": n}) for k, n in G.items()}
for k, n in G.items():
    a, b = drawn[k].result(), exact(plain, n); e = abs(luma(a) - luma(b)) * 255; ok = e.mean() < .9 and np.quantile(e, .995) < 6 and abs(a - b).mean() * 255 < 2.2; bad += [] if ok else [k]
    print(f"{'ok ' if ok else 'BAD'} {k}: light {e.mean():.2f} of 255 off on average, {np.quantile(e, .995):.1f} at worst for 199 of 200 pixels, colours {abs(a - b).mean() * 255:.2f}")
same = lambda name, **c: (still(name, **c) == plain).all()
for name, g in (("a grade without nodes", {}), ("a node without settings", {"nodes": [{"name": "Skin", "window": {"shape": "round"}}]}), ("a grade that's off", {"off": True, "nodes": G["wheels"]}), ("a node that's off", {"nodes": [{"off": True, **G["wheels"][0]}]})):
    ok = same("same", grade=g); print(f"{'ok ' if ok else 'BAD'} {name} is the same picture")
    bad += [] if ok else [name]
# The cache: each change has to render again, and going back has to find the pieces.
env = {**os.environ, "SCAR_CACHE": f"{t}/cache"}; base = {"nodes": [{**G["wheels"][0], "lut": "warm.cube", "curves": {"master": [[0, 0], [.5, .55], [1, 1]]}}, {**G["sky"][0], "pick": {"hue": [200, 90, 20], "saturation": [.1, 1, .05], "luminance": [.1, 1, .05]}}]}
def render(g):
    p = film("cache", out=.5, grade=g); r = subprocess.run([scar, "render", p, f"{t}/out.mp4", "--json", "--draft"], capture_output=True, text=True, env=env); os.remove(p); a = json.loads(r.stdout)
    if not a["ok"]: raise SystemExit(r.stdout)
    return a["reused"], a["frames"]
def changed(path, value): g = json.loads(json.dumps(base)); o = g["nodes"]; [o := o[k] for k in path[:-1]]; o[path[-1]] = value; return g
render(base); r = render(base); ok = r[0] == r[1]; bad += [] if ok else ["cache"]; print(f"{'ok ' if ok else 'BAD'} the same grade comes from the cache")
missed = [str(p) for p, v in (((0, "lift", 0), .031), ((0, "gamma", 3), .081), ((0, "gain", 2), .91), ((0, "offset", 1), .001), ((0, "temperature"), 1), ((0, "tint"), 1), ((0, "exposure"), .01), ((0, "contrast"), 1.01), ((0, "pivot"), .44), ((0, "saturation"), 1.01), ((0, "hue"), 1), ((0, "highlights"), 1), ((0, "shadows"), 1), ((0, "amount"), .99), ((0, "lut"), "neon"), ((0, "off"), True), ((0, "curves", "master", 1, 1), .56), ((1, "pick", "hue", 0), 201), ((1, "pick", "saturation", 0), .11), ((1, "pick", "luminance", 2), .06), ((1, "pick", "invert"), True), ((1, "window", "x"), .51), ((1, "window", "soft"), .31), ((1, "window", "turn"), 9), ((1, "window", "shape"), "box"), ((1, "window", "invert"), True), ((1, "outside"), True), ((1, "join"), "layer"), ((1, "amount"), .81)) if render(changed(p, v))[0]]
bad += missed; print(f"{'BAD' if missed else 'ok '} the cache notices each of 29 settings{': not ' + ', '.join(missed) if missed else ''}")
table = open(f"{d}/warm.cube").read(); open(f"{d}/warm.cube", "w").write(table.replace("0.030000", "0.090000", 1)); r = render(base)[0]; open(f"{d}/warm.cube", "w").write(table); bad += ["cube"] if r else []; print(f"{'BAD' if r else 'ok '} the cache notices another table under the same name")
sys.exit(f"wrong: {', '.join(bad)}" if bad else 0)

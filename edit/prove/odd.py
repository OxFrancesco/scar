#!/usr/bin/env python3
# odd.py SCAR FOOTAGE: timelines that are allowed but odd, and what `scar edit` does with files that arrive while it works. Each of these went wrong once.
# FOOTAGE is what footage.sh made. Needs python3 with numpy.
import hashlib, json, os, re, resource, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request
import numpy as np
scar, src = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); d = os.path.realpath(tempfile.mkdtemp(prefix="scar-odd-")); os.chdir(d); bad = 0
for f in ("a.mp4", "music.mp3", "photo.png"): shutil.copy(f"{src}/{f}", d)
subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=f=300:d=4", "tone.wav"], check=True)
def ok(what, good, more=""):
    global bad; bad += not good; print(f"{'ok  ' if good else 'BAD '} {what}{f': {more}' if more != '' else ''}", flush=True)
def run(*a, seconds=60):
    few = lambda: resource.setrlimit(resource.RLIMIT_AS, (6 << 30, 6 << 30))
    try: return subprocess.run([scar, *map(str, a)], capture_output=True, text=True, timeout=seconds, preexec_fn=few)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, 124, "", "it took too long")
def film(name, clips, **more): json.dump({"size": [320, 180], "fps": 30, "clips": clips, **more}, open(f"{name}.json", "w")); return f"{name}.json"
def still(name, at, *more):
    r = run("still", name, at, "o.png", *more)
    if r.returncode: return None
    return np.frombuffer(subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", "o.png", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout, np.uint8).reshape(-1, 3).astype(float)
card = {"color": "#405060", "duration": 2}

# Pictures that stand still.
frozen = {"src": "a.mp4", "in": 0.5, "freeze": True, "duration": 1}
r = run("render", film("sound", [{**frozen, "sound": "tone.wav"}]), "o.mp4"); ok("a frozen clip with a sound of its own renders", r.returncode == 0, r.stderr[-120:] if r.returncode else "")
plain = still(film("f", [frozen]), 0.5)
for what, more in (("", {}), (" that's moved", {"move": {"x": 5}})):
    x = still(film("leak", [{**frozen, "effects": [{"type": "light-leak"}], **more}]), 0.5); ok(f"a light leak on a frozen clip{what} shows", x is not None and x.mean() > plain.mean() * 0.7, None if x is None else round(x.mean()))

# Pages that begin later than their start.
page = {"type": "html", "html": "<style>@keyframes g{from{width:0}to{width:100%}} div{height:100%;background:#fff;animation:g 2s linear both}</style><div></div>", "start": 0, "end": 1, "in": 1, "box": [0, 0, 320, 180]}
want = still(film("page", [card], layers=[page]), 0)
for more in ({"move": {"x": 0}}, {"move": {"opacity": 0.999}}, {"flip": "down"}): x = still(film("moved", [card], layers=[{**page, **more}]), 0); ok(f"`in` counts on a page with {json.dumps(more)}", x is not None and want is not None and abs(x.mean() - want.mean()) < 2, None if x is None else round(x.mean() - want.mean(), 2))

# Tracks nobody can have.
two = lambda t: film("track", [card], layers=[{"type": "image", "src": "photo.png", "start": 0, "end": 2, "track": t}, {"type": "image", "src": "photo.png", "start": 0, "end": 2}])
for t in ("V18446744073709551615", "V1000", "V02", "V1", "V"): r = run("check", two(t)); ok(f"track {t} is refused in words", r.returncode == 1 and "takes V2" in r.stdout + r.stderr, r.returncode)
ok("track V999 is fine with one above it", run("check", two("V999")).returncode == 0)
r = run("check", film("v1", [card], tracks=[{"id": "V1", "hide": True}])); ok("the clips' track V1 can be set", r.returncode == 0)
r = run("check", film("a01", [card], audio=[{"src": "tone.wav", "track": "A01"}])); ok("A01 isn't quietly another track", r.returncode == 1 and "takes A1" in r.stdout + r.stderr)

# Blocks of 2000 at 8K, and a point that's there twice.
ok("the largest blocks at 8K", run("still", film("px", [{**card, "color": "#ffffff", "effects": [{"type": "pixelate", "size": 2000}]}]), 0, "o.png", "--resize", "8192x4608").returncode == 0)
bend = lambda p: still(film("hue", [{"src": "photo.png", "duration": 1, "grade": {"nodes": [{"curves": {"hueSaturation": p}}]}}]), 0)
a, b = bend([[60, 1.5], [300, 1.5]]), bend([[60, 1.5], [300, 1.5], [300, 1.5]]); ok("a point of a hue curve twice changes nothing", a is not None and b is not None and np.abs(a - b).max() == 0)

# Another pitch takes as long as the sound is, and no more for each minute.
took = []
for m in (2, 8):
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=f=300:d={m * 60}", "long.wav"], check=True); t = time.time(); r = run("render", film("pitch", [{"color": "#000000", "duration": m * 60}], audio=[{"src": "long.wav", "pitch": 3}]), "o.wav", seconds=110); took.append(time.time() - t if r.returncode == 0 else 999)
ok("another pitch of 8 minutes takes no more than 7 times as long as of 2", took[1] < 999 and took[1] < took[0] * 7, [round(x, 1) for x in took])

# The server: an export's name is taken from the start, a timeline doesn't inherit another's versions, and none comes in with files that nobody chose.
os.mkdir("p"); shutil.copy("a.mp4", "p/a.mp4"); open("secret.png", "wb").write(open("photo.png", "rb").read())
clip = {"src": "a.mp4", "in": 0, "out": 8, "effects": [{"type": "blur", "radius": 20}]}
for n in ("film", "b", "c"): json.dump({"size": [1920, 1080], "fps": 30, "clips": [clip]}, open(f"p/{n}.json", "w"))
env = {**os.environ, "XDG_STATE_HOME": f"{d}/state"}; p = subprocess.Popen([scar, "edit", "p", "--no-open", *(["--app", os.environ["APP"]] if "APP" in os.environ else [])], stdout=subprocess.PIPE, text=True, env=env); url = p.stdout.readline().strip(); at, key = re.match(r"(http://[^/]+)/.*#key=(.*)", url).groups()
def ask(path, body=None, method=None):
    b = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{at}/api/{path}", b, {"x-scar-key": key, "content-type": "application/json", "origin": at}, method=method)) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
def put(name, body): return ask(f"unpack/{name}?at=0&sum={hashlib.sha256(len(body).to_bytes(8, 'little') + body).hexdigest()[:32]}", body, "PUT")
try:
    s, j = ask("export", {"project": "film.json", "name": "film"}); ok("an export starts", s == 200, s if s == 200 else j)
    small = open("music.mp3", "rb").read(); s, r = put("film.mp4", small); ok("footage with the name of an export that's running gets another", s == 200 and r["name"] == "film-2.mp4", r if s != 200 else r["name"])
    outside = json.dumps({"size": [320, 180], "fps": 30, "clips": [{"src": f"{d}/secret.png", "duration": 1}]}).encode(); s, r = put("evil.json", outside); ok("a timeline with a file from elsewhere can't be put there", s == 422 and not os.path.exists("p/evil.json"), s)
    s, r = put("evil.json", json.dumps({"layers": [{"type": "image", "src": f"{d}/secret.png"}]}).encode()); ok("nor half of one", s == 422, s); s, r = put("evil.json", json.dumps({"words": {"x.mp4": f"{d}/secret.txt"}}).encode()); ok("nor one that only names a transcript", s == 422, s)
    lottie = json.dumps({"v": "5.7.0", "fr": 30, "ip": 0, "op": 60, "w": 100, "h": 100, "layers": [{"ty": 4, "nm": "one", "ks": {}, "shapes": []}], "assets": [], "fonts": {"list": [{"fName": "Inter", "fFamily": "Inter", "fStyle": "Bold"}]}}).encode(); s, r = put("drawing.json", lottie); ok("a drawing with fonts can", s == 200, r)
    s, r = put("words.json", b'[{"text": "one", "startMs": 0, "endMs": 400}]'); ok("a transcript can", s == 200, s)
    s2, j2 = ask("projects/b.json/name", {"to": "film.json"}); ok("a name that's there is refused", s2 == 409, s2)
    ask("projects/b.json/versions", [{"of": "b"}], "PUT"); os.remove("p/b.json"); s, r = ask("projects/c.json/name", {"to": "b.json"}); ok("a timeline gets another name", s == 200, r); ok("and has no versions of the one before it", ask("projects/b.json/versions")[1] == [], ask("projects/b.json/versions")[1])
    table = "LUT_3D_SIZE 2\n" + "0 0 0\n" * 8; open("p/kept.cube", "w").write(table); json.dump({"size": [320, 180], "fps": 30, "clips": [{"src": "a.mp4", "in": 0, "out": 2, "grade": {"nodes": [], "version": 2, "versions": [{"nodes": [{"lut": "kept.cube"}]}, {}]}}]}, open("p/grades.json", "w"))
    s, r = ask("find", {"name": "kept.cube", "project": "grades.json"}); ok("a look that only another version of a grade has is found", s == 200, s)
    for _ in range(300):
        if os.path.exists("p/film.mp4"): break
        time.sleep(0.2)
    ok("and the export leaves it alone", os.path.exists("p/film.mp4") and open("p/film-2.mp4", "rb").read() == small)
    json.dump({"size": [1920, 1080], "fps": 30, "clips": [{**clip, "effects": [{"type": "blur", "radius": 31}]}]}, open("p/other.json", "w"))
    for _ in range(50):
        s, j = ask("export", {"project": "other.json", "name": "late"})
        if s == 200: break
        time.sleep(0.1)
    j = j["job"]
    for _ in range(200):
        s, r = ask(f"jobs/{j}")
        if r.get("state") != "running" or (r.get("part") or 0) > 0: break
        time.sleep(0.05)
    ok("nothing is in its place while it's made", not os.path.exists("p/late.mp4"), r); open("p/late.mp4", "wb").write(small)
    for _ in range(300):
        s, r = ask(f"jobs/{j}")
        if s != 200 or r.get("state") in ("done", "failed"): break
        time.sleep(0.2)
    ok("a file that another program puts there stays", open("p/late.mp4", "rb").read() == small); ok("and the export is beside it", s == 200 and r.get("file") == "late-2.mp4" and os.path.exists("p/late-2.mp4"), r if s != 200 else r.get("file", r))
finally: p.send_signal(2); p.wait(20)
print(f"{bad} went wrong" if bad else "odd timelines hold"); shutil.rmtree(d); sys.exit(bad > 0)

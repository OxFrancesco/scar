#!/usr/bin/env python3
"""check.py PROGRAM [CLIPS]: changes one thing after another in a video and looks whether `--cache` notices.

Every render with the cache is compared, picture by picture, with one that starts with an empty cache (they have to be the same) and with one
that has no cache at all (SSIM, the worst picture counts). PROGRAM is this folder's main, built. CLIPS is what bench/clips.sh made.
"""
import json, os, random, re, shutil, signal, subprocess, sys, tempfile, time

prog, clips = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else "out/clips")
here = os.path.dirname(os.path.abspath(__file__))
d = tempfile.mkdtemp(prefix="blotion-cache-", dir=os.environ.get("TMPDIR", "/tmp"))
kept, bad = d + "/kept", []

def sh(*a, **k): return subprocess.run(a, check=True, capture_output=True, text=True, **k).stdout
def ff(*a): sh("ffmpeg", "-nostdin", "-v", "error", "-y", *a)
def render(out, props, *more, program=prog):
    r = subprocess.run([program, "render", out, "--props", json.dumps(props), *more], capture_output=True, text=True)
    if r.returncode: raise SystemExit(f"{more}: {r.stderr}{r.stdout}")
    return next((json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")), None)
def pictures(p): return [l.split(",")[-1].strip() for l in sh("ffmpeg", "-nostdin", "-v", "error", "-i", p, "-map", "0:v", "-f", "framemd5", "-").splitlines() if l[0] != "#"]
def worst(a, b):
    t = subprocess.run(["ffmpeg", "-nostdin", "-i", a, "-i", b, "-lavfi", "[0:v][1:v]ssim=f=-", "-f", "null", "-"], capture_output=True, text=True).stdout
    v = [(float(m[2]), int(m[1])) for m in re.finditer(r"n:(\d+).*?All:([\d.]+)", t)]
    return min(v)

last = None
def step(name, props, want, *more, changed=None, program=prog):
    """`want`: 'some' if a part has to come from the cache, 'none' if nothing may, 'all' if everything has to. `changed`: the frames that must look different from the step before."""
    global last
    a, b, c = d + "/with.mp4", d + "/fresh.mp4", d + "/without.mp4"
    said = render(a, props, "--cache", kept, *more, program=program)
    shutil.rmtree(d + "/empty", ignore_errors=True)
    render(b, props, "--cache", d + "/empty", *more, program=program); render(c, props, *more, program=program)
    pa, pb = pictures(a), pictures(b); low, at = worst(a, c)
    # x265 now and then decides a little differently when a process has had encoders before, also without Blotion. x264 never did.
    same = pa == pb or ("h265" in more and worst(a, b)[0] > 0.98)
    ok = same and low > (0.9 if "--crf" in more else 0.97) and {"some": 0 < said["reused"] < said["frames"], "none": said["reused"] == 0, "all": said["reused"] == said["frames"], "any": True}[want]
    if changed is not None and last is not None:
        diff = [i for i, (x, y) in enumerate(zip(last, pa)) if x != y]
        ok = ok and all(i in diff for i in changed)
    last = pa
    print(f"{'ok ' if ok else 'BAD'} {name}: {said['reused']} of {said['frames']} reused, {said['uncacheable']} uncacheable, "
          f"{'the same as' if pa == pb else 'nearly the same as' if same else 'NOT the same as'} from an empty cache, worst picture against no cache SSIM {low:.4f} (frame {at})", flush=True)
    if not ok: bad.append(name)
    return said

def swap(path, make):
    """Puts another file in the place of `path`, with the same date and, where the format lets it, the same size."""
    s = os.stat(path); make(d + "/new" + os.path.splitext(path)[1])
    n = d + "/new" + os.path.splitext(path)[1]
    if not n.endswith("png"):
      with open(n, "ab") as f: f.write(b"\0" * max(0, s.st_size - os.path.getsize(n)))
    shutil.copyfile(n, path); os.utime(path, ns=(s.st_atime_ns, s.st_mtime_ns))

for n, src in enumerate("abc"): ff("-i", f"{clips}/{src}.mp4", "-vf", "scale=1280:720", "-t", "6", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-g", "45", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", f"{d}/{src}.mp4")
font = d + "/font.ttf"; shutil.copy(clips + "/bold.ttf", font)
def logo(shape, p, *_): ff("-f", "lavfi", "-i", f"color=black:s=200x200,format=rgba,geq=r=0:g=0:b=0:a='{shape}'", "-frames:v", "1", "-pred", "none", "-compression_level", "0", p)
circle, square = "255*lte(hypot(X-100,Y-100),90)", "255*lte(abs(X-100)+abs(Y-100),90)"
logo(circle, d + "/logo.png"); logo(circle, d + "/inner.png")
open(d + "/draw.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="inner.png" width="200" height="200"/></svg>')
shutil.copytree(here + "/../lottie/images", d + "/images"); shutil.copy(here + "/../lottie/pictures.json", d + "/anim.json")

base = {"w": 1280, "h": 720, "font": font, "clips": [{"file": f"{d}/{x}.mp4", "frames": 120} for x in "abc"], "title": "One title", "at": 130, "long": 40}
step("first render", base, "none")
step("nothing changed", base, "all")
step("another title on frames 130 to 169", base | {"title": "Another title"}, "some", changed=range(130, 170))
swap(d + "/b.mp4", lambda p: ff("-i", f"{clips}/c.mp4", "-vf", "scale=1280:720,hue=h=90", "-t", "6", "-c:v", "libx264", "-b:v", "300k", "-preset", "veryfast", "-g", "45", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", p))
step("other footage under the same name, size and date", base | {"title": "Another title"}, "some", changed=range(120, 240))
swap(font, lambda p: shutil.copy("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", p))
step("another font under the same name", base | {"title": "Another title"}, "some", changed=range(130, 170))
short = [dict(x) for x in base["clips"]]; short[0]["frames"] = 97
step("the first clip 23 frames shorter", base | {"clips": short, "at": 107}, "some")
step("a clip put in front", base | {"clips": [{"file": f"{d}/c.mp4", "from": 1.7, "frames": 33}] + base["clips"], "at": 163}, "some")
p = base | {"title": None, "picture": d + "/logo.png"}
step("a picture", p, "some"); swap(d + "/logo.png", lambda q: logo(square, q))
step("another black picture under the same name", p, "some", changed=range(130, 170))
p = base | {"title": None, "page": f"<div style='position:absolute;left:100px;top:80px;font:700 60px Bold;color:#fff'>A page<img src='{d}/logo.png'></div>"}
step("a page", p, "some"); step("the same page", p, "all"); swap(d + "/logo.png", lambda q: logo(circle, q))
step("another picture on the page", p, "some", changed=range(130, 170))
p["page"] = f"<div style='position:absolute;left:100px;top:80px'><img src='{d}/draw.svg'></div>"
step("a page with a drawing that shows a picture", p, "some"); swap(d + "/inner.png", lambda q: logo(square, q))
step("another picture inside the drawing", p, "some", changed=range(130, 170))
swap(font, lambda q: shutil.copy(clips + "/bold.ttf", q)); p["page"] = "<b style='position:absolute;left:100px;top:80px;font:700 60px Bold;color:#fff'>Only text</b>"
step("a page of text", p, "some"); swap(font, lambda q: shutil.copy("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", q))
step("another font on the page", p, "some", changed=range(130, 170))
p = base | {"title": None, "lottie": d + "/anim.json"}
step("a Lottie with a picture", p, "some"); swap(d + "/images/tile.png", lambda q: ff("-f", "lavfi", "-i", "color=red:s=64x64", "-frames:v", "1", q))
step("another picture in the Lottie", p, "some", changed=[135, 160])
p = base | {"title": None, "own": 40}
step("the program draws by itself", p, "some"); step("the same once more", p, "some")
step("it draws something else and says nothing", p | {"own": 200}, "some", changed=range(130, 170))
for o in (["--crf", "24"], ["--scale", "0.5"], ["--every-nth-frame", "2"], ["--preset", "ultrafast"], ["--threads", "3"], ["--fps", "25"], ["--color-space", "bt601"], ["--encoder-options", "bf=0"]): last = None; step(" ".join(o), base, "none", *o)
last = None; step("H.265", base, "none", "--codec", "h265"); step("H.265 again", base, "all", "--codec", "h265")
other = d + "/program"; shutil.copy(prog, other); open(other, "ab").write(b"x")
last = None; step("another build of the program", base, "none", program=other)

# Renders that are stopped, broken pieces, two at once and a small cache.
shutil.rmtree(kept); a = d + "/with.mp4"
full = render(a, base, "--cache", d + "/whole"); want = pictures(a)
for wait in (0.15, 0.3, 0.45):
    q = subprocess.Popen([prog, "render", a, "--props", json.dumps(base), "--cache", kept], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(wait); q.send_signal(signal.SIGKILL); q.wait()
time.sleep(0.3); left = [x for x in os.listdir(kept) if x.startswith(".")]
said = render(a, base, "--cache", kept); now = [x for x in os.listdir(kept) if x.startswith(".")]
ok = pictures(a) == want and not now; print("ok " if ok else "BAD", f"after renders that were killed: {said['reused']} frames were there already, {len(left)} folders left behind and {len(now)} after"); ok or bad.append("killed")
for x in sorted(os.listdir(kept)):
    n = kept + "/" + x; s = os.path.getsize(n); f = open(n, "r+b"); f.seek(random.randrange(s)); b = f.read(1); f.seek(-1, 1); f.write(bytes([b[0] ^ 1])); f.close()
one = kept + "/" + sorted(os.listdir(kept))[0]; os.truncate(one, os.path.getsize(one) // 2)
said = render(a, base, "--cache", kept); ok = pictures(a) == want and said["reused"] == 0; print("ok " if ok else "BAD", f"every piece damaged by one bit: {said['reused']} frames reused"); ok or bad.append("damaged")
shutil.rmtree(kept)
two = [subprocess.Popen([prog, "render", f"{d}/{i}.mp4", "--props", json.dumps(base), "--cache", kept], stdout=subprocess.PIPE, text=True) for i in range(4)]
ok = all([x.wait() == 0 for x in two]) and all(pictures(f"{d}/{i}.mp4") == want for i in range(4)); print("ok " if ok else "BAD", "four renders at once with one cache"); ok or bad.append("at once")
two = [subprocess.Popen([prog, "render", f"{d}/{i}.mp4", "--props", json.dumps(base | {"title": f"{i}"}), "--cache", kept, "--cache-size", "1M"], stdout=subprocess.PIPE, text=True) for i in range(4)]
size = lambda: sum(os.path.getsize(kept + "/" + x) for x in os.listdir(kept))
ok = all([x.wait() == 0 for x in two]) and size() <= 1e6; print("ok " if ok else "BAD", f"four at once with room for 1 MB: {size()} bytes are left"); ok or bad.append("small")
render(a, base, "--cache", kept); render(a, base | {"title": "x"}, "--cache", kept); before = size(); said = render(a, base, "--cache", kept, "--cache-size", str(before - 1)); said = render(a, base, "--cache", kept)
ok = said["reused"] == said["frames"]; print("ok " if ok else "BAD", f"what was of use longest ago goes first: {said['reused']} frames of the newest are there"); ok or bad.append("oldest")

# The folder itself: what isn't the cache's own stays, whatever it's called.
def note(name, ok, more=""): print("ok " if ok else "BAD", name + (": " + str(more) if more else ""), flush=True); ok or bad.append(name)
shutil.rmtree(kept); os.makedirs(d + "/mine/sub"); os.makedirs(kept + "/.blotion-cache.mineAA"); os.makedirs(kept + "/.blotion-cache.goneAA")
theirs = [d + "/mine/lock", d + "/mine/000000000", d + "/mine/precious.txt", d + "/one.txt", kept + "/.blotion-cache.mineAA/000000000", kept + "/.blotion-cache.mineAA/letter.txt", kept + "/letter.txt"]
for x in [*theirs, kept + "/.blotion-cache.goneAA/lock", kept + "/.blotion-cache.goneAA/000000000"]: open(x, "w").write("x")
for x in (".blotion.planted", ".blotion.plantd", ".blotion-cache.plantd"): os.symlink(d + "/mine", kept + "/" + x)
os.symlink(d + "/one.txt", kept + "/" + "a" * 64 + ".part"); os.symlink(d + "/one.txt", kept + "/.blotion-cache.goneAA/sound")
old = time.time() - 7200
for x in (d + "/mine", kept + "/.blotion-cache.mineAA", kept + "/.blotion-cache.goneAA"): os.utime(x, (old, old))
render(a, base, "--cache", kept, "--cache-size", "1")
note("links and strangers' files in the cache folder", all(os.path.exists(x) for x in theirs) and os.path.isdir(d + "/mine/sub"), "a folder with a link in it stays as well: " + str(os.path.isdir(kept + "/.blotion-cache.goneAA")))
os.unlink(kept + "/.blotion-cache.goneAA/sound"); os.utime(kept + "/.blotion-cache.goneAA", (old, old)); render(a, base, "--cache", kept, "--cache-size", "1")
note("a folder that a stopped render left", not os.path.exists(kept + "/.blotion-cache.goneAA"))
shutil.rmtree(kept); os.mkdir(kept); long = subprocess.Popen([prog, "render", kept + "/long.mp4", "--props", json.dumps(base), "--scale", "3"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, start_new_session=True)
while not (w := [x for x in os.listdir(kept) if x.startswith(".blotion.")]): time.sleep(0.01)
os.killpg(long.pid, signal.SIGSTOP); os.utime(kept + "/" + w[0], (old, old)); render(a, base, "--cache", kept); there = os.path.isdir(kept + "/" + w[0]); os.killpg(long.pid, signal.SIGCONT)
note("a render without a cache that writes into the cache folder", there and long.wait() == 0, long.stderr.read().strip())
odd = d + "/a\tb\nc"; os.mkdir(odd); render(odd + "/o.mp4", base); one = pictures(odd + "/o.mp4"); render(odd + "/o.mp4", base, "--cache", odd + "/k"); said = render(odd + "/o.mp4", base, "--cache", odd + "/k")
note("a tab and a line break in the folder's name", said["reused"] == 360 and len(one) == 360 and pictures(odd + "/o.mp4") == want)
open(d + "/file", "w").close(); r = subprocess.run([prog, "render", a, "--props", json.dumps(base), "--cache", d + "/file/k"], capture_output=True, text=True); said = render(a, base, "--try-cache", d + "/file/k")
note("a cache that can't be made", r.returncode != 0 and said["rendered"] == 360 and "cacheProblem" in said, f"--cache says '{r.stderr.strip()[:60]}', --try-cache goes on: {said.get('cacheProblem', '')[:60]}")

# Stopped at any moment, in any way, a render leaves neither folders, processes nor half a video.
stop = d + "/stop"; os.mkdir(stop); left = lambda: [x for x in os.listdir(stop) if x != "o.mp4"]
def running():
    n = 0
    for p in os.listdir("/proc"):
        try: n += p.isdigit() and stop.encode() in open(f"/proc/{p}/cmdline", "rb").read()
        except OSError: pass
    return n
def begin(*more, name="o.mp4"): return subprocess.Popen([prog, "render", f"{stop}/{name}", "--props", json.dumps(base), *more], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True)
t = time.time(); begin().wait(); whole = time.time() - t; render(a, base, "--cache", d + "/stopkeep")
for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGKILL):
    worst_wait, wrong = 0, []
    for i in range(24):
        for x in os.listdir(stop): os.unlink(stop + "/" + x)
        # Every other one takes its pictures from a cache, so that writing the video is most of the work.
        q = begin(*(["--cache", d + "/stopkeep"] if i % 2 else [])); time.sleep(random.random() * (0.12 if i % 2 else whole)); q.send_signal(sig); q.communicate(); t = time.time()
        while (left() or running()) and time.time() - t < 5: time.sleep(0.005)
        worst_wait = max(worst_wait, time.time() - t)
        if left() or running() or (os.path.exists(stop + "/o.mp4") and len(pictures(stop + "/o.mp4")) != 360) or [x for x in os.listdir(d + "/stopkeep") if x.startswith(".")]: wrong.append((i, left(), running(), os.listdir(stop)))
    note(f"24 renders stopped with {sig.name}", not wrong, f"all gone {worst_wait * 1000:.0f} ms later at most" if not wrong else wrong[:2])
for x in os.listdir(stop): os.unlink(stop + "/" + x)
# Everything killed at once, the process that tidies up as well. The next render in the folder finds what's left, and only that.
def kill_all(sig, more=lambda p: True):
    for p in os.listdir("/proc"):
        try:
            if p.isdigit() and stop.encode() in open(f"/proc/{p}/cmdline", "rb").read() and more(p): os.kill(int(p), sig)
        except OSError: pass
q = begin("--scale", "3"); time.sleep(whole / 2); kill_all(signal.SIGSTOP); kill_all(signal.SIGKILL); q.communicate(); time.sleep(0.1); dead = left()
live = begin("--scale", "3", name="live.mp4")
while len(left()) < 1 or not (now := [x for x in left() if x not in dead and x.startswith(".")]): time.sleep(0.002)
kill_all(signal.SIGSTOP); swept = not [x for x in dead if x in left()]
os.symlink(d + "/mine", stop + "/.blotion.linked"); os.mkdir(stop + "/.blotion.other1"); os.mkdir(stop + "/.blotion.nolock")
for x in ("other1/lock", "other1/letter.txt", "nolock/000000000"): open(stop + "/.blotion." + x, "w").close()
for x in [*now, ".blotion.other1", ".blotion.nolock"]: os.utime(stop + "/" + x, (old, old))
subprocess.run([prog, "render", stop + "/next.mp4", "--props", json.dumps(base)], capture_output=True, check=True)
stay = all(os.path.lexists(stop + "/" + x) for x in [*now, ".blotion.linked", ".blotion.other1/letter.txt", ".blotion.nolock/000000000"]) and os.path.exists(d + "/mine/precious.txt")
kill_all(signal.SIGCONT); live.communicate()
note("after everything was killed at once", len(dead) == 1 and swept, f"{len(dead)} folder left, gone with the next render")
note("a paused render, links, strangers' files and folders without a lock", stay and live.returncode == 0 and len(pictures(stop + "/live.mp4")) == 360 and not os.path.exists(stop + "/" + now[0]))

# Pages that stand still cost no more than without a cache, and those that move still move. `timed` tells both the time, as the edit command does.
still = {"w": 1280, "h": 720, "font": font, "clips": [{"file": "", "frames": 600}], "timed": True, "page": "<b style='position:absolute;left:100px;top:80px;font:700 60px Bold;color:#fff'>Still</b>"}
last = None; step("a page that stands still for 20 s", still, "none"); render(d + "/n.mp4", still); x, y = os.path.getsize(d + "/with.mp4"), os.path.getsize(d + "/n.mp4"); note("its size", x < y * 1.2, f"{x} bytes, {y} without a cache")
move = "<style>@keyframes go{from{left:0}to{left:600px}}</style><div style='position:absolute;top:80px;width:90px;height:90px;background:#fff;animation:go 20s linear'></div>"
film = f"<video src='{d}/a.mp4' at='1' style='position:absolute;left:0;top:300px;width:320px;height:180px'></video>"
for name, page in (("a page that moves", move), ("a page that moves, with footage", move + film), ("a still page with footage", still["page"] + film)):
    step(name, still | {"page": page}, "any"); n = len(set(last)); note(name + ": different pictures", n > 300 if "moves" in name else n < 20, n)

# 4 seconds of 4K where memory is short, with the kernel holding the limit.
if subprocess.run(["sudo", "-n", "systemd-run", "--version"], capture_output=True).returncode == 0:
    ff("-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=30:d=4,format=yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", d + "/large.mp4")
    big = {"w": 3840, "h": 2160, "font": font, "title": "Large", "clips": [{"file": d + "/large.mp4", "frames": 120}]}
    for mb in (2000, 1000, 800):
        for name, how in (("without a cache", []), ("with an empty cache", ["--cache", f"{d}/big{mb}"]), ("with a full one", ["--cache", f"{d}/big{mb}"])):
            t = time.time(); r = subprocess.run(["sudo", "-n", "systemd-run", "--quiet", "--wait", "--pipe", "--collect", f"--uid={os.getuid()}", "-p", f"MemoryMax={mb}M", "-p", "MemorySwapMax=0", prog, "render", d + "/big.mp4", "--props", json.dumps(big), *how], capture_output=True, text=True)
            note(f"4K in {mb} MB {name}", r.returncode == 0 and len(pictures(d + "/big.mp4")) == 120 and ("full" not in name or '"reused":120' in r.stdout), f"{time.time() - t:.1f} s {r.stderr.strip()[:80]}")
else: print("--  no systemd-run, so nothing was tried with little memory")
shutil.rmtree(d)
print("everything held" if not bad else f"FAILED: {bad}"); sys.exit(bool(bad))

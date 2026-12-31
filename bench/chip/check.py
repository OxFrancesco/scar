#!/usr/bin/env python3
"""check.py PROGRAM CLIPS: renders with the computer's own video chip and compares every picture with a video that lost nothing, next to what x264 or x265 makes.

PROGRAM is bench/duel/scenes, built (duel.main), and CLIPS is what bench/clips.sh made. Needs a chip that Scar can use, such as Apple's in M1 and later.
Looks at sizes that aren't a multiple of 16, frame rates, H.265, bitrates, the cache, two renders that want the chip at once, and a render that's killed."""
import json, os, re, shutil, signal, subprocess, sys, tempfile, time

prog, clips = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
d = tempfile.mkdtemp(prefix="scar-chip-", dir=os.environ.get("TMPDIR", "/tmp")); bad = []
CHIP = ["--hardware-acceleration", "required"]

def cmd(out, comp, frames, *o): return [prog, "render", f"{d}/{out}", "--comp", comp, "--frames", frames, "--crf", "18", "--load", "full", *o, "--", clips]
def render(*a):
    r = subprocess.run(cmd(*a), capture_output=True, text=True)
    return r.returncode, r.stderr.strip()
def probe(f, what, *o): return subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", *o, "-show_entries", what, "-of", "csv=p=0", f"{d}/{f}"], capture_output=True, text=True).stdout.split()
def made_by(f): return "x264" if b"x264 - core" in open(f"{d}/{f}", "rb").read() else "chip"
def like(a, b):
    """The worst picture of `a` against `b`, in dB of brightness, and what the decoder had to say."""
    r = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", f"{d}/{a}", "-i", f"{d}/{b}", "-lavfi", f"[0:v][1:v]psnr=stats_file={d}/psnr", "-f", "null", "-"], capture_output=True, text=True)
    v = [99.0 if x == "inf" else float(x) for x in re.findall(r"psnr_y:(\S+)", open(d + "/psnr").read())]
    return min(v), r.stderr.strip()
def say(name, ok, more=""):
    print("ok " if ok else "BAD", name + (": " + more if more else ""), flush=True); ok or bad.append(name)
def step(name, comp, frames, *o, below=3.0):
    """Both against a video without any loss. The chip's worst picture may be `below` dB under x264's."""
    exact = [x for x in o if x not in ("--codec", "h265")]
    runs = [render("chip.mp4", comp, frames, *CHIP, *o), render("soft.mp4", comp, frames, *o), render("exact.mp4", comp, frames, *exact, "--crf", "0", "--preset", "ultrafast")]
    if any(r[0] for r in runs): return say(name, False, " ".join(r[1] for r in runs))
    lo, hi = map(int, frames.split("-")); every = int(o[o.index("--every-nth-frame") + 1]) if "--every-nth-frame" in o else 1
    t = [l.split(",") for l in probe("chip.mp4", "packet=pts,dts")]; size = probe("chip.mp4", "stream=codec_name,width,height,color_space,avg_frame_rate")
    order = all(int(y[1]) > int(x[1]) for x, y in zip(t, t[1:])) and all(int(p) >= int(q) for p, q in (x[:2] for x in t))
    (worst, said), (soft, _) = like("chip.mp4", "exact.mp4"), like("soft.mp4", "exact.mp4")
    say(name, len(t) == (hi - lo) // every + 1 and order and worst > soft - below and worst > 33 and not said and size == probe("soft.mp4", "stream=codec_name,width,height,color_space,avg_frame_rate"),
        f"{len(t)} pictures, {size[0]}, worst {worst:.1f} dB where the usual encoder has {soft:.1f}, {os.path.getsize(d + '/chip.mp4') / os.path.getsize(d + '/soft.mp4'):.2f} times the size{', out of order' if not order else ''} {said[:200]}")

one = ["--encoders", "1"]
step("Full HD, the chip alone", "footage", "0-89", *one)
step("Full HD, x264 beside it", "footage", "0-299")
step("4K, x264 beside it", "dots", "0-119", "--width", "3840", "--height", "2160")
step("upright", "footage", "0-59", "--width", "1080", "--height", "1920")
step("a size that's no multiple of 16", "credits", "200-259", "--width", "1366", "--height", "770")
step("the smallest it takes", "footage", "0-59", "--width", "320", "--height", "240")
step("60 pictures a second", "dots", "0-119", "--fps", "60")
step("every second picture", "footage", "0-119", "--every-nth-frame", "2")
step("half the size", "footage", "0-59", "--scale", "0.5")
# Its weak spot: a grainy photo that stands still, where x264 looks ahead and spends more on the first picture. The file is larger too.
step("a picture that stands still", "slides", "20-170", below=4.0)
step("H.265", "footage", "0-89", "--codec", "h265")
step("H.265 in 4K", "dots", "0-59", "--codec", "h265", "--width", "3840", "--height", "2160")

r = render("rate.mp4", "footage", "0-149", *CHIP, *one, "--video-bitrate", "4M"); rate = os.path.getsize(d + "/rate.mp4") * 8 / 5 / 1e6 if not r[0] else 0
say("a bitrate of 4 Mbit/s", 2.0 < rate < 6.5, r[1] or f"{rate:.1f}")
r = render("tiny.mp4", "footage", "0-29", "--width", "160", "--height", "90", "--hardware-acceleration", "if-possible"); say("too small for the chip, so x264 does it", not r[0] and made_by("tiny.mp4") == "x264", r[1])
r = render("tiny.mp4", "footage", "0-29", "--width", "160", "--height", "90", *CHIP); say("too small, and the chip is required", r[0] != 0 and "no graphics card" in r[1], r[1])

r = render("still.mp4", "slides", "20-170", "--hardware-acceleration", "if-possible"); say("a video that mostly stands still goes to x264", not r[0] and made_by("still.mp4") == "x264", r[1])

# The cache: the second time nothing is drawn, and the video is the same.
def kept(out, *o):
    r = subprocess.run(cmd(out, "footage", "0-299", *CHIP, *one, "--cache", d + "/kept", *o), capture_output=True, text=True)
    return next((json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")), {"reused": -1, "why": r.stderr})
a, b = kept("k1.mp4"), kept("k2.mp4"); render("soft.mp4", "footage", "0-299")
say("the cache", a["reused"] == 0 and b["reused"] == 300 and like("k1.mp4", "k2.mp4")[0] == 99.0 and like("k1.mp4", "soft.mp4")[0] > 38, f"{a['reused']}, then {b['reused']} of 300 pictures reused")

# x264's pieces beside the chip are in the cache too, so its settings have to count. Pieces of two presets in one file would break it.
def shared(out, frames, preset): return subprocess.run([prog, "render", f"{d}/{out}", "--comp", "dots", "--frames", frames, "--crf", "18", "--load", "full", *CHIP, "--preset", preset, "--cache", d + "/shared", "--", clips], capture_output=True, text=True)
p, q = shared("p1.mp4", "0-199", "ultrafast"), shared("p2.mp4", "0-299", "veryfast")
said = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", f"{d}/p2.mp4", "-f", "null", "-"], capture_output=True, text=True).stderr
say("two presets with one cache", p.returncode == q.returncode == 0 and '"reused":0' in q.stdout and not said and len(probe("p2.mp4", "packet=pts")) == 300, (q.stderr + said)[:200])

# With a cache the chip starts again for every piece, and H.265 couldn't go on without it. So it's x265 from the start.
r = render("k5.mp4", "footage", "0-59", "--codec", "h265", "--hardware-acceleration", "chip", "--cache", d + "/kept5"); q = render("n5.mp4", "footage", "0-59", "--codec", "h265", "--hardware-acceleration", "chip")
x265 = lambda f: b"x265 (build" in open(f"{d}/{f}", "rb").read()
say("H.265 with a cache goes to x265, and without one to the chip", not r[0] and not q[0] and x265("k5.mp4") and not x265("n5.mp4"), r[1] or q[1])

# Other colours: only ffmpeg's encoders turn the pixels into them.
for space in ("bt601", "bt2020-ncl"):
    r = render("space.mp4", "footage", "0-29", "--hardware-acceleration", "if-possible", "--color-space", space); q = render("space2.mp4", "footage", "0-29", "--color-space", space)
    say(f"{space} goes to x264", not r[0] and not q[0] and made_by("space.mp4") == "x264" and like("space.mp4", "space2.mp4")[0] == 99.0, r[1])
r = render("space.mp4", "footage", "0-9", *CHIP, "--color-space", "bt601"); say("bt601, and the chip is required", r[0] != 0, r[1])

# Two at once: the chip takes one video at a time.
long = subprocess.Popen(cmd("long.mp4", "footage", "0-599", *CHIP, *one, "--width", "3840", "--height", "2160"), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True); time.sleep(1.5)
r, q = render("beside.mp4", "credits", "200-259", "--hardware-acceleration", "if-possible"), render("no.mp4", "credits", "200-229", *CHIP)
busy = long.poll() is None
say("a second render uses x264 while the chip is taken", busy and not r[0] and made_by("beside.mp4") == "x264" and q[0] != 0, r[1] or q[1])
long.send_signal(signal.SIGKILL); long.wait(); time.sleep(0.5)
r = render("after.mp4", "credits", "200-229", *CHIP, *one); say("the chip is free again after a render was killed", not r[0] and made_by("after.mp4") == "chip", r[1])
shutil.rmtree(d); print("all is well" if not bad else f"{len(bad)} went wrong: {', '.join(bad)}"); sys.exit(bool(bad))

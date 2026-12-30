#!/usr/bin/env python3
"""sound.py PROGRAM: tries to get a wrong sound out of `--cache`, which knows a sound by what goes into it and doesn't listen again.

One thing after another changes in a small video. Each time the sound has to be the one that a render without a cache makes, and it may only come
from the cache when nothing changed. PROGRAM is this folder's main, built."""
import glob, json, os, shutil, subprocess, sys, tempfile

prog = os.path.abspath(sys.argv[1]); d = tempfile.mkdtemp(prefix="scar-sound-", dir=os.environ.get("TMPDIR", "/tmp")); os.chdir(d); bad = 0
def ff(*a): subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *a], check=True)
def tone(name, hz, seconds=6): ff("-f", "lavfi", "-i", f"testsrc2=s=64x64:r=30:d={seconds}", "-f", "lavfi", "-i", f"aevalsrc='0.4*sin(2*PI*({hz}+40*t)*t)|0.3*sin(2*PI*{hz}*1.5*t)':s=44100:d={seconds}", "-c:v", "libx264", "-c:a", "aac", "-shortest", name)
for n, hz in (("a.mp4", 300), ("b.mp4", 500), ("other.mp4", 700)): tone(n, hz)
ff("-i", "b.mp4", "-vn", "track.wav"); ff("-i", "other.mp4", "-vn", "track2.wav")
font = subprocess.run(["fc-match", "-f", "%{file}", "DejaVu Sans"], capture_output=True, text=True, check=True).stdout
def render(out, clips, more, *cache):
    r = subprocess.run([prog, "render", out, "--props", json.dumps({"w": 64, "h": 64, "font": font, "clips": clips}), *more, *cache], capture_output=True, text=True)
    if r.returncode: sys.exit(f"{more}: {r.stderr}{r.stdout}")
    return subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", out, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
def state():
    # One that was thrown out and made again is another file. A second name for each keeps the disk from giving its number to a new one.
    os.makedirs("held", exist_ok=True); all = {(f, os.stat(f).st_ino) for f in glob.glob("kept/*.part")}
    for f, i in all:
        if not os.path.exists(f"held/{i}"): os.link(f, f"held/{i}")
    return all
def step(name, want, clips, *more, out="o.mp4"):
    """`want`: 'new' if the sound has to be made, 'kept' if it has to come from the cache, 'right' if either will do."""
    global bad
    # The same video without its sound first, so that whatever is new afterwards is a sound.
    subprocess.run([prog, "render", "silent" + out[1:], "--props", json.dumps({"w": 64, "h": 64, "font": font, "clips": clips}), *more, "--muted", "--cache", "kept"], check=True, capture_output=True)
    was = state(); a, b = render(out, clips, more, "--cache", "kept"), render("plain" + out[1:], clips, more); new = state() - was
    good = a == b and (want == "right" or (len(new) == 0) == (want == "kept")); bad |= not good
    print("ok  " if good else "BAD ", f"{name}: {'the same as without a cache' if a == b else 'ANOTHER SOUND than without a cache'}, {'made' if new else 'from the cache'}", flush=True)
def clip(file="a.mp4", frames=60, **k): return {"file": file, "frames": frames, **k}
base = [clip(**{"from": 1.0}), clip("b.mp4", 45)]
step("the first time", "new", base); step("the same again", "kept", base)
step("other pictures only", "kept", base, "--crf", "30")
for name, k in (("volume", {"volume": 0.5}), ("volume, a little", {"volume": 0.999}), ("speed", {"rate": 1.25}), ("a filter", {"filter": "lowpass=f=800"}), ("another number in it", {"filter": "lowpass=f=801"}), ("a fade", {"filter": "afade=t=out:st=1:d=0.5"}), ("a third of a frame later", {"from": 1.0111})):
    c = [{**base[0], **k}, base[1]]; step(name, "new", c); step(name + ", again", "kept", c)
step("the other way round", "new", base[::-1]); step("one frame less", "new", [clip(frames=59, **{"from": 1.0}), base[1]]); step("the second one silent", "new", [base[0], {**base[1], "volume": 0.0}])
for o in (["--audio-bitrate", "96k"], ["--sample-rate", "44100"], ["--audio-codec", "libmp3lame"], ["--every-nth-frame", "2"], ["--frames", "0-89"], ["--audio", "track.wav"]): step(" ".join(o), "new", base, *o); step(" ".join(o) + ", again", "kept", base, *o)
for o in (["--metadata", "sample-rate=22050"], ["--sample-rate", "44100", "--sample-rate", "22050"]): step(" ".join(o), "right", base, *o)
step("without them", "right", base); step("only the last of two rates", "kept", base, "--sample-rate", "22050")
step("as a mov", "new", base, out="o.mov"); step("back to the first", "kept", base)
def swap(old, new):
    s = os.stat(old); shutil.copyfile(new, "x"); shutil.copyfile("x", old); os.utime(old, ns=(s.st_atime_ns, s.st_mtime_ns))
swap("track.wav", "track2.wav"); step("another track under the same name and date", "new", base, "--audio", "track.wav")
swap("a.mp4", "other.mp4"); step("another recording under the same name and date", "new", base); step("again", "kept", base)
# Filters whose words stay the same and whose sound doesn't.
for v in ("0.2", "0.9"):
    open("loud.txt", "w").write(f"0 volume volume {v};\n"); step(f"a filter that reads {v} from a file", "new", [clip(filter="asendcmd=f=loud.txt,volume=1")])
step("a filter with a function", "right", [clip(filter="volume=volume='0.5+0.1*sin(t)':eval=frame")])
def cut(f): os.truncate(f, os.path.getsize(f) // 2)
def flip(f): b = bytearray(open(f, "rb").read()); b[len(b) // 2] ^= 1; open(f, "wb").write(b)
for how in (cut, flip):
    for f, _ in state(): how(f)
    step("everything in the cache is damaged", "right", base)
step("and mended", "kept", base)
os.chdir("/"); shutil.rmtree(d); sys.exit(bad)

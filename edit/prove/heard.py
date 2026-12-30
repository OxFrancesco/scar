#!/usr/bin/env python3
"""heard.py SCAR FOLDER: a render keeps how loud its recordings are, so music can duck without listening to them again. Tries to make it believe
something wrong: damaged files, another recording under the same name and date, and folders that can't be used. The sound has to stay the same."""
import glob, json, os, shutil, subprocess, sys, tempfile

scar, folder = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
room = tempfile.mkdtemp(prefix="heard-", dir=folder); os.chdir(room)
for f in ("a.mp4", "b.mp4", "music.mp3"): shutil.copy(f"{folder}/{f}", f)
clips = [{"src": "a.mp4", "in": 1, "out": 4}, {"src": "b.mp4", "in": 2, "out": 5, "speed": 1.5}, {"src": "a.mp4", "in": 6, "out": 8}]
json.dump({"size": [270, 480], "clips": clips, "audio": [{"src": "music.mp3", "duck": True, "loop": True}]}, open("t.json", "w"))
bad = 0
def ok(what, good):
    global bad; bad |= not good; print("ok  " if good else "BAD ", what)
def sound(cache, *more):
    r = subprocess.run([scar, "render", "t.json", "o.mp4", *more], capture_output=True, text=True, env={**os.environ, "SCAR_CACHE": cache})
    if r.returncode: sys.exit(r.stderr)
    return subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", "o.mp4", "-map", "0:a", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
def kept(cache): return [f for f in glob.glob(cache + "/*.part") if open(f, "rb").read(8) == (1).to_bytes(8, "little")]
def spoil(how):
    for f in kept("c"): how(f)
def flip(f):
    b = bytearray(open(f, "rb").read()); b[len(b) // 2] ^= 1; open(f, "wb").write(b)

want = sound("c", "--no-cache"); ok("--no-cache keeps nothing", not os.path.exists("c"))
ok("the first time", sound("c") == want and len(kept("c")) == 3)
was = {f: os.stat(f).st_mtime_ns for f in kept("c")}
ok("the second time, from the cache", sound("c") == want and all(os.stat(f).st_mtime_ns > t for f, t in was.items()) and len(kept("c")) == 3)
spoil(flip); ok("one bit is wrong", sound("c") == want and len(kept("c")) == 3)
spoil(lambda f: os.truncate(f, 60)); ok("cut short", sound("c") == want and len(kept("c")) == 3)
spoil(lambda f: os.truncate(f, 0)); ok("empty", sound("c") == want)
s = os.stat("a.mp4"); subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", "a.mp4", "-af", "volume=0", "-c:v", "copy", "n.mp4"], check=True)
shutil.copyfile("n.mp4", "a.mp4"); os.utime("a.mp4", ns=(s.st_atime_ns, s.st_mtime_ns))
quiet = sound("c", "--no-cache"); ok("another recording with the same name and date", quiet != want and sound("c") == quiet)
os.mkdir("shut", 0o500); ok("a folder nobody may write to", sound("shut") == quiet and not os.listdir("shut"))
open("file", "w").close(); ok("a file where the folder should be", sound("file") == quiet)
three = [subprocess.Popen([scar, "render", "t.json", f"p{i}.mp4"], env={**os.environ, "SCAR_CACHE": "c3"}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for i in range(3)]
ok("three renders at once", all([p.wait() == 0 for p in three]) and len(kept("c3")) == 3)
ok("nothing is left behind", all(f.endswith(".part") for f in os.listdir("c") + os.listdir("c3")))
os.chdir(folder); os.chmod(room + "/shut", 0o700); shutil.rmtree(room)
sys.exit(bad)

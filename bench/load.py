#!/usr/bin/env python3
"""load.py FOLDER NAME=PROGRAM[:OPTIONS] ...: does the computer stay usable while Blotion renders?

PROGRAM is the edit program (edit.main, built), FOLDER has the footage of edit/prove/footage.sh and its minute.json. CASES picks from: feel, four,
hog, killed, cache. CPUS=0-7 keeps everything on those cores. FREE=4700 first takes memory until only so many MB are free. Linux, as yourself.

feel    one render, while a small task wakes up every 5 ms and another does short work on one core
four    four renders at once
hog     a program that takes 2 GB in the middle of a render, and gives them back
killed  three renders at once, one of them killed with SIGKILL
cache   a render beside others fills the cache, and one alone afterwards finds everything
"""
import json, mmap, os, shutil, signal, statistics as st, subprocess, sys, tempfile, threading, time

folder, sides = os.path.abspath(sys.argv[1]), [a.split("=", 1) for a in sys.argv[2:]]
cases = os.environ.get("CASES", "feel,four,hog,killed,cache").split(","); d = tempfile.mkdtemp(prefix="blotion-load-", dir=os.environ.get("TMPDIR", "/tmp"))
if os.environ.get("CPUS"): a, b = os.environ["CPUS"].split("-"); os.sched_setaffinity(0, range(int(a), int(b) + 1))
def info(k): return next(int(l.split()[1]) for l in open("/proc/meminfo") if l.startswith(k + ":")) / 1000
def steal(): return int(open("/proc/stat").readline().split()[8]) / 100
def killed(): return next(int(l.split()[1]) for l in open("/proc/vmstat") if l.startswith("oom_kill "))
HOLD = "import mmap,sys\nm=mmap.mmap(-1,int(sys.argv[1])*1000000)\nm.write(b'x'*len(m)) if len(m)<3e8 else [m.write(b'x'*100000000) for _ in range(len(m)//100000000)]\nprint('ok',flush=True)\nsys.stdin.read()"
def hold(mb): p = subprocess.Popen([sys.executable, "-c", HOLD, str(int(mb))], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); p.stdout.readline(); return p
def begin(side, name, *more, cache=None):
    prog, _, o = side.partition(":")
    return subprocess.Popen([prog, "render", folder + "/" + os.environ.get("FILM", "minute.json"), f"{d}/{name}.mp4", "--json", *(o.split()), *more], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=folder, env=dict(os.environ, BLOTION_CACHE=cache or f"{d}/cache-{name}"))
def frames(name): r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", f"{d}/{name}.mp4"], capture_output=True, text=True).stdout.strip(); return int(r or 0)
class Watch:
    """The least memory left, looked at 50 times a second."""
    def __enter__(s): s.low, s.line, s.stop, s.kills, s.t = 1e9, [], threading.Event(), killed(), time.time(); s.th = threading.Thread(target=s.run); s.th.start(); return s
    def run(s):
        while not s.stop.wait(0.02): m = info("MemAvailable"); s.low = min(s.low, m); s.line.append((time.time() - s.t, m))
    def __exit__(s, *_): s.stop.set(); s.th.join(); s.took = time.time() - s.t; s.kills = killed() - s.kills
    def over_time(s): n = max(1, len(s.line) // 12); return " ".join(f"{m / 1000:.1f}" for _, m in s.line[::n])
FEEL = """import time,sys
late=[];work=[];n=0
end=time.time()+float(sys.argv[1])
while time.time()<end:
    t=time.perf_counter();time.sleep(.005);late.append((time.perf_counter()-t-.005)*1000);n+=1
    if n%20==0:
        t=time.perf_counter();x=0
        for i in range(120000):x+=i*i
        work.append((time.perf_counter()-t)*1000)
late.sort();work.sort()
print(*('%.2f'%v for v in (late[len(late)//2],late[len(late)*99//100],late[-1],work[len(work)//2],work[len(work)*95//100],work[-1])))"""
def feel(seconds): return subprocess.Popen([sys.executable, "-c", FEEL, str(seconds)], stdout=subprocess.PIPE, text=True, start_new_session=True)
def told(p): o, e = p.communicate(); a = json.loads(o) if o.strip().startswith("{") else {}; return p.returncode, a, [l for l in e.splitlines() if "waiting" in l or "going on" in l or "memory" in l]
taken = hold(info("MemAvailable") - float(os.environ["FREE"])) if os.environ.get("FREE") else None
print(f"{len(os.sched_getaffinity(0))} cores, {info('MemTotal') / 1000:.1f} GB of memory, {info('MemAvailable') / 1000:.1f} GB free", flush=True)
if "feel" in cases:
    print("feel, idle: wakes up late by {} ms in the middle, {} in the worst of 100, {} at most; work takes {} ms, {} in the worst of 20, {} at most".format(*feel(5).communicate()[0].split()), flush=True)
    for turn in range(int(os.environ.get("TURNS", 2))):
        for n, s in sides:
            p = begin(s, "f"); time.sleep(1.5); a = steal(); q = feel(float(os.environ.get("FEEL", 4))); v = q.communicate()[0].split(); lost = steal() - a; r, a, _ = told(p); shutil.rmtree(d + "/cache-f", ignore_errors=True)
            print("feel, {}: late by {} ms, {}, {}; work {} ms, {}, {}".format(n, *v) + ("" if r == 0 else f" and the render FAILED ({r})") + f"  (the host took {lost:.1f} s of processor time)", flush=True)
for case in ("four", "hog", "killed"):
    if case not in cases: continue
    for n, s in sides:
        many = {"four": 4, "hog": 1, "killed": 3}[case]
        with Watch() as w:
            p = []
            for i in range(many): p.append(begin(s, f"{case}{i}")); time.sleep(0.1)
            if case == "hog": time.sleep(2); h = hold(2000); time.sleep(3); h.communicate()
            if case == "killed": time.sleep(2); p[0].kill()
            got = [told(q) for q in p]
        ok = [r == 0 and frames(f"{case}{i}") == a.get("frames", -1) for i, (r, a, _) in enumerate(got)]
        print(f"{case}, {n}: {sum(ok)} of {many} finished in {w.took:.1f} s, {w.kills} processes killed for memory, {w.low / 1000:.2f} GB left at least; GB left over time: {w.over_time()}", flush=True)
        for i, (r, a, e) in enumerate(got):
            for l in e: print(f"   render {i + 1}: {l[:160]}", flush=True)
        for i in range(many): shutil.rmtree(f"{d}/cache-{case}{i}", ignore_errors=True)
if "cache" in cases:
    for n, s in sides:
        others = [begin(s, f"x{i}") for i in range(2)]; time.sleep(0.3); _, a, _ = told(begin(s, "one", cache=d + "/shared")); [told(o) for o in others]; _, b, _ = told(begin(s, "two", cache=d + "/shared"))
        print(f"cache, {n}: beside others {a.get('rendered')} drawn, alone afterwards {b.get('rendered')} drawn and {b.get('reused')} reused", flush=True); shutil.rmtree(d + "/shared", ignore_errors=True)
if taken: taken.communicate()
shutil.rmtree(d)

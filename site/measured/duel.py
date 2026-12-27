#!/usr/bin/env python3
"""duel.py ROUNDS: the benchmark in bench/duel again, with wall-clock time only, for machines where control groups can't be written, such as Google Colab.

Same scenes, commands and checks as bench/duel/duel.py, which this file imports. Run bench/duel/prepare.sh first.
Instead of the long tuning, Remotion gets four setups in every round, and the page compares with the fastest of them for each scene."""
import json, os, random, subprocess, sys, time
root = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")); sys.path.insert(0, root + "/bench/duel")
import duel
n = os.cpu_count(); f = duel.out + "/videos/now.mp4"; os.makedirs(os.path.dirname(f), exist_ok=True); log = open(duel.out + "/wall.jsonl", "a")
SETUPS = {"remotion": {}, f"remotion, {n} pages": {"concurrency": n}, f"remotion, {n} pages and processes": {"concurrency": n, "multi": True}, f"remotion, {n} pages, offthread": {"concurrency": n, "tag": "offthread"}}
for i in range(int(sys.argv[1])):
    jobs = [(s, "scar", None) for s in duel.scenes] + [(s, k, v) for s in duel.scenes for k, v in SETUPS.items() if "tag" not in v or s in duel.VIDEO]; random.shuffle(jobs)
    for s, side, k in jobs:
        if os.path.exists(f): os.remove(f)
        cmd, cwd = duel.blotion(s, f) if k is None else duel.remotion(s, f, k)
        subprocess.run(["sync"]); time.sleep(0.7); a = time.monotonic(); p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=1800); t = time.monotonic() - a
        ok = p.returncode == 0 and duel.frames(f).split(",")[-1] == str(duel.SCENES[s])
        r = {"round": i, "scene": s, "side": side, "seconds": round(t, 3), "ok": ok, "load": os.getloadavg()[0], "at": round(time.time()), "said": "" if ok else (p.stdout + p.stderr)[-300:]}
        log.write(json.dumps(r) + "\n"); log.flush(); print(r, flush=True)

#!/usr/bin/env python3
"""duel.py ROUNDS: the benchmark in bench/duel again, with wall-clock time only, for machines where control groups can't be written, such as Google Colab.

Same scenes, commands and checks as bench/duel/duel.py, which this file imports. Run bench/duel/prepare.sh first. SCENES=mix,slides picks some.
Instead of the long tuning, Remotion gets up to four setups, and the page compares with the fastest of them for each scene.
It always takes the pair of scene and setup with the fewest runs, at random when several have as few, so it can be stopped and started again."""
import collections, json, os, random, subprocess, sys, time
root = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")); sys.path.insert(0, root + "/bench/duel")
import duel
n = os.cpu_count(); f = duel.out + "/videos/now.mp4"; os.makedirs(os.path.dirname(f), exist_ok=True); path = duel.out + "/wall.jsonl"
SETUPS = {"scar": None, "remotion": {}, f"remotion, {n} pages": {"concurrency": n}, f"remotion, {n} pages and processes": {"concurrency": n, "multi": True}, f"remotion, {n} pages, offthread": {"concurrency": n, "tag": "offthread"}}
todo = [(s, k) for s in duel.scenes for k, v in SETUPS.items() if not v or "tag" not in v or s in duel.VIDEO]
runs = collections.Counter((r["scene"], r["side"]) for r in map(json.loads, open(path))) if os.path.exists(path) else collections.Counter()
while min(runs[j] for j in todo) < int(sys.argv[1]):
    s, side = random.choice([j for j in todo if runs[j] == min(runs[x] for x in todo)]); k = SETUPS[side]
    if os.path.exists(f): os.remove(f)
    cmd, cwd = duel.blotion(s, f) if k is None else duel.remotion(s, f, k)
    subprocess.run(["sync"]); time.sleep(0.7); a = time.monotonic(); p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=1800); t = time.monotonic() - a
    ok = p.returncode == 0 and duel.frames(f).split(",")[-1] == str(duel.SCENES[s])
    r = {"scene": s, "side": side, "seconds": round(t, 3), "ok": ok, "at": round(time.time()), "said": "" if ok else (p.stdout + p.stderr)[-300:]}
    open(path, "a").write(json.dumps(r) + "\n"); print(r, flush=True); runs[s, side] += 1

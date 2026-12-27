#!/usr/bin/env python3
"""duel.py ROUNDS: the benchmark in bench/duel again, with wall-clock time only, for machines where control groups can't be written, such as Google Colab.

Same scenes, commands and checks as bench/duel/duel.py, which this file imports. Run bench/duel/prepare.sh first. SCENES=mix,slides picks some.
Instead of the long tuning, every scene is rendered once with each of up to four Remotion setups. The fastest one then meets Scar in ROUNDS rounds.
It always takes the pair with the fewest runs, at random when several have as few, so it can be stopped and started again.

colab.jsonl holds the runs of 27 December 2026. `machine` says which of two Colab machines a run is from, both with two processors of an Intel Xeon at 2.20 GHz.
Three runs have `excluded` with the reason, and don't count. The file is in the order of time, and MACHINE=A names the machine for new runs."""
import collections, json, os, random, statistics, subprocess, sys, time
root = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")); sys.path.insert(0, root + "/bench/duel")
import duel
n = os.cpu_count(); f = duel.out + "/videos/now.mp4"; os.makedirs(os.path.dirname(f), exist_ok=True); path = duel.out + "/wall.jsonl"
SETUPS = {"scar": None, "remotion": {}, f"remotion, {n} pages": {"concurrency": n}, f"remotion, {n} pages and processes": {"concurrency": n, "multi": True}, f"remotion, {n} pages, offthread": {"concurrency": n, "tag": "offthread"}}
todo = [(s, k) for s in duel.scenes for k, v in SETUPS.items() if not v or "tag" not in v or s in duel.VIDEO]
took = collections.defaultdict(list)
if os.path.exists(path):
    for r in map(json.loads, open(path)):
        if not r.get("excluded"): took[r["scene"], r["side"]].append(r["seconds"] if r["ok"] else 1e9)
def left():
    once = [j for j in todo if not took[j]]
    if once: return once
    best = {s: min((k for t, k in todo if t == s and k != "scar"), key=lambda k: statistics.median(took[s, k])) for s in duel.scenes}
    pairs = [j for s in duel.scenes for j in ((s, "scar"), (s, best[s]))]; few = min(len(took[j]) for j in pairs)
    return [j for j in pairs if len(took[j]) == few] if few < int(sys.argv[1]) else []
while left():
    s, side = random.choice(left()); k = SETUPS[side]
    if os.path.exists(f): os.remove(f)
    cmd, cwd = duel.blotion(s, f) if k is None else duel.remotion(s, f, k)
    subprocess.run(["sync"]); time.sleep(0.7); a = time.monotonic(); p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=1800); t = time.monotonic() - a
    ok = p.returncode == 0 and duel.frames(f).split(",")[-1] == str(duel.SCENES[s])
    r = {"scene": s, "side": side, "seconds": round(t, 3), "ok": ok, "at": round(time.time()), "said": "" if ok else (p.stdout + p.stderr)[-300:], "machine": os.environ.get("MACHINE", "")}
    open(path, "a").write(json.dumps(r) + "\n"); print(r, flush=True); took[s, side].append(r["seconds"] if ok else 1e9)

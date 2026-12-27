#!/usr/bin/env python3
"""speed.py FOLDER [TURNS]: how long the steps of an edit take, middle value and range. FOLDER is what run.sh filled, with minute.json in it.

The first render starts with an empty cache each turn, and the edits after it use that cache. Run it on a machine with nothing else to do.
"""
import json, os, shutil, statistics as st, subprocess, sys, tempfile, time

scar = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scar")
os.chdir(sys.argv[1]); turns, took = int(sys.argv[2]) if len(sys.argv) > 2 else 5, {}

def step(name, *words, cache):
    begun = time.time()
    r = subprocess.run([scar, *words, "--json"], capture_output=True, text=True, env={**os.environ, "SCAR_CACHE": cache})
    if r.returncode: raise SystemExit(r.stderr)
    took.setdefault(name, []).append(time.time() - begun)

whole = json.load(open("minute.json"))
for i in range(turns):
    d = tempfile.mkdtemp(prefix="scar-speed-"); c, out = d + "/cache", d + "/out.mp4"
    step("check", "check", "minute.json", cache=c)
    step("still", "still", "minute.json", "4.5", d + "/s.png", cache=c)
    step("draft", "render", "minute.json", out, "--draft", cache=d + "/drafts")
    step("render without a cache", "render", "minute.json", out, "--no-cache", cache=c)
    step("first render", "render", "minute.json", out, cache=c)
    step("the same again", "render", "minute.json", out, cache=c)
    for l in whole["layers"]:
        if l["type"] == "text": l["text"] = f"Title {i}"
    json.dump(whole, open("speed.json", "w"))
    step("after another title", "render", "speed.json", out, cache=c)
    shutil.rmtree(d)
for k, v in took.items(): print(f"{k}: {st.median(v):.2f} s ({min(v):.2f} to {max(v):.2f})")

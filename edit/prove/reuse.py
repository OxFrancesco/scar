#!/usr/bin/env python3
"""reuse.py BLOTION FOLDER: how many frames have to be drawn again after one clip is taken out, trimmed, moved or split, with captions and without.

Runs on two timelines: a small one cut tightly out of one recording, and minute.json with captions that belong to the recording. An edit in one
place may only cost the frames near it, so each has a limit."""
import copy, json, os, subprocess, sys, tempfile

blotion, folder = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
os.chdir(folder)
env = dict(os.environ, BLOTION_CACHE=tempfile.mkdtemp(prefix="reuse-", dir=folder))
def render(t):
    json.dump(t, open("reuse.json", "w"))
    o = subprocess.run([blotion, "render", "reuse.json", "reuse.mp4", "--draft", "--json"], capture_output=True, text=True, env=env)
    if o.returncode: sys.exit(o.stderr)
    a = json.loads(o.stdout); return a["rendered"], a["frames"]

words = "Every word here is said in its own half second so the caption that is lit can be read off the clock".split()
json.dump([{"text": " " + words[i % len(words)], "startMs": 440 * i, "endMs": 440 * i + 400} for i in range(27)], open("small-words.json", "w"))
clips, at = [], 0.2
for i, l in enumerate([1.3, 0.9, 1.7, 2.1, 0.6, 1.2, 1.9, 0.8]): clips.append({"id": f"c{i + 1}", "src": "a.mp4", "in": round(at, 2), "out": round(at + l, 2)}); at += l + 0.1
small = {"size": [960, 540], "fps": 30, "clips": clips, "layers": [{"id": "said", "type": "captions", "src": "small-words.json", "of": "a.mp4"}]}
minute = json.load(open("minute.json"))
for l in minute["layers"]:
    if l["id"] == "said": l["of"] = "a.mp4"
    if l["id"] == "inset": l.update(clip="c8", start=0, end=3)

def out(c): del c[2]
def trim(c): c[2]["out"] = round(c[2]["out"] - 0.25, 3)
def move(c): c.insert(5, c.pop(2))
def split(c): m = round((c[2]["in"] + c[2]["out"]) / 2, 1); c.insert(3, dict(c[2], id="new", **{"in": m})); c[2]["out"] = m
bad = 0
for name, t, limit in (("small", small, float(os.environ.get("SMALL", 100))), ("minute", minute, float(os.environ.get("MINUTE", 300)))):
    for captions in (True, False):
        base = copy.deepcopy(t)
        if not captions: base["layers"] = [l for l in base["layers"] if l["type"] != "captions"]
        render(base)
        for edit in (out, trim, move, split):
            e = copy.deepcopy(base); edit(e["clips"]); drawn, frames = render(e)
            over = drawn > limit; bad |= over
            print(f"{'BAD ' if over else 'ok  '} {name}, {'captions' if captions else 'no captions'}, {edit.__name__}: {drawn} of {frames} frames drawn again, {limit:.0f} at most")
sys.exit(bad)

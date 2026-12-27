#!/usr/bin/env python3
"""reuse.py BLOTION FOLDER: how many frames have to be drawn again after one clip is taken out, trimmed, moved or split, with captions and without.

Runs on three timelines: phrases cut out of one recording at its silences, a small one cut in mid-sentence, and minute.json with captions that belong to the recording. An edit in one
place may only cost the frames near it, so each has a limit."""
import copy, json, os, shutil, subprocess, sys, tempfile

blotion, folder = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
os.chdir(folder)
room = tempfile.mkdtemp(prefix="reuse-", dir=folder)
def render(t, cache):
    json.dump(t, open("reuse.json", "w"))
    o = subprocess.run([blotion, "render", "reuse.json", "reuse.mp4", "--draft", "--json"], capture_output=True, text=True, env=dict(os.environ, BLOTION_CACHE=cache))
    if o.returncode: sys.exit(o.stderr)
    a = json.loads(o.stdout); return a["rendered"], a["frames"]

words = "Every word here is said in its own half second so the caption that is lit can be read off the clock".split()
json.dump([{"text": " " + words[i % len(words)], "startMs": 440 * i, "endMs": 440 * i + 400} for i in range(27)], open("small-words.json", "w"))
clips, at = [], 0.2
for i, l in enumerate([1.3, 0.9, 1.7, 2.1, 0.6, 1.2, 1.9, 0.8]): clips.append({"id": f"c{i + 1}", "src": "a.mp4", "in": round(at, 2), "out": round(at + l, 2)}); at += l + 0.1
small = {"size": [960, 540], "fps": 30, "clips": clips, "layers": [{"id": "said", "type": "captions", "src": "small-words.json", "of": "a.mp4"}]}
# Phrases with a breath of 0.6 s between them, and a clip for each, as `new --tight` makes them.
said, clips, at = [], [], 0.3
for i, phrase in enumerate(["So", "today I want to show you", "how we cut a video", "without opening", "an editor at all.", "It starts with", "the recording", "and one file", "that says what stays."]):
    begin = at
    for w in phrase.split(): said.append({"text": " " + w, "startMs": round(at * 1000), "endMs": round(at * 1000 + 180)}); at = round(at + 0.21, 3)
    clips.append({"id": f"p{i + 1}", "src": "a.mp4", "in": round(begin - 0.12, 3), "out": round(at + 0.1, 3)}); at = round(at + 0.6, 3)
json.dump(said, open("tight-words.json", "w"))
tight = {"size": [1080, 1920], "fps": 30, "clips": clips, "layers": [{"id": "said", "type": "captions", "src": "tight-words.json", "of": "a.mp4", "active": "#ffd400", "outline": 8, "size": 84}]}
minute = json.load(open("minute.json"))
for l in minute["layers"]:
    if l["id"] == "said": l["of"] = "a.mp4"
    if l["id"] == "inset": l.update(clip="c8", start=0, end=3)

# The clip at place `k`, which has words in both.
def out(c, k): del c[k]
def trim(c, k): c[k]["out"] = round(c[k]["out"] - 0.25, 3)
def move(c, k): c.insert(k + 3, c.pop(k))
def split(c, k): m = round((c[k]["in"] + c[k]["out"]) / 2, 1); c.insert(k + 1, dict(c[k], id="new", **{"in": m})); c[k]["out"] = m
def put(c, k): c.insert(k, {"id": "new", "src": "b.mp4", "in": 5, "out": 6})
bad = 0
# Lines of the small one run across most of its cuts, so there an edit also changes the clips beside it.
# For each timeline: the most frames an edit may cost, and how many of them captions may add to what the pictures cost alone.
for name, t, k, most, extra in (("tight", tight, 3, 140, 5), ("small", small, 2, 260, 160), ("minute", minute, 5, 60, 5)):
    bare = copy.deepcopy(t); bare["layers"] = [l for l in bare["layers"] if l["type"] != "captions"]
    drawn = {}
    for kind, base in (("with", t), ("without", bare)):
        first = os.path.join(room, name + kind); render(base, first)
        for edit in (out, trim, move, split, put):
            e = copy.deepcopy(base); edit(e["clips"], k); mine = os.path.join(room, "one"); shutil.copytree(first, mine); drawn[kind, edit], frames = render(e, mine); shutil.rmtree(mine)
    for edit in (out, trim, move, split, put):
        a, b = drawn["with", edit], drawn["without", edit]
        over = a > most or a - b > extra; bad |= over
        print(f"{'BAD ' if over else 'ok  '} {name}, {edit.__name__}: {a} of about {frames} frames drawn again, {b} without captions. At most {most}, and {extra} for captions")
shutil.rmtree(room)
for f in ("reuse.json", "reuse.mp4", "small-words.json", "tight-words.json"): os.remove(f)
sys.exit(bad)

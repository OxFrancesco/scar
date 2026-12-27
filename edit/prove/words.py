#!/usr/bin/env python3
# words.py SCAR DIR: proves editing by the words. Makes a talk in DIR whose words are tones, each at a pitch of its own, so the finished sound tells which
# words are in it, for how long, and when. Gaps are as tight as in real speech, a room hums below, and the transcript ends words too early, as real ones do.
import json, os, subprocess, sys, wave
import numpy as np

scar, d = os.path.abspath(sys.argv[1]), sys.argv[2]
os.chdir(d)
RATE, bad = 48000, 0
def ok(what, good, more=""):
    global bad
    bad += not good
    print(f"{'ok  ' if good else 'BAD '} {what}{': ' + more if more else ''}")
def run(*a, fails=False):
    r = subprocess.run([scar, *a, "--json"], capture_output=True, text=True)
    o = json.loads(r.stdout or "{}")
    if (r.returncode != 0) != fails: print(r.stderr); raise SystemExit(f"scar {' '.join(a)} gave {r.returncode}")
    return o
def read(p): return open(p).read()

# ---- the talk
text = ("So um this is how we cut a video . You know the words are the video now . I want to I want to show you one thing . "
        "First you strike a word and it is gone . First you strike a word and then it is gone for good . And uh that is all there is to it . "
        "Now we move this part to the front . It stays whole and in sync . Thanks for watching and see you soon .").replace(" .", ".").split()
rng = np.random.default_rng(5)
t, said, true = 0.6, [], []
for i, w in enumerate(text):
    long = 0.11 + 0.035 * len(w)
    true.append((t, t + long, 400 + 28 * i))
    said.append({"text": w, "start": round(t, 3), "end": round(t + long - rng.choice([0, 0.02, 0.05]), 3), "type": "word"})
    t += long + (rng.uniform(0.75, 1.1) if w.endswith(".") else rng.choice([0.03, 0.05, 0.08, 0.2]))
SECONDS = int(t) + 2
x = rng.normal(0, 0.0012, SECONDS * RATE)
def pitch(f, n): return np.sin(2 * np.pi * f * np.arange(n) / RATE)
for a, b, f in true:
    n = int((b - a) * RATE); e = np.minimum(1, np.minimum(np.arange(n), n - np.arange(n)) / (0.006 * RATE))
    x[int(a * RATE):int(a * RATE) + n] += 0.35 * e * pitch(f, n)
with wave.open("said.wav", "wb") as o: o.setnchannels(1); o.setsampwidth(2); o.setframerate(RATE); o.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
json.dump({"words": said}, open("said.json", "w"))
squares = ",".join(["drawbox=x=0:y=0:w=640:h=40:color=black:t=fill"] + [f"drawbox=x={k * 40}:y=0:w=40:h=40:color=white:t=fill:enable='gt(mod(floor(n/{1 << k})\\,2)\\,0)'" for k in range(12)])
subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=640x360:r=30:d={SECONDS}", "-i", "said.wav", "-vf", squares, "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "said.mp4"], check=True)
first = {"size": [640, 360], "fps": 30,
         "clips": [{"id": "talk", "src": "said.mp4", "in": 0.2, "out": SECONDS - 1, "fadeOut": 0.3}, {"id": "end", "duration": 1, "color": "#203040", "transition": "fade"}],
         "layers": [{"id": "said", "type": "captions", "src": "said.json", "of": "said.mp4"},
                    {"id": "note", "type": "text", "text": "Strike", "clip": "talk", "start": round(true[21][0] - 0.2, 3), "end": round(true[24][1] - 0.2, 3), "at": "top"}]}
json.dump(first, open("talk.json", "w"))
run("set", "talk.json", "fps", "30")
start = read("talk.json")

# ---- what a finished video holds
def sound(p):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", p, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f4")
def heard(s, i, a, b):
    """How long word i sounds between two seconds, and when it begins."""
    f = true[i][2]; hop = 96; win = 1200
    lo, hi = max(int(a * RATE), 0), min(int(b * RATE), len(s))
    seg = s[lo:hi]
    if len(seg) < win + hop: return 0, -1
    k = np.arange(len(seg)); base = seg * np.exp(-2j * np.pi * f * (k + lo) / RATE)
    c = np.concatenate([[0], np.cumsum(base)]); amp = 2 * np.abs(c[win::hop] - c[:-win:hop]) / win
    on = np.nonzero(amp > 0.175)[0]
    return (0, -1) if len(on) == 0 else ((on[-1] - on[0]) * hop / RATE, (lo + on[0] * hop + win / 2) / RATE)
def check_video(name, speed=1.0):
    """Renders and compares with what `scar words` promises: every kept word whole and on time, no struck one, pictures at the moments of the sound."""
    run("render", f"{name}.json", f"{name}.mp4", "--no-cache")
    s, w = sound(f"{name}.mp4"), run("words", f"{name}.json", "--each")["words"]
    short, late, ghosts, over = 0, 0, 0, None
    slack = 0.012 if speed == 1 else 0.03  # speeding up without a higher pitch blurs the edges
    kept = [q for q in w if q["start"] is not None]
    for q in kept:
        i = q["word"]; a, b, _ = true[i]
        long, at = heard(s, i, q["start"] - 0.25, q["start"] + (b - a) / speed + 0.25)
        if (b - a) / speed - long > slack or abs(at - q['start']) > 0.022: print(f"     {text[i]} ({i}): {long * 1000:.0f} of {(b - a) / speed * 1000:.0f} ms, at {at:.3f} and not {q['start']:.3f}")
        short = max(short, (b - a) / speed - long); late = max(late, abs(at - q["start"]))
    for i in {q["word"] for q in w} - {q["word"] for q in kept}:
        long, at = heard(s, i, 0, len(s) / RATE)
        if long > ghosts: ghosts, over = long, text[i]
    ok(f"{name}: {len(kept)} words whole", short < slack, f"the most that's missing of one is {short * 1000:.0f} ms")
    ok(f"{name}: on time", late < (0.022 if speed == 1 else 0.035), f"at most {late * 1000:.0f} ms off")
    ok(f"{name}: nothing left of {len(w) - len(kept)} struck ones", ghosts < 0.02, f"{ghosts * 1000:.0f} ms of {over}" if over else "")
    # The squares tell which frame of the recording is on screen while a word is said.
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", f"{name}.mp4", "-vf", "format=gray", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    pics = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 360, 640)
    off = 0
    for q in kept:
        mid = (q["start"] + q["end"]) / 2; n = int(mid * 30)
        want = (true[q["word"]][0] + (mid - q["start"]) * speed) * 30
        got = sum(1 << k for k in range(12) if pics[n][20, k * 40 + 20] > 128)
        off = max(off, abs(got + 0.5 - want) / 30)
    ok(f"{name}: picture and sound together", off < 0.034, f"at most {off * 1000:.0f} ms apart")
    clicks = np.abs(np.diff(s)).max()
    ok(f"{name}: no clicks", clicks < 0.16, f"largest step {clicks:.3f}")

E = "talk.json"
index = lambda *w: next(i for i in range(len(text)) if [x.strip(".").lower() for x in text[i:i + len(w)]] == list(w))

# ---- finding
found = run("words", E)["found"]
has = lambda kind, i: any(f["kind"] == kind and f["first"] <= i <= f["last"] for f in found)
ok("finds um and uh", has("filler", index("um")) and has("filler", index("uh")))
ok("finds words said twice", has("doubled", index("i", "want")))
ok("finds a line said again", has("take", index("first")))
ok("changes nothing", read(E) == start)

# ---- striking and bringing back
check_video("talk")
r = run("strike", E, "um", str(index("uh")), "I want to", fails=True)
ok("words said twice have to be told apart", "said 2 times" in r["errors"][0]["message"] and read(E) == start, r["errors"][0]["message"])
um, uh, want, line = index("um"), index("uh"), index("i", "want"), index("first")
run("strike", E, "um", str(uh), f"{want}-{want + 2}")
some = read(E)
run("strike", E, "First … it is gone.", fails=True)
run("strike", E, f"{line}-{line + 8}")
clips = json.loads(read(E))["clips"]
ok("one clip, four struck parts", len(clips) == 2 and len(clips[0]["struck"]) == 4)
check_video("talk")
def on_its_words():
    n = next(l for l in run("check", E)["layers"] if l["id"] == "note"); w = {q["word"]: q for q in run("words", E, "--each")["words"]}
    return abs(n["start"] - w[21]["start"]) < 0.04 and abs(n["end"] - w[24]["end"]) < 0.08
ok("what hangs on a clip stays at its words", on_its_words())
run("restore", E, f"{line}-{line + 8}")
ok("bringing a line back leaves the rest as it was", read(E) == some)
run("restore", E, "um", str(uh), f"{want}-{want + 2}")
ok("bringing all back gives the same file", read(E) == start)
r = run("strike", E, "--pauses", "0.7"); cut = [w for w in r["words"] if "pause" in w]
lines = run("words", E)["lines"]
ok("long pauses get short, all at once", len(cut) >= 8 and all(l["left"] < 0.5 for l in lines), f"{len(cut)} of them, at most {max(l['left'] for l in lines):.2f} s left")
check_video("talk")
run("restore", E, cut[1]["pause"]); run("strike", E, cut[1]["pause"]); run("restore", E, "--pauses", "0.7"); ok("and come back", read(E) == start)
run("strike", E, "3/4", fails=True); run("strike", E, "8/10", fails=True)
for order in range(6):
    n = len(text); spans = []
    r2 = np.random.default_rng(order)
    states = [read(E)]
    for _ in range(5):
        a = int(r2.integers(0, n)); b = min(n - 1, a + int(r2.integers(0, 6)))
        w = {q["word"] for q in run("words", E, "--each")["words"] if q["start"] is not None}
        if any(i not in w for i in range(a, b + 1)) or len(w) < 12: continue
        run("strike", E, f"{a}-{b}"); spans.append((a, b)); states.append(read(E))
    if order == 0: check_video("talk")
    good = True
    for a, b in reversed(spans): run("restore", E, f"{a}-{b}"); states.pop(); good &= read(E) == states[-1]
    # And in another order.
    for a, b in spans: run("strike", E, f"{a}-{b}")
    for k in r2.permutation(len(spans)): run("restore", E, f"{spans[k][0]}-{spans[k][1]}")
    ok(f"round {order + 1}: {len(spans)} strikes back, one by one and in any order", good and read(E) == start)
run("strike", E, f"0-{len(text) - 1}")
ok("a clip can be struck whole", run("check", E)["clips"][0]["start"] is None)
run("restore", E, f"0-{len(text) - 1}"); ok("and brought back", read(E) == start)

# ---- a trimmed clip gets longer again
r = run("strike", E, "71-77"); ok("says when a transition now runs over a word", any("runs over" in w["message"] for w in r["warnings"]))
run("restore", E, "71-77"); run("set", E, "end.transition", "null", "talk.fadeOut", "null", "talk.in", str(round(true[10][0] - 0.05, 3)), "note.start", str(round(true[21][0] - true[10][0] + 0.05, 3)), "note.end", str(round(true[24][1] - true[10][0] + 0.05, 3)), "talk.out", str(true[40][1] + 0.05))
run("restore", E, "50-52"); w = {q["word"] for q in run("words", E, "--each")["words"] if q["start"] is not None}
ok("words beyond a clip's end come back without those between", w == set(range(10, 41)) | {50, 51, 52})
run("restore", E, "4-9"); w = {q["word"] for q in run("words", E, "--each")["words"] if q["start"] is not None}
ok("and before its start", w == set(range(4, 41)) | {50, 51, 52})
ok("and what hangs on it stays at its words", on_its_words())
check_video("talk")
open(E, "w").write(start)
run("set", E, "talk.speed", "1.25"); run("strike", E, "um", str(uh), f"{want}-{want + 2}", f"{line}-{line + 8}"); check_video("talk", 1.25)
open(E, "w").write(start)

# ---- moving
now = index("now", "we")
run("strike", E, "um")
run("move", E, "Now … front", "--before", "0")
order = [q["word"] for q in run("words", E, "--each")["words"]]
ok("a sentence moves to the front", order == list(range(now, now + 8)) + list(range(0, now)) + list(range(now + 8, len(text))))
check_video("talk")
run("move", E, "0", "--before", "0", fails=True)
run("split", E, "9.1"); run("strike", E, f"{now}-{now + 3}"); check_video("talk")
ok("no file is left behind", not [f for f in os.listdir(".") if f.startswith(".said")])
print("the words hold" if not bad else f"{bad} of these are wrong")
sys.exit(1 if bad else 0)

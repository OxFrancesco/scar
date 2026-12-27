#!/usr/bin/env python3
"""measure.py TIMELINE VIDEO: reads the frame numbers and the beeps of footage.sh back out of a finished video and compares them with the timeline.

Works on timelines whose clips fill the frame, with hard cuts. Prints the worst distance for pictures and sound, and any step where clips join."""
import json, os, subprocess, sys
import numpy as np

line, video = sys.argv[1:3]
t = json.load(open(line)); base = os.path.dirname(line)
def probe(p):
    s = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-of", "json", p]))["streams"]
    v = next(x for x in s if x["codec_type"] == "video"); a, b = map(int, v["avg_frame_rate"].split("/"))
    # How much later the pictures begin than the sound.
    lag = max(0, float(v.get("start_time", 0)) - min([float(x.get("start_time", 0)) for x in s if x["codec_type"] == "audio"] or [9e9]))
    return v["width"], v["height"], a / b, any(x["codec_type"] == "audio" for x in s), lag
w, h, fps, _, _ = probe(video)
raw = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout, np.uint8).reshape(-1, h, w)
sound = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32)

clips, at = [], 0.0
for c in t["clips"]:
    p = os.path.join(base, c["src"]); _, _, rate, has, lag = probe(p); speed = c.get("speed", 1)
    long = (c["out"] - c["in"]) / speed
    first = int(np.floor(at * fps + .5))  # a clip begins on the nearest frame, picture and sound together
    clips.append(dict(c, at=first / fps, long=long, rate=rate, speed=speed, first=first, has=has, lag=lag)); at += long
end = int(np.floor(at * fps + .5))
print(f"{len(raw)} frames, {end} expected")

s = w // 24  # one square
def number(f): return sum(1 << k for k in range(12) if f[s // 4:s * 3 // 4, k * s + s // 4:k * s + s * 3 // 4].mean() > 128)
off, wrong, outside = [], 0, 0
for n, f in enumerate(raw):
    c = [c for c in clips if c["first"] <= n][-1]
    want = c["in"] + (n / fps - c["at"]) * c["speed"]; got = number(f)
    d = (got + .5) / c["rate"] - (want + .5 / fps)
    off.append(d)
    if abs(d) > .5 / c["rate"] + .5 / fps + .001: wrong += 1; print(f"  frame {n} ({n / fps:.3f} s, {c.get('id')}): shows {got}, second {got / c['rate']:.3f} of {c['src']}, wanted {want:.3f}")
    if got / c["rate"] >= c["out"] - 1e-6 or (got + 1) / c["rate"] <= c["in"] - 1e-6: outside += 1; print(f"  frame {n}: number {got} lies outside of {c['in']} to {c['out']}")
print(f"pictures: worst {max(map(abs, off)) * 1000:.1f} ms from the middle of the wanted moment, {wrong} wrong, {outside} from beyond a cut")

# Beeps: where each whole second of a clip should be heard, and where its tone really begins.
worst, heard, missing = 0, 0, 0
for c in clips:
    if not c["has"]: continue
    for sec in range(int(np.ceil(c["in"] + c["lag"])), int(np.floor(c["out"] + c["lag"] - .07 * c["speed"])) + 1):
        want = c["at"] + (sec - c["lag"] - c["in"]) / c["speed"]
        if want < .03 or want - c["at"] < .02: continue
        a = int((want - .05) * 48000); part = sound[a:a + 4800 + 2400]
        k = np.arange(480); tone = np.exp(-2j * np.pi * (500 + 50 * sec) * k / 48000)
        level = np.abs(np.convolve(part, tone[::-1], "valid")) / 240
        over = np.nonzero(level > level.max() / 2)[0]
        if level.max() < .15: missing += 1; print(f"  second {sec} of {c['src']} isn't heard at {want:.3f}"); continue
        d = (a + over[0] + 240) / 48000 - want; heard += 1; worst = max(worst, abs(d), key=abs)
print(f"sound: {heard} beeps, worst {worst * 1000:.1f} ms off, {missing} missing")
# A click is a jump from one sample to the next, far larger than the tones around it make.
for c in clips[1:]:
    j = int(c["first"] / fps * 48000); step = np.abs(np.diff(sound[j - 960:j + 960])); print(f"join at {c['first'] / fps:.3f} s: largest step {step.max():.4f}")

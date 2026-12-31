#!/usr/bin/env python3
"""desk.py SCAR DIR: proves the mixing desk on made sounds, each measured from the finished file: tracks (volume, pan, mute, solo), levels over time, fades with a
shape, the equaliser against its own curve, the compressor, the gate, the de-esser, the limiter's true peak, noise taken out, and pitch. Needs numpy and ffmpeg."""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
scar, d = os.path.abspath(sys.argv[1]), os.path.join(sys.argv[2], "desk"); os.makedirs(d, exist_ok=True); os.chdir(d)
R = 48000; rng = np.random.default_rng(7); bad = []
def save(name, x):
    x = np.atleast_2d(np.asarray(x, dtype=np.float32)); x = np.repeat(x, 2, 0) if x.shape[0] == 1 else x
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(R), "-ac", "2", "-i", "-", "-c:a", "pcm_f32le", name], input=x.T.tobytes(), check=True)
def load(name): return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", name, "-f", "f32le", "-ar", str(R), "-ac", "2", "-"], capture_output=True, check=True).stdout, dtype=np.float32).reshape(-1, 2).T.astype(float)
t = np.arange(4 * R) / R; tone = lambda hz, a=0.1: a * np.sin(2 * np.pi * hz * t)
save("one.wav", tone(1000)); save("two.wav", tone(3000)); noise = 0.05 * rng.standard_normal((2, 4 * R)); save("noise.wav", noise); save("steps.wav", tone(1000) * np.where(t < 1, 0.1, np.where(t < 2, 8, 0.1)))
hot = np.fft.irfft(np.fft.rfft(rng.standard_normal(4 * R) * 0.3) * (np.fft.rfftfreq(4 * R, 1 / R) < 20000)); hot *= .9 / np.max(np.abs(hot)); save("hot.wav", hot + 0)
hiss = 0.01 * rng.standard_normal((2, 8 * R)); t8 = np.arange(8 * R) / R; talk = 0.2 * np.sin(2 * np.pi * 220 * t8) * (np.sin(2 * np.pi * 0.5 * t8) > 0); save("fan.wav", hiss + talk); save("fanless.wav", talk)
def film(name, audio, tracks=(), long=4, **clip): return name, {"size": [64, 64], "fps": 30, "clips": [{"duration": long, "color": "#000", **clip}], "audio": audio, **({"tracks": list(tracks)} if tracks else {})}
A = lambda src="one.wav", **k: {"src": src, **k}
band = lambda type, freq, gain=0, **k: {"type": type, "freq": freq, "gain": gain, **k}
eq = [band("high-pass", 80, slope=24), band("low-shelf", 200, 6), band("bell", 1000, -9, q=2), band("bell", 3000, 5, q=0.7), band("high-shelf", 8000, -6), band("low-pass", 16000, slope=18)]
films = dict([
  film("plain", [A(track="A1"), A("two.wav", track="A2")]),
  film("volume", [A(track="A1")], [{"id": "A1", "volume": "-6dB", "pan": 0.5}]),
  film("mute", [A(track="A1"), A("two.wav", track="A2")], [{"id": "A1", "mute": True}]),
  film("solo", [A(track="A1"), A("two.wav", track="A2")], [{"id": "A1", "solo": True}]),
  film("auto", [A(), A("two.wav")], [{"id": "A2", "mute": True}]),
  film("pan", [A(pan=-1)]), film("levels", [A(levels=[{"t": 1, "volume": 1}, {"t": 3, "volume": "-24dB"}])]),
  film("fade", [A(fadeIn=2, fadeInCurve=0.5)]),
  film("flat", [A("noise.wav")]), film("eq", [A("noise.wav")], [{"id": "A1", "eq": {"bands": eq}}]), film("eqoff", [A("noise.wav")], [{"id": "A1", "eq": {"on": False, "bands": eq}}]),
  film("press", [A("steps.wav")], [{"id": "A1", "compressor": {"threshold": -20, "ratio": 4}}]),
  film("gate", [A("steps.wav")], [{"id": "A1", "gate": {"threshold": -30, "range": 24, "release": 50}}]),
  film("esses", [A(), A("two.wav")], [{"id": "A1", "volume": 1}]), film("sharp", [A("noise.wav", volume=4)], [{"id": "A1", "deesser": {"freq": 5000, "threshold": -40, "range": 10}}]),
  film("limit", [A("hot.wav", volume=3)], [{"id": "main", "limiter": {"ceiling": -1}}]),
  film("dirty", [A("fan.wav")], long=8), film("clean", [A("fan.wav", denoise=1)], long=8), film("octave", [A(pitch=12)]), film("lower", [A(pitch=-5)]),
])
def make(n):
    json.dump(films[n], open(n + ".json", "w")); r = subprocess.run([scar, "render", n + ".json", n + ".wav", "--no-cache", "--load", "full", "--audio-codec", "pcm_f32le"], capture_output=True, text=True)
    if r.returncode: sys.exit(f"{n}: {r.stderr}{r.stdout}")
    return n, load(n + ".wav")
subprocess.run([scar, "schema"], capture_output=True)
with ThreadPoolExecutor(6) as p: got = dict(p.map(make, films))
rms = lambda x: 20 * np.log10(np.sqrt(np.mean(np.square(x))) + 1e-12)
def level(n, hz, a=1.0, b=3.0, side=0): x = got[n][side][int(a * R):int(b * R)]; w = np.hanning(len(x)); s = np.arange(len(x)) / R; return 20 * np.log10(2 * abs(np.sum(x * w * np.exp(-2j * np.pi * hz * s))) / np.sum(w) + 1e-12)
def near(what, is_, want, by):
    ok = abs(is_ - want) <= by; print("ok  " if ok else "BAD ", f"{what}: {is_:.3f}, wanted {want:.3f} within {by}")
    if not ok: bad.append(what)
def under(what, is_, most):
    ok = is_ <= most; print("ok  " if ok else "BAD ", f"{what}: {is_:.3f}, at most {most}")
    if not ok: bad.append(what)
near("volume -6 dB, left at half right", level("volume", 1000), -26 + 20 * np.log10(np.cos(np.pi / 4)), .02); near("the same on the right", level("volume", 1000, side=1), -26, .02)
under("muted", level("mute", 1000), -110); near("beside it", level("mute", 3000), -20, .02); near("alone", level("solo", 1000), -20, .02); under("the rest", level("solo", 3000), -110)
near("without a track the first with room", level("auto", 1000), -20, .02); under("and the second that's muted", level("auto", 3000), -110)
near("to the left", level("pan", 1000), -20, .02); under("nothing right", level("pan", 1000, side=1), -110)
for s, w in ((.5, 0), (1.5, -6), (2, -12), (2.5, -18), (3.5, -24)): near(f"levels at {s} s", level("levels", 1000, s - .1, s + .1), -20 + w, .15)
x = got["fade"][0]; near("a bent fade is equally loud half way", 20 * np.log10(np.max(np.abs(x[R - 24:R + 24])) / .1), 20 * np.log10(.5 ** .5), .1)
under("an equaliser that's off", np.max(np.abs(got["eqoff"] - got["flat"])), 0)
# The equaliser's curve, from what goes in and what comes out, against the usual formulas for analogue filters.
f = np.fft.rfftfreq(8192, 1 / R); w = np.hanning(8192)
spec = lambda x: sum(np.abs(np.fft.rfft(x[0][i:i + 8192] * w)) ** 2 for i in range(0, len(x[0]) - 8192, 2048))
cross = lambda y, x: sum(np.fft.rfft(y[0][i:i + 8192] * w) * np.conj(np.fft.rfft(x[0][i:i + 8192] * w)) for i in range(0, len(x[0]) - 8192, 2048))
is_ = 20 * np.log10(np.abs(cross(got["eq"], got["flat"])) / spec(got["flat"]) + 1e-9)
def want(hz):
    warp = lambda q: np.tan(np.pi * q / R); s = 1j * warp(hz); h = 1
    def bq(m, k, fc, g=1.0): p = s / (warp(fc) * g); return m(p) / (p * p + k * p + 1)
    for q in (.5411961, 1.3065630): h *= bq(lambda p: p * p, 1 / q, 80)
    a = 10 ** (6 / 40); h *= bq(lambda p: p * p + 2 ** .5 * a * p + a * a, 2 ** .5, 200, a ** -.5)
    for fc, db, q in ((1000, -9, 2), (3000, 5, .7)): a = 10 ** (db / 40); h *= bq(lambda p: p * p + p * a / q + 1, 1 / (q * a), fc)
    a = 10 ** (-6 / 40); h *= bq(lambda p: a * a * p * p + 2 ** .5 * a * p + 1, 2 ** .5, 8000, a ** .5)
    p = s / warp(16000); return 20 * np.log10(abs(h / (p + 1) / (p * p + p + 1)))
for hz in (60, 100, 200, 500, 1000, 1500, 3000, 6000, 10000, 15000): i = int(round(hz / R * 8192)); near(f"equaliser at {f[i]:.0f} Hz", is_[i], want(f[i]), .3)
loud = 20 * np.log10(.8); near("compressed 4:1", level("press", 1000, 1.4, 1.9), -20 + (loud + 20) / 4, .6); near("and left alone when soft", level("press", 1000, .2, .9), -40, .05)
near("gate shut", level("gate", 1000, .3, .9), -64, .3); near("gate open", level("gate", 1000, 1.2, 1.9), loud, .05)
hi = lambda x: rms(np.fft.irfft(np.fft.rfft(x) * (np.fft.rfftfreq(len(x), 1 / R) > 12000))); lo = lambda x: rms(np.fft.irfft(np.fft.rfft(x) * (np.fft.rfftfreq(len(x), 1 / R) < 800)))
near("sharp sounds go down", hi(got["sharp"][0]) - hi(got["flat"][0] * 4), -9.3, 1.5); near("the rest stays", lo(got["sharp"][0]) - lo(got["flat"][0] * 4), 0, .1)
def loudness(n): e = subprocess.run(["ffmpeg", "-nostdin", "-i", n + ".wav", "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr; return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1]), float(re.findall(r"Peak:\s+(-?[\d.inf]+) dBFS", e)[-1])
under("true peak under a ceiling of -1", loudness("limit")[1], -.9); g = got["limit"][0]; under("and nothing late", abs(np.argmax(np.correlate(g[R:R + 20000], (hot * 3)[R + 200:R + 19800], "valid")) - 200), 0)
quiet = (np.sin(2 * np.pi * .5 * t8) < -.3) & (t8 > .2) & (t8 < 7.8); near("steady noise goes down", rms(got["clean"][0][quiet]) - rms(got["dirty"][0][quiet]), -29, 3)
said = (np.sin(2 * np.pi * .5 * t8) > .3); near("the voice stays", level("clean", 220, 2.2, 2.8) - level("dirty", 220, 2.2, 2.8), 0, .3)
near("an octave up", level("octave", 2000), -20, .5); under("nothing of the old tone", level("octave", 1000), -60); near("five semitones down", level("lower", 1000 * 2 ** (-5 / 12)), -20, .5)
print("all good" if not bad else f"wrong: {', '.join(bad)}"); sys.exit(bool(bad))

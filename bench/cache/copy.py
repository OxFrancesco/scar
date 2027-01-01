#!/usr/bin/env python3
"""copy.py PROGRAM [CLIPS]: cuts footage with `--copy-footage` and compares every picture with the one the camera wrote.

Copied pictures have to be the source's own, bit for bit, and the others close to them. KEEP=FOLDER leaves the videos there, for a player.
"""
import json, os, re, shutil, subprocess, sys, tempfile
prog, clips = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else "out/clips")
d = os.environ.get("KEEP") or tempfile.mkdtemp(prefix="scar-copy-"); os.makedirs(d, exist_ok=True); bad = []
def sh(*a): return subprocess.run(a, check=True, capture_output=True, text=True).stdout
TAGS = "-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv".split()
def clip(name, src, *how, vf="scale=1280:720", tags=TAGS, more=()):
    p = f"{d}/{name}"; sh("ffmpeg", "-nostdin", "-v", "error", "-y", "-i", f"{clips}/{src}.mp4", "-vf", vf, "-t", "8", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", *how, *tags, *more, p); return p
def pictures(p): return [l.split(",")[-1].strip() for l in sh("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", p, "-map", "0:v", "-fps_mode", "passthrough", "-f", "framemd5", "-").splitlines() if l[0] != "#"]
def cut(name, parts, want, out="mp4", *more):
    """`parts`: (file, first frame, frames). `want`: whether something should be copied."""
    o = f"{d}/{name}.{out}"; props = {"w": 1280, "h": 720, "font": clips + "/bold.ttf", "clips": [{"file": f, "from": a / 30, "frames": n} for f, a, n in parts]}
    r = subprocess.run([prog, "render", o, "--copy-footage", "--props", json.dumps(props), *more], capture_output=True, text=True)
    if r.returncode: print("BAD", name, r.stderr.strip()); bad.append(name); return
    said = next(json.loads(l) for l in r.stdout.splitlines() if l.startswith("{"))
    e = subprocess.run(["ffmpeg", "-nostdin", "-v", "warning", "-i", o, "-map", "0:v", "-f", "null", "-"], capture_output=True, text=True).stderr
    # Newer ones say that a tag isn't carried over, which is nothing wrong.
    e = "\n".join(l for l in e.splitlines() if "Discarding stream metadata" not in l).strip()
    got = pictures(o); src = {f: pictures(f) for f, _, _ in parts}; should = [src[f][min(a + i, len(src[f]) - 1)] for f, a, n in parts for i in range(n)]
    same = sum(x == y for x, y in zip(got, should))
    # The rest against the source itself, joined without loss.
    ins = [x for f, _, _ in parts for x in ("-i", f)]; g = "".join(f"[{i + 1}:v]settb=1/30,setpts=N,trim=start_frame={a}:end_frame={a + n},setpts=N[p{i}];" for i, (f, a, n) in enumerate(parts)) + "".join(f"[p{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}[s];[s]settb=1/30,setpts=N[q];[0:v]settb=1/30,setpts=N[o];[o][q]ssim=f=-"
    t = subprocess.run(["ffmpeg", "-nostdin", "-i", o, *ins, "-filter_complex", g, "-f", "null", "-"], capture_output=True, text=True).stdout
    low = min((float(m[2]), int(m[1])) for m in re.finditer(r"n:(\d+).*?All:([\d.]+)", t))
    ts = [float(x) for x in sh("ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", o).replace(",", "").split()]
    even = all(abs(b - a - 1 / 30) < 1e-3 for a, b in zip(ts, ts[1:]))
    ok = len(got) == len(should) and not e and even and same >= said["copied"] and (said["copied"] > 0) == want and low[0] > 0.96
    print("ok " if ok else "BAD", f"{name}: {said['copied']} of {said['frames']} copied, {same} the same bit for bit, worst SSIM {low[0]:.4f} (frame {low[1]}), {'evenly spaced' if even else 'NOT EVEN'}{', ' + said['notCopied'] if 'notCopied' in said else ''} {e[:300]}", flush=True)
    if not ok: bad.append(name)
a = clip("plain.mp4", "a", "-preset", "medium", "-g", "45"); b = clip("deep.mp4", "b", "-preset", "slow", "-g", "60", "-bf", "8", "-refs", "6")
c = clip("simple.mp4", "c", "-preset", "veryfast", "-g", "30", "-profile:v", "baseline", "-x264-params", "slices=4"); ts = clip("stream.ts", "b", "-preset", "fast", "-g", "40"); mkv = clip("box.mkv", "a", "-preset", "fast", "-g", "50", "-x264-params", "sps-id=1")
cut("one clip from its start", [(a, 0, 200)], True)
cut("one clip from the middle of a group", [(a, 20, 200)], True)
cut("three encoders, cut anywhere", [(a, 17, 130), (b, 33, 160), (c, 11, 100), (a, 100, 70)], True)
cut("the same in Matroska", [(a, 17, 130), (b, 33, 160), (c, 11, 100)], True, "mkv")
cut("the same in QuickTime", [(a, 17, 130), (b, 33, 160), (c, 11, 100)], True, "mov", "--codec", "h264")
cut("whole clips and nothing to encode", [(a, 0, 225), (c, 0, 240)], True)
cut("settings number 1", [(mkv, 10, 170), (a, 17, 130)], True)
cut("a transport stream", [(ts, 13, 120)], True)
cut("with a cache", [(a, 17, 130), (b, 33, 160)], True, "mp4", "--cache", d + "/kept"); cut("with a cache again", [(a, 17, 130), (b, 33, 160)], True, "mp4", "--cache", d + "/kept")
cut("groups that lean on each other", [(clip("open.mp4", "a", "-preset", "medium", "-g", "45", "-x264-params", "open-gop=1"), 10, 200)], False)
sh("ffmpeg", "-nostdin", "-v", "error", "-y", "-display_rotation", "180", "-i", a, "-c", "copy", d + "/turned.mp4"); r = json.loads(sh("ffprobe", "-v", "error", "-show_entries", "stream_side_data=rotation", "-of", "json", d + "/turned.mp4"))
o = subprocess.run([prog, "render", d + "/t.mp4", "--copy-footage", "--props", json.dumps({"w": 1280, "h": 720, "font": clips + "/bold.ttf", "clips": [{"file": d + "/turned.mp4", "frames": 90}]})], capture_output=True, text=True).stdout; ok = '"copied":0' in o and "turned" in o; print("ok " if ok else "BAD", "footage from a turned camera:", o.splitlines()[-1]); ok or bad.append("turned")
cut("every tag", [(clip("tags.mp4", "a", "-preset", "fast", "-g", "45", vf="scale=1280:720,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"), 5, 120)], True)
cut("full range", [(clip("full.mp4", "a", "-preset", "fast", "-g", "45", vf="scale=1280:720:out_range=pc", tags=[*TAGS[:-1], "pc"]), 0, 90)], False)
cut("no colour tags", [(clip("bare.mp4", "a", "-preset", "fast", "-g", "45", tags=[], more=("-bsf:v", "h264_metadata=colour_primaries=2:transfer_characteristics=2:matrix_coefficients=2")), 0, 90)], False)
for name, sel in (("vfr", "not(eq(mod(n\\,7)\\,3))"),):
    p = clip(name + ".mp4", "a", "-preset", "fast", "-g", "45", "-fps_mode", "vfr", vf=f"scale=1280:720,select='{sel}'")
    o = subprocess.run([prog, "render", d + "/v.mp4", "--copy-footage", "--props", json.dumps({"w": 1280, "h": 720, "font": clips + "/bold.ttf", "clips": [{"file": p, "frames": 200}]})], capture_output=True, text=True).stdout; ok = '"copied":0' in o; print("ok " if ok else "BAD", "a rate that varies:", o.splitlines()[-1]); ok or bad.append(name)
if not os.environ.get("KEEP"): shutil.rmtree(d)
print("everything held" if not bad else f"FAILED: {bad}"); sys.exit(bool(bad))

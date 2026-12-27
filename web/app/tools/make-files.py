# python3 make-files.py DIR: makes the test footage. A talk spoken by ffmpeg's own voice, so its words and their times are known, a portrait clip, a silent one, music, and a file no browser opens.
import json, os, subprocess, sys
D = sys.argv[1]; os.makedirs(D, exist_ok=True); os.chdir(D)
def ff(*a): subprocess.run(["ffmpeg", "-y", "-v", "error", *a], check=True)
def dur(f): return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], capture_output=True, text=True).stdout)
SAID = ["We walked the ridge in four days, and this is what we carried.", "Um, the first day is short, so you can start after lunch.", "Water is the thing people get wrong.", "There is one spring on the second day, and it was dry when we came.", "So take three litres each.", "Um, take three litres each from the village.",
  "The path climbs through the pines, and then there are no trees at all.", "You sleep at the pass, where the wind never stops.", "On the third morning the whole valley was under cloud.", "We waited an hour, and then it opened.", "That view is why you come here.", "The last day is all downhill, and your knees will know it.", "Bring poles, bring a hat, and start early.", "That is the whole walk."]
words, t, parts = [], 0.0, []
# Each word is spoken by itself and trimmed to its sound, so its time is exact.
quiet = "silenceremove=start_periods=1:start_threshold=-45dB"; k = 0
for i, line in enumerate(SAID):
    ws = line.split()
    for n, w in enumerate(ws):
        gap = (1.6 if i in (3, 8) else 0.55) if n + 1 == len(ws) else 0.22 if w[-1] == "," else 0.06; f = f"w{k}.wav"; k += 1
        ff("-f", "lavfi", "-i", f"flite=voice=slt:text='{w.strip('.,')}'", "-af", f"{quiet},areverse,{quiet},areverse,aresample=48000", "-ac", "1", f); d = dur(f)
        words.append({"text": w, "start": round(t, 3), "end": round(t + d, 3)}); ff("-i", f, "-af", f"apad=pad_dur={gap}", "p" + f); parts.append("p" + f); t += dur("p" + f)
open("l.txt", "w").write("".join(f"file '{p}'\n" for p in parts)); ff("-f", "concat", "-safe", "0", "-i", "l.txt", "-c:a", "pcm_s16le", "talk.wav")
json.dump({"words": words}, open("ridge.json", "w")); T = dur("talk.wav")
FONT = subprocess.run(["fc-match", "-f", "%{file}", "sans:bold"], capture_output=True, text=True).stdout
X264 = ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
import math, random
def mask(name, w, h, base, rough, seed):
    r = random.Random(seed); waves = [(rough * h / (k + 1) ** 1.1, r.uniform(0.6, 1.4) * (k + 1) * 2 * math.pi / w * 2, r.uniform(0, 6.3)) for k in range(14)]
    tops = [base * h - sum(a * math.sin(f * x + o) * 0.5 for a, f, o in waves) for x in range(w)]
    with open(name, "wb") as f:
        f.write(b"P5 %d %d 255\n" % (w, h)); f.writelines(bytes(max(0, min(255, int((y - t) * 128 + 128))) for t in tops) for y in range(h))
SCENES = [("0x8fb8d8", "0xf6e3c5", ["0x7f9bb0", "0x56788c", "0x34515f", "0x1b2f38"]), ("0xf2b38c", "0xf9e2bf", ["0xc98a7a", "0x96606b", "0x5e4157", "0x2f2439"]), ("0xb9cfd2", "0xeef0e6", ["0x9fb7ac", "0x6f9383", "0x436a5b", "0x213d35"]), ("0x31456b", "0xd98f7a", ["0x5a5f86", "0x40466c", "0x2a2f50", "0x161a30"])]
def scene(out, w, h, secs, n, start, extra):
    sky, low, layers = SCENES[n % 4]; q = 2; W, H = w // q * 13 // 10, h // q
    for k in range(4): mask(f"m{k}.pgm", W, H, 0.46 + 0.13 * k, 0.07 + 0.02 * k, n * 10 + k)
    g = f"gradients=s={w}x{h}:c0={sky}:c1={low}:x0=0:y0=0:x1=0:y1={int(h * 0.7)}:speed=0.00001:r=30:d={secs}[b]"; last = "b"; ins = []
    for k, c in enumerate(layers):
        ins += ["-loop", "1", "-framerate", "30", "-i", f"m{k}.pgm"]; g += f";[{k}:v]scale={W * q}:{H * q}:flags=bicubic,format=gray[a{k}];color={c}:s={W * q}x{H * q}:r=30[c{k}];[c{k}][a{k}]alphamerge[l{k}];[{last}][l{k}]overlay=x='-t*{w / 1920 * (3 + 5 * k):.2f}':y=0:shortest=1[v{k}]"; last = f"v{k}"
    size = min(w, h) // 30; g += f";[{last}]drawtext=fontfile={FONT}:text='%{{pts\\:hms\\:{start}}}':fontsize={size}:fontcolor=white@0.8:x=w-tw-{size}:y={size},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]"
    ff(*ins, "-filter_complex", g, "-map", "[v]", "-t", f"{secs:.3f}", *X264, *extra, out)
ends = [w["end"] for i, w in enumerate(words) if i + 1 < len(words) and words[i + 1]["start"] - w["end"] > 0.35]; cuts = [0] + [round((ends[k] + 0.2) * 30) / 30 for k in (3, 6, 9)] + [round(T * 30) / 30]
for n in range(4): scene(f"r{n}.mp4", 1920, 1080, cuts[n + 1] - cuts[n], n, round(cuts[n], 3), ["-crf", "20"])
open("l.txt", "w").write("".join(f"file 'r{n}.mp4'\n" for n in range(4))); ff("-f", "concat", "-safe", "0", "-i", "l.txt", "-i", "talk.wav", "-t", f"{T:.3f}", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", "Ridge walk.mp4")
scene("Swim.mp4", 1080, 1920, 12, 3, 0, ["-crf", "21"]); scene("Lake 4K.mp4", 3840, 2160, 8, 2, 0, ["-b:v", "30M"])
ff("-f", "lavfi", "-i", "aevalsrc='0.18*sin(2*PI*220*t)*exp(-3*mod(t,0.5))+0.12*sin(2*PI*330*t)*exp(-2*mod(t,1))|0.18*sin(2*PI*220*t)*exp(-3*mod(t,0.5))+0.12*sin(2*PI*440*t)*exp(-2*mod(t,1))':s=48000:d=90", "-c:a", "libmp3lame", "-b:a", "160k", "Evening.mp3")
ff("-f", "lavfi", "-i", "color=c=0x8d5a97:s=1200x800,drawbox=x=150:y=150:w=900:h=500:color=0xf4d58d:t=fill", "-frames:v", "1", "Map.png")
ff("-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=3", "-c:v", "mpeg2video", "-c:a", "mp2", "Old tape.mkv")
open("Broken.mp4", "wb").write(open("Swim.mp4", "rb").read()[:200000])
for f in os.listdir("."):
    if f.endswith((".wav", ".pgm")) or f == "l.txt" or f in ("r0.mp4", "r1.mp4", "r2.mp4", "r3.mp4"): os.remove(f)
print(round(T, 2), len(words))

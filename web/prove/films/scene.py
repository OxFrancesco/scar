#!/usr/bin/env python3
"""scene.py DIR: a small painted scene for judging colours: sky, hills, a face, a red box, chips and a grey ramp. scene.mp4 has 3 s of it in motion,
scene.png its first frame, and warm.cube a colour table."""
import subprocess, sys, numpy as np
d, W, H, N = sys.argv[1], 1920, 1080, 90
y, x = np.mgrid[0:H, 0:W].astype(np.float32); u, v = x / W, y / H
rgb = lambda s: np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255
mix = lambda a, b, k: a + (b - a) * k[..., None]
edge = lambda k: np.clip(k + 0.5, 0, 1)
back = mix(rgb("3f78b8"), rgb("f0c9a0"), np.clip(v / 0.62, 0, 1) ** 1.4)
back = mix(back, rgb("fff3d6"), np.exp(-((u - 0.78) ** 2 * (W / H) ** 2 + (v - 0.3) ** 2) / 0.008))
for h, a, f, c in ((0.55, 0.05, 5, "5b7a86"), (0.64, 0.04, 8, "3c6b45"), (0.76, 0.03, 4, "5f8f3a")):
    back = mix(back, rgb(c) * (0.85 + 0.15 * np.sin(u * 40 + v * 90))[..., None], edge((v - h - a * np.sin(u * f + h * 30)) * H))
chips = ["c8372d", "e8a33d", "e9dc4a", "4fae4a", "3fb5c4", "3a55c0", "9a48b8", "e07a9e"]
for i, c in enumerate(chips): back = mix(back, rgb(c), edge(np.minimum(48 - abs(x - 1240 - i * 80), 48 - abs(y - 930)) - 14))
ramp = np.floor(np.clip((x - 1206) / 628, 0, 0.999) * 21) / 20
back = mix(back, np.repeat(ramp[..., None], 3, 2), edge(np.minimum(314 - abs(x - 1520), 26 - abs(y - 1015))))
def frame(n):
    o, cx, cy = back.copy(), 620 + 60 * np.sin(n / 14), 520 + 14 * np.cos(n / 9)
    p, q = (x - cx) / 210, (y - cy) / 270; r = np.sqrt(p * p + q * q); s = np.clip(1.05 - 0.55 * ((p + 0.45) ** 2 + (q + 0.5) ** 2) ** 0.5, 0.25, 1)
    o = mix(o, rgb("7a3b2c"), edge((1.12 - np.sqrt(p * p + (q + 0.18) ** 2)) * 210)); o = mix(o, rgb("e7b492") * s[..., None], edge((1 - r) * 210))
    for e in (-0.36, 0.36): o = mix(o, rgb("2a1d18"), edge((0.085 - np.hypot(p - e, (q + 0.08) * 1.28)) * 210))
    o = mix(o, rgb("a8433f"), edge((0.05 - abs(q - 0.42 - 0.12 * (0.09 - p * p))) * 270) * edge((0.3 - abs(p)) * 210))
    return mix(o, rgb("b3211f") * (0.7 + 0.3 * (1 - v))[..., None], edge(np.minimum(150 - abs(x - 1090 - n), 90 - abs(y - 800))))
out = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "30", "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "14", "-preset", "veryfast", "-g", "30", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", f"{d}/scene.mp4"], stdin=subprocess.PIPE)
for n in range(N):
    b = (np.clip(frame(n), 0, 1) * 255 + 0.5).astype(np.uint8).tobytes(); out.stdin.write(b)
    if n == 0: subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-i", "-", "-frames:v", "1", f"{d}/scene.png"], input=b, check=True)
out.stdin.close(); sys.exit(out.wait() or open(f"{d}/warm.cube", "w").write("LUT_3D_SIZE 9\n" + "".join(f"{min(1, r / 8 * 1.08 + .03):.6f} {g / 8 * .97 + .02:.6f} {b / 8 * .8 + .05:.6f}\n" for b in range(9) for g in range(9) for r in range(9))) * 0)

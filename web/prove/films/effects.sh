#!/usr/bin/env bash
# effects.sh DIR CLIPS: films that show every effect, the green screen and adjustment layers, a second for each: fx-all, fx-parts and fx-key. CLIPS is what
# bench/clips.sh made. The person before the green screen is drawn, with a badly lit screen, thin hair and a yellow shirt, so all that's hard about one is there.
set -euo pipefail
d=$1; c=$(realpath "$2"); s=$(realpath "$(dirname "$0")/../../../edit/scar"); mkdir -p "$d"; for x in a b c; do cp "$c/$x.mp4" "$d/$x.mp4"; done; cp "$c/s3.png" "$d/photo.png"
python3 - "$d" <<'P'
import json, sys
d = sys.argv[1]
def save(name, v): json.dump(v, open(f"{d}/{name}.json", "w"), indent=1)
hair = "".join(f'<path d="M{560+i*8} 210 q {(-1)**i*18} -{40+i%5*9} {(i-10)*5} -{70+i%7*8}" stroke="#2a1a12" stroke-width="{1.2+i%3}" fill="none"/>' for i in range(21))
person = f'''<div style="position:absolute;inset:0;background:radial-gradient(circle at 45% 40%,#2cc257,#1b9a40 60%,#0f6a2a)"></div>
<svg width="1280" height="720" viewBox="0 0 1280 720" style="position:absolute;left:0;top:0"><g style="animation:sway 4s linear"><path d="M400 720 q 20 -230 240 -240 q 220 10 240 240 z" fill="#e8c21e"/><rect x="600" y="400" width="80" height="110" fill="#c98d6b"/><ellipse cx="640" cy="310" rx="98" ry="130" fill="#dba383"/><path d="M540 300 q 0 -130 100 -132 q 100 2 100 132 q -40 -70 -100 -70 q -60 0 -100 70 z" fill="#2a1a12"/>{hair}<circle cx="604" cy="305" r="8" fill="#222"/><circle cx="676" cy="305" r="8" fill="#222"/><path d="M606 372 q 34 24 68 0" stroke="#7d3b2c" stroke-width="7" fill="none"/><rect x="470" y="560" width="90" height="70" rx="10" fill="#d8dde6" opacity=".55"/></g></svg><style>@keyframes sway{{from{{transform:translateX(-90px)}}to{{transform:translateX(90px)}}}}</style>'''
save("green", {"size": [1280, 720], "fps": 30, "clips": [{"duration": 4, "color": "#1b9a40"}], "layers": [{"type": "html", "html": person}]})
E = [("blur", {"radius": 12}), ("blur", {"radius": 60}), ("sharpen", {"amount": 2}), ("glow", {}), ("glow", {"threshold": 0.3, "strength": 1.5, "radius": 90}), ("vignette", {}), ("vignette", {"color": "#203a80", "center": [0.3, 0.4], "roundness": 0, "amount": 1}), ("grain", {"amount": 0.5}), ("grain", {"amount": 0.6, "size": 5, "color": True}),
     ("chromatic-aberration", {"amount": 12, "angle": 30}), ("pixelate", {"size": 31}), ("mirror", {}), ("mirror", {"side": "top", "position": 0.4}), ("posterize", {"levels": 4}), ("edge-glow", {}), ("edge-glow", {"color": "#4fd8ff", "picture": 0, "width": 3}), ("light-leak", {"seed": 3}), ("lens-distortion", {"amount": 0.8}), ("lens-distortion", {"amount": -1})]
src = lambda i: ["a.mp4", "b.mp4", "c.mp4"][i % 3]
save("fx-all", {"size": [1280, 720], "fps": 30, "clips": [{"id": f"c{i}", "src": src(i), "in": 0.5, "out": 1.5, "effects": [{"type": n, **o}]} for i, (n, o) in enumerate(E)]})
# In a box with round corners, turned off, several in a row, moving in, and over everything below.
many = [{"type": "blur", "radius": 6}, {"type": "posterize", "on": False}, {"type": "glow"}, {"type": "sharpen"}, {"type": "vignette"}, {"type": "grain", "size": 2}]
L = [{"type": "video", "src": "b.mp4", "in": 1, "start": i, "end": i + 1, "box": [301, 87, 613, 405], "radius": 40, "enter": "pop", "effects": [{"type": n, **o}]} for i, (n, o) in enumerate(E[:17:2])]
save("fx-parts", {"size": [1280, 720], "fps": 30, "clips": [{"id": "low", "src": "a.mp4", "in": 0, "out": 5, "fit": "contain", "crop": [0, 0, 500, 900], "color": "#334455", "effects": many, "look": "golden-hour"}, {"src": "c.mp4", "in": 0, "out": 5, "transition": {"type": "slide", "duration": 0.6, "ease": "linear"}, "box": "right", "effects": [{"type": "mirror"}]}, {"src": "photo.png", "duration": 3, "fit": "blur"}],
  "layers": L + [{"type": "adjustment", "start": 9, "end": 11, "effects": [{"type": "pixelate"}], "opacity": 0.6, "look": "cold-night"}, {"type": "adjustment", "start": 10.2, "end": 12.4, "box": [200, 100, 400, 300], "radius": 60, "enter": "fade", "effects": [{"type": "blur", "radius": 40}]}]})
K = [{"color": "#25b04e"}, {"color": "#25b04e", "shrink": 3, "feather": 4}, {"color": "#25b04e", "view": "mask"}, {"color": "#25b04e", "reach": 0.75, "softness": 0.5, "spill": 0}]
save("fx-key", {"size": [1280, 720], "fps": 30, "clips": [{"src": "b.mp4", "in": 0, "out": 4}, {"src": "green.mp4", "in": 0, "out": 2, "color": "#30343c", "key": K[0], "effects": [{"type": "glow", "threshold": 0.4}, {"type": "vignette"}]}],
  "layers": [{"type": "video", "src": "green.mp4", "in": i, "start": i, "end": i + 1, "key": k} for i, k in enumerate(K)] + [{"type": "video", "src": "green.mp4", "start": 4, "end": 6, "box": [40, 40, 480, 270], "key": K[1]}]})
P
[ -s "$d/green.mp4" ] || "$s" render "$d/green.json" "$d/green.mp4" --crf 16 >/dev/null
for f in fx-all fx-parts fx-key; do "$s" check "$d/$f.json" | head -1; done

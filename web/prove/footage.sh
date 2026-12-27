#!/usr/bin/env bash
# footage.sh DIR: footage and timelines for the comparisons. The clips of `edit/prove/footage.sh`, which count their frames in squares, and others with
# the colours spelled out: BT.709 in limited and in full range, BT.601, and one that says nothing. Needs `blotion` for the font.
set -euo pipefail
d=$1; here=$(cd "$(dirname "$0")" && pwd); mkdir -p "$d"
bash "$here/../../edit/prove/footage.sh" "$d" 12
scene() { # name size fps seconds matrix range tags more
  ffmpeg -nostdin -v error -y -f lavfi -i "mandelbrot=s=$2:r=$3:start_scale=0.6:end_scale=0.02" -f lavfi -i "gradients=s=$2:r=$3:x0=0:y0=0:x1=${2%x*}:y1=${2#*x}:c0=0xf2c9a0:c1=0x2d4a6b:c2=0xb5482f:nb_colors=3:speed=0.02" -f lavfi -i "sine=f=300:r=48000" -t "$4" \
    -filter_complex "[0]format=gbrp[m];[1]format=gbrp[g];[m][g]blend=all_mode=softlight:all_opacity=0.9,scale=out_color_matrix=$5:out_range=$6,format=yuv420p$7[v]" -map '[v]' -map 2:a -c:v libx264 -crf 16 -preset veryfast -g 60 "${@:8}" -c:a aac "$d/$1"; }
t709=(-colorspace bt709 -color_primaries bt709 -color_trc bt709); t601=(-colorspace smpte170m -color_primaries smpte170m -color_trc smpte170m)
scene hd.mp4 1920x1080 30 8 bt709 tv "" "${t709[@]}" -color_range tv &
scene full.mp4 1920x1080 30 4 bt709 pc ",setrange=full" "${t709[@]}" -color_range pc &
scene plain.mp4 1280x720 25 4 bt709 tv "" &
scene sd.mp4 640x360 25 4 bt601 tv "" "${t601[@]}" -color_range tv &
scene sdplain.mp4 640x360 25 4 bt601 tv "" &
wait
ffmpeg -nostdin -v error -y -ss 2 -i "$d/hd.mp4" -frames:v 1 -vf scale=in_color_matrix=bt709:in_range=tv,format=rgb24 "$d/photo.png"
printf '%s' '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#ffd400"/><stop offset="1" stop-color="#d9203c"/></linearGradient></defs><circle cx="100" cy="100" r="92" fill="url(#g)"/><path d="M60 105l28 28 54-62" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>' > "$d/badge.svg"
cat > "$d/card.html" <<'E'
<style>.c{height:100%;box-sizing:border-box;padding:40px;border-radius:36px;background:linear-gradient(135deg,#20304a,#6b2d5c);color:#fff;font-family:sans-serif;display:flex;flex-direction:column;gap:18px;box-shadow:inset 0 0 0 3px #ffffff40}h1{font-size:64px;margin:0}p{font-size:34px;margin:0;opacity:.85}.b{height:18px;border-radius:9px;background:#ffd400;animation:w 1.5s ease-out both}@keyframes w{from{width:0}to{width:100%}}</style><div class=c><h1>Office affine</h1><p>Set in HTML, with a bar that grows</p><div class=b></div></div>
E
cat > "$d/mixed.json" < "$here/mixed.json"
cat > "$d/colours.json" <<'E'
{"size": [1280, 720], "fps": 30, "clips": [
  {"src": "hd.mp4", "in": 0.5, "out": 2.5}, {"src": "full.mp4", "in": 0.5, "out": 2.5}, {"src": "plain.mp4", "in": 0.5, "out": 2.5}, {"src": "sd.mp4", "in": 0.5, "out": 2.5}, {"src": "sdplain.mp4", "in": 0.5, "out": 2.5}]}
E
cat > "$d/looks.json" <<'E'
{"size": [1280, 720], "fps": 30, "clips": [
  {"src": "hd.mp4", "in": 0.5, "out": 1.5, "look": "teal-and-orange"}, {"src": "hd.mp4", "in": 1.5, "out": 2.5, "look": "hard-mono"}, {"src": "hd.mp4", "in": 2.5, "out": 3.5, "look": {"name": "neon", "amount": 0.6}},
  {"src": "hd.mp4", "in": 3.5, "out": 4.5, "look": {"brightness": 1.15, "contrast": 1.25, "saturation": 1.4}}, {"src": "hd.mp4", "in": 4.5, "out": 5.5, "look": {"name": "faded-print", "brightness": 0.9}}],
 "layers": [{"type": "video", "src": "hd.mp4", "in": 5, "at": "bottom-right", "width": 360, "radius": 30, "look": "moonlight"}]}
E
cat > "$d/type.json" <<'E'
{"size": [1080, 1920], "fps": 30, "clips": [{"src": "hd.mp4", "in": 0, "out": 6, "fit": "blur", "crop": [200, 100, 1200, 800]}, {"src": "photo.png", "duration": 3, "transition": "fade", "zoom": [{"t": 0, "scale": 1}, {"t": 3, "scale": 1.5, "x": 0.7, "y": 0.6}]}],
 "layers": [
  {"id": "h", "type": "text", "text": "Office affinity, AVA To. ÄÖÜ ß ñ", "at": "top", "size": 90, "weight": 700, "outline": 5, "shadow": 14, "end": 5, "enter": "pop"},
  {"type": "text", "text": "Small words under it, long enough to break into lines of their own", "at": "center", "size": 38, "weight": 400, "letterSpacing": 2, "color": "#ffe9c2", "align": "left", "background": "#101820cc", "radius": 18, "start": 1, "exit": "left"},
  {"type": "image", "src": "badge.svg", "at": "top-right", "width": 180, "enter": "drop", "start": 0.5},
  {"type": "image", "src": "photo.png", "at": [300, 1500], "width": 360, "radius": 40, "opacity": 0.9, "start": 0.3, "end": 6},
  {"type": "html", "src": "card.html", "box": [140, 1050, 760, 330], "start": 2, "end": 8, "enter": "rise"},
  {"type": "captions", "src": "long.json", "lines": 2, "plate": "#d9203c", "active": "#ffffff", "color": "#ffffffcc", "outline": 6, "pop": 0.15}]}
E
node -e '
const ways=["fade","slide","wipe","flip","clock-wipe","iris","cube","dissolve","crosswarp","ripple","linear-blur","zoom-blur","zoom-in-out","push-cut","blur-slide","swap","cross-zoom","dreamy-zoom","book-flip","film-burn"], from=["from-left","from-right","from-top","from-bottom","from-top-left"]
const clips=[{src:"hd.mp4",in:0,out:1}]
ways.forEach((type,i)=>clips.push({src:i%2?"hd.mp4":"b.mp4",in:i%2?2+i*.2:1+i*.3,out:(i%2?2+i*.2:1+i*.3)+1,transition:{type,duration:.5,...(["slide","wipe","flip","cube","blur-slide"].includes(type)?{direction:from[i%4+(type==="wipe"?2:0)]??"from-left"}:{})}}))
require("fs").writeFileSync(process.argv[1]+"/joins.json",JSON.stringify({size:[1280,720],fps:30,clips}))' "$d"
echo "in $d"

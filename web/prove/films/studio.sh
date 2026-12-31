#!/usr/bin/env bash
# studio.sh DIR CLIPS: a film with a bit of everything for trying the studio's pages. CLIPS is what bench/clips.sh made.
set -euo pipefail
d=$1; c=$(realpath "$2"); mkdir -p "$d"; for x in a b c; do cp "$c/$x.mp4" "$d/$x.mp4"; done; cp "$c/tone.wav" "$d/tone.wav"; cp "$c/s3.png" "$d/photo.png"
cat > "$d/film.json" <<'J'
{"size": [1920, 1080], "fps": 30,
 "clips": [{"id": "bars", "src": "a.mp4", "in": 0, "out": 4}, {"id": "fractal", "src": "b.mp4", "in": 1, "out": 6, "transition": "fade"}, {"id": "life", "src": "c.mp4", "in": 0, "out": 4}, {"id": "photo", "src": "photo.png", "duration": 3}],
 "layers": [{"id": "inset", "type": "video", "src": "c.mp4", "start": 1, "end": 5, "box": [1300, 90, 520, 292], "radius": 24}, {"id": "title", "type": "text", "text": "A film for trying things", "start": 0.5, "end": 4, "at": "top", "enter": "rise"}],
 "audio": [{"id": "music", "src": "tone.wav", "volume": 0.5, "fadeOut": 1}]}
J

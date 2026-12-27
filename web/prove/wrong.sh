#!/usr/bin/env bash
# wrong.sh DIR: timelines with mistakes, for words.ts. They use the footage of footage.sh.
set -euo pipefail
cd "$1"; echo hello > notes.txt
put() { printf '%s\n' "$2" > "wrong-$1.json"; }
put json '{"clips": [{"src": "a.mp4" "in": 2}]}'
put kinds '{"size": [1081, 1920], "fps": 29.97, "clips": [{"src": "a.mp4", "inn": 2, "zoom": "big"}, {"src": "a.mp4", "in": 14}, {"src": "a.mp4", "out": 99, "speed": "fast"}], "layers": [{"type": "txt", "text": "Hi"}, {"type": "text"}, {"text": "no type"}]}'
put files '{"clips": [{"src": "aa.mp4"}, {"src": "notes.txt"}, {"src": "music.mp3"}, {"src": "photo.png"}], "layers": [{"type": "image", "src": "nothing.png"}, {"type": "video", "src": "photo.png"}, {"type": "captions", "src": "gone.json"}], "audio": [{"src": "silent.mp4"}]}'
put names '{"clips": [{"id": "one", "src": "a.mp4", "out": 3, "look": "golden-huor"}, {"id": "one", "src": "a.mp4", "out": 2, "transition": {"type": "slide", "duration": 5}}], "layers": [{"type": "text", "text": "Hi", "clip": "on", "color": "blurple", "font": "Nonesuch"}, {"id": "a b", "type": "text", "text": "x", "start": 40}, {"type": "captions", "src": "words.json", "of": "b.mp4", "hide": ["titel"]}]}'
put wide '{"size": [1080, 1920], "clips": [{"src": "a.mp4", "out": 6}], "layers": [{"type": "text", "text": "Donaudampfschifffahrtsgesellschaft", "size": 120}, {"type": "text", "text": "Down here", "at": [540, 1880]}, {"type": "captions", "src": "words.json", "start": 11}, {"type": "video", "src": "b.mp4", "in": 9, "end": 5}, {"type": "text", "text": "Named", "font": "DejaVu Sans", "weight": 400}]}'
put caption '{"clips": [{"src": "a.mp4", "out": 6}], "layers": [{"type": "captions", "src": "photo.svg"}, {"type": "captions", "src": "notes.txt"}, {"type": "html", "html": "<img src=nope.png><p>x</p>", "src": "card.html"}, {"type": "html", "html": "<img src=\"nope.png\">"}]}'

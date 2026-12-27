#!/usr/bin/env bash
# footage.sh DIR [SECONDS]: footage that can be measured. Twelve squares in the top left corner hold the frame's number in black and white, and every
# whole second beeps for 60 ms at a pitch that says which second it is: 500 Hz and 50 more for each.
set -euo pipefail
d=$1; t=${2:-12}; mkdir -p "$d"
squares() { local s=$1 k o; o="drawbox=x=0:y=0:w=$((s * 12)):h=$s:color=black:t=fill"; for k in 0 1 2 3 4 5 6 7 8 9 10 11; do o+=",drawbox=x=$((k * s)):y=0:w=$s:h=$s:color=white:t=fill:enable='gt(mod(floor(n/$((1 << k)))\,2)\,0)'"; done; echo "$o"; }
beeps="aevalsrc='0.02*sin(2*PI*150*t)+if(lt(mod(t\,1)\,0.06)\,0.6*sin(2*PI*(500+50*floor(t))*mod(t\,1))\,0)':s=48000:d=$t"
make() { # name size fps more
  ffmpeg -nostdin -v error -y -f lavfi -i "testsrc2=s=$2:r=$3" -f lavfi -i "$beeps" -t "$t" -vf "$(squares "$(( ${2%x*} / 24 ))")" -map 0:v -map 1:a -c:v libx264 -crf 18 -preset veryfast -g 60 -pix_fmt yuv420p -c:a aac -b:a 160k "${@:4}" "$d/$1"; }
make a.mp4 1920x1080 30 &
make b.mp4 1280x720 25 &
make c.mp4 1920x1080 60000/1001 &
wait
ffmpeg -nostdin -v error -y -i "$d/a.mp4" -an -c copy "$d/silent.mp4"
# A phone's upright video: stored lying down, with a note to turn it. The squares are turned too.
ffmpeg -nostdin -v error -y -f lavfi -i "testsrc2=s=1080x1920:r=30" -f lavfi -i "$beeps" -t 8 -vf "$(squares 45),transpose=2" -map 0:v -map 1:a -c:v libx264 -crf 18 -preset veryfast -g 60 -pix_fmt yuv420p -c:a aac "$d/lying.mp4"
ffmpeg -nostdin -v error -y -display_rotation 270 -i "$d/lying.mp4" -c copy "$d/phone.mp4"
# Pictures that start 0.4 s after the sound, as after some cutting tools.
ffmpeg -nostdin -v error -y -itsoffset 0.4 -i "$d/a.mp4" -i "$d/a.mp4" -map 0:v -map 1:a -c copy "$d/late.mkv"
# Speech-like bursts and music, for ducking.
ffmpeg -nostdin -v error -y -f lavfi -i "aevalsrc='0.4*sin(2*PI*300*t)*(0.6+0.4*sin(2*PI*5*t))*between(mod(t\,6)\,1\,3)+0.001*random(0)':s=48000:d=$t" -f lavfi -i "color=0x334455:s=1280x720:r=30" -t "$t" -map 1:v -map 0:a -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac "$d/speech.mp4"
ffmpeg -nostdin -v error -y -f lavfi -i "sine=f=1500:d=30,volume=4" -ar 44100 "$d/music.mp3"
python3 - "$d" "$t" <<'P'
import json, sys
words = "Every word here is said in its own half second so the caption that is lit can be read off the clock".split()
json.dump([{"text": (" " if i else "") + w, "startMs": 500 * i, "endMs": 500 * i + 450, "timestampMs": None, "confidence": None} for i, w in enumerate(words)], open(sys.argv[1] + "/words.json", "w"))
words = words * 7
json.dump([{"text": (" " if i else "") + w, "startMs": 440 * i, "endMs": 440 * i + 400} for i, w in enumerate(words)], open(sys.argv[1] + "/long.json", "w"))
P
rm -f "$d/lying.mp4"

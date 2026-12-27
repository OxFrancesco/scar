#!/usr/bin/env bash
# keep.sh DIR: tries to lose footage and edits, in a folder it makes inside DIR, on copies of the footage made there. Every line has to say ok.
set -uo pipefail
b=$(cd "$(dirname "$0")/.." && pwd)/scar; cd "$1"; w=$(mktemp -d keep.XXXXXX); cp a.mp4 b.mp4 words.json music.mp3 "$w"/; cd "$w"
export SCAR_CACHE=$PWD/cache; bad=0
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "BAD  $1: $2, not $3"; bad=1; fi; }
sum() { cat a.mp4 b.mp4 words.json music.mp3 t.json 2>/dev/null | cksum; }
echo '{"clips": [{"id": "x", "src": "a.mp4", "out": 2}, {"id": "y", "src": "b.mp4", "out": 2}], "layers": [{"type": "captions", "src": "words.json"}], "audio": [{"src": "music.mp3"}]}' > t.json
ln a.mp4 hard.mp4; ln -s b.mp4 soft.mp4; ln -s "$PWD" here; was=$(sum)
no() { local n=$1; shift; "$b" "$@" >/dev/null 2>&1; is "$n is refused" $? 1; }
no "cut over its own footage" cut a.mp4 a.mp4@1-2; no "cut over a hard link to it" cut hard.mp4 a.mp4@1-2; no "render over a soft link to it" render t.json soft.mp4 --draft
no "render over it through a linked folder" render t.json here/a.mp4 --draft; no "render over the timeline" render t.json t.json; no "sound apart over the music" render t.json o.mp4 --separate-audio-to music.mp3
no "both results in one file" render t.json o.mp4 --separate-audio-to o.mp4; no "still over the captions" still t.json 1 words.json --image-format png; no "sheet over footage" sheet t.json a.mp4
no "saving a cut over footage" cut o.mp4 a.mp4@0-1 --save a.mp4; no "saving a cut over a timeline" cut o.mp4 a.mp4@0-1 --save t.json; no "new over the captions" new words.json a.mp4 --captions words.json --force; no "new over a timeline" new t.json a.mp4
# Files that a drawing, a page or an animation names, not the timeline.
ffmpeg -nostdin -v error -i a.mp4 -frames:v 1 in.png; cp in.png set.png; cp in.png deep.png; cp in.png lot.png; mkdir art; cp in.png art/own.png
echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><image href="own.png" width="9" height="9"/><image href="../inner.svg" width="4" height="4"/></svg>' > art/logo.svg
echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><image href="deep.png" width="9" height="9"/><image href="art/logo.svg" width="4" height="4"/></svg>' > inner.svg
echo '{"v": "5.5.0", "fr": 30, "ip": 0, "op": 30, "w": 90, "h": 90, "layers": [], "assets": [{"id": "p", "u": "", "w": 90, "h": 90, "p": "lot.png"}]}' > move.json
echo '{"clips": [{"src": "a.mp4", "out": 1}], "layers": [{"type": "image", "src": "art/logo.svg"}, {"type": "html", "html": "<img src=in.png srcset=\"in.png 1x, set.png 2x\"><scar-lottie src=move.json></scar-lottie>"}]}' > in.json
"$b" still in.json 0 fine.png >/dev/null 2>&1; is "a still beside them works" "$? $(rm fine.png && echo made)" "0 made"
for f in art/own.png deep.png set.png in.png lot.png art/logo.svg; do no "still over $f, which is named inside another file" still in.json 0 $f --image-format png; done
mv set.png gone.png; no "a missing file in srcset" check in.json; mv gone.png set.png; mv deep.png gone.png; no "a missing file two drawings down" check in.json; mv gone.png deep.png; "$b" check in.json >/dev/null; is "with all of them there it's fine" $? 0
# Write-protected results, and names that can't be files.
echo old > safe.mp4; cp t.json safe.json; cp in.png safe.png; chmod 444 safe.*; safe=$(cat safe.* | cksum); ln -s safe.mp4 link.mp4; mkdir dd.mp4
no "render over a protected video" render t.json safe.mp4 --draft; no "the same through a link" render t.json link.mp4 --draft; no "cut over it" cut safe.mp4 a.mp4@0-1; no "sound apart over it" render t.json o.mp4 --separate-audio-to safe.mp4
no "still over a protected picture" still t.json 0 safe.png; no "sheet over it" sheet t.json safe.png; no "new over a protected timeline" new safe.json a.mp4 --force; no "saving a cut over it" cut o.mp4 a.mp4@0-1 --save safe.json --force
no "set on it" set safe.json x.volume 0.5; no "add to it" add safe.json layers '{"type": "text", "text": "Hi"}'; no "rm from it" rm safe.json y; no "split in it" split safe.json 1; is "protected files stay" "$(cat safe.* | cksum) $(stat -c %a safe.json)" "$safe 444"
no "a folder's name as video" render t.json ee.mp4/; no "a folder as video" render t.json dd.mp4; no "a folder's name as a picture" still t.json 0 ee.png/; no "a folder that isn't there" render t.json nowhere/o.mp4
chmod 644 safe.*; rm -r safe.* link.mp4 dd.mp4 art in.png set.png deep.png lot.png inner.svg move.json in.json
is "nothing was lost" "$(sum)" "$was"
echo old > o.mp4; "$b" render t.json o.mp4 --codec nope >/dev/null 2>&1; is "a failed render leaves the old video" "$(cat o.mp4)" old
"$b" render t.json o.mp4 --no-cache --preset veryslow >/dev/null 2>&1 & p=$!; sleep 0.7; kill $p; wait $p 2>/dev/null; is "a stopped render leaves the old video" "$(cat o.mp4)" old
"$b" render t.json o.mp4 --draft --separate-audio-to s.wav >/dev/null; is "a good one replaces it, sound apart" "$(ffprobe -v error -show_entries stream=codec_type -of csv=p=0 o.mp4) $(ffprobe -v error -show_entries stream=codec_type -of csv=p=0 s.wav)" "video audio"
# A long render after --save doesn't keep others from changing timelines beside it.
"$b" cut long.mp4 a.mp4 --save long.json --no-cache --preset veryslow >/dev/null 2>&1 & p=$!; while [ ! -s long.json ]; do sleep 0.02; done
cp t.json p.json; s=$(date +%s%N); "$b" set p.json x.volume 0.5 >/dev/null; ms=$((($(date +%s%N) - s) / 1000000)); kill -0 $p 2>/dev/null; is "a change during a long cut --save waits less than a second, with the render still going" "$? $((ms < 1000))" "0 1"
kill $p 2>/dev/null; wait $p 2>/dev/null; rm -f long.json long.mp4
# Agents read the answer, so it's there as well when the program couldn't give it. The render sits in a group that weighs next to nothing, where systemd can make one.
answer() { python3 -c 'import json, sys; t = sys.stdin.read(); a = json.loads(t); print(a["ok"], len(a["errors"]) > 0)' 2>/dev/null || echo "no answer"; }
long() { "$b" render t.json long.mp4 --no-cache --preset veryslow --json > said.txt 2>/dev/null & p=$!; for i in $(seq 100); do c=$(pgrep -P $p -x edit.main) && return; sleep 0.02; done; }
long; sleep 0.3; if [ -S "${XDG_RUNTIME_DIR:-/none}/systemd/private" ] && systemd-run --user --scope -q -- true 2>/dev/null; then g=$(sed -n 's/^0:://p' /proc/$c/cgroup); is "a render with --json gives way to other programs" "$(($(cat "/sys/fs/cgroup$g/cpu.weight") <= 20))" 1; fi
kill $p; wait $p 2>/dev/null; is "a stopped render with --json says so" "$? $(answer < said.txt)" "143 False True"
long; sleep 0.3; kill -SEGV $c; wait $p 2>/dev/null; is "a crashed render with --json says so" "$? $(answer < said.txt)" "139 False True"
( unset SCAR_CACHE; BLOTION_CACHE=$PWD/cache/old "$b" render t.json o.mp4 >/dev/null ); is "the cache's old setting counts" "$([ -d cache/old ] && echo yes)" yes
rm -f said.txt long.mp4
lost=0; for i in $(seq 20); do cp t.json p.json; "$b" set p.json x.volume 0.5 >/dev/null & "$b" set p.json y.volume 0.5 >/dev/null & "$b" add p.json layers '{"type": "text", "text": "Hi"}' >/dev/null & "$b" split p.json 1 >/dev/null & wait
  python3 -c 'import json; t = json.load(open("p.json")); assert t["clips"][0]["volume"] == t["clips"][-1]["volume"] == 0.5 and len(t["layers"]) == 2 and len(t["clips"]) == 3' 2>/dev/null || lost=$((lost + 1)); done
is "edits lost in 20 rounds of four at once" $lost 0
chmod 664 p.json; ln -s p.json q.json; "$b" set q.json x.speed 2 >/dev/null; is "permissions and links stay" "$(stat -c %a p.json) $(readlink q.json)" "664 p.json"
is "no litter" "$(ls -A | grep -vE '^(a|b|hard|soft|o)\.mp4$|^(t|p|q|words)\.json$|^music.mp3$|^s.wav$|^here$|^cache$')" ""
cd ..; [ $bad = 0 ] && rm -r "$w"; exit $bad

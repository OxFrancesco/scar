#!/usr/bin/env bash
# keep.sh DIR: tries to lose footage and edits, in a folder it makes inside DIR, on copies of the footage made there. Every line has to say ok.
set -uo pipefail
b=$(cd "$(dirname "$0")/.." && pwd)/blotion; cd "$1"; w=$(mktemp -d keep.XXXXXX); cp a.mp4 b.mp4 words.json music.mp3 "$w"/; cd "$w"
export BLOTION_CACHE=$PWD/cache; bad=0
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "BAD  $1: $2, not $3"; bad=1; fi; }
sum() { cat a.mp4 b.mp4 words.json music.mp3 t.json 2>/dev/null | cksum; }
echo '{"clips": [{"id": "x", "src": "a.mp4", "out": 2}, {"id": "y", "src": "b.mp4", "out": 2}], "layers": [{"type": "captions", "src": "words.json"}], "audio": [{"src": "music.mp3"}]}' > t.json
ln a.mp4 hard.mp4; ln -s b.mp4 soft.mp4; ln -s "$PWD" here; was=$(sum)
no() { local n=$1; shift; "$b" "$@" >/dev/null 2>&1; is "$n is refused" $? 1; }
no "cut over its own footage" cut a.mp4 a.mp4@1-2; no "cut over a hard link to it" cut hard.mp4 a.mp4@1-2; no "render over a soft link to it" render t.json soft.mp4 --draft
no "render over it through a linked folder" render t.json here/a.mp4 --draft; no "render over the timeline" render t.json t.json; no "sound apart over the music" render t.json o.mp4 --separate-audio-to music.mp3
no "both results in one file" render t.json o.mp4 --separate-audio-to o.mp4; no "still over the captions" still t.json 1 words.json; no "sheet over footage" sheet t.json a.mp4
no "saving a cut over footage" cut o.mp4 a.mp4@0-1 --save a.mp4; no "saving a cut over a timeline" cut o.mp4 a.mp4@0-1 --save t.json; no "new over the captions" new words.json a.mp4 --captions words.json --force; no "new over a timeline" new t.json a.mp4
is "nothing was lost" "$(sum)" "$was"
echo old > o.mp4; "$b" render t.json o.mp4 --codec nope >/dev/null 2>&1; is "a failed render leaves the old video" "$(cat o.mp4)" old
"$b" render t.json o.mp4 --no-cache --preset veryslow >/dev/null 2>&1 & p=$!; sleep 0.7; kill $p; wait $p 2>/dev/null; is "a stopped render leaves the old video" "$(cat o.mp4)" old
"$b" render t.json o.mp4 --draft --separate-audio-to s.wav >/dev/null; is "a good one replaces it, sound apart" "$(ffprobe -v error -show_entries stream=codec_type -of csv=p=0 o.mp4) $(ffprobe -v error -show_entries stream=codec_type -of csv=p=0 s.wav)" "video audio"
lost=0; for i in $(seq 20); do cp t.json p.json; "$b" set p.json x.volume 0.5 >/dev/null & "$b" set p.json y.volume 0.5 >/dev/null & "$b" add p.json layers '{"type": "text", "text": "Hi"}' >/dev/null & "$b" split p.json 1 >/dev/null & wait
  python3 -c 'import json; t = json.load(open("p.json")); assert t["clips"][0]["volume"] == t["clips"][-1]["volume"] == 0.5 and len(t["layers"]) == 2 and len(t["clips"]) == 3' 2>/dev/null || lost=$((lost + 1)); done
is "edits lost in 20 rounds of four at once" $lost 0
chmod 664 p.json; ln -s p.json q.json; "$b" set q.json x.speed 2 >/dev/null; is "permissions and links stay" "$(stat -c %a p.json) $(readlink q.json)" "664 p.json"
# The working folder of the stopped render (.blotion.XXXXXX) is the library's to clear away.
is "no litter" "$(ls -A | grep -vE '^\.blotion\.|^(a|b|hard|soft|o)\.mp4$|^(t|p|q|words)\.json$|^music.mp3$|^s.wav$|^here$|^cache$')" ""
cd ..; [ $bad = 0 ] && rm -r "$w"; exit $bad

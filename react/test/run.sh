#!/usr/bin/env bash
# run.sh: checks the JavaScript half of React support in Scar's own engine. Run ./setup.sh react first.
set -euo pipefail
cd "$(dirname "$0")/../.."; mkdir -p out; d=$(mktemp -d "$PWD/out/.suite.XXXXXX"); trap 'rm -rf "$d"' EXIT
player=${PLAYER:-$PWD/out/reactor}; [ -n "${PLAYER:-}" ] || blood build react.main -o "$player" >&2
bad() { echo "failed: $*" >&2; exit 1; }
node react/bundle.mjs react/test/suite.js "$d/suite"
"$player" info -- "$d/suite" >/dev/null
# What was compiled lies beside the script. A spoiled one, or one of another script, is made again.
again() { "$player" info -- "$d/suite" >/dev/null 2>&1 || bad "$1"; cmp -s "$d/app.jsc" "$d/suite/app.jsc" || bad "$1, and it wasn't made again"; }
[ -s "$d/suite/app.jsc" ] || bad "the compiled script isn't kept"; cp "$d/suite/app.jsc" "$d/app.jsc"
printf XXXXXXXX | dd of="$d/suite/app.jsc" bs=1 seek=90000 conv=notrunc status=none; again "a compiled script with other bytes in it stops the player"
head -c 5000 "$d/app.jsc" > "$d/suite/app.jsc"; again "half a compiled script stops the player"
cp "$d/suite/page.jsc" "$d/suite/app.jsc"; again "the compiled code of another script is used"
rm "$d/suite/app.jsc"; mkdir "$d/suite/app.jsc"; "$player" info -- "$d/suite" >/dev/null 2>&1 || bad "without a place for compiled code the player stops"; rmdir "$d/suite/app.jsc"

# Scenes with timers that never stop, and with pictures that lie beside other files.
p=$d/public; mkdir -p "$p/art" "$p/cards/in"; q="ffmpeg -nostdin -v error -y"
$q -f lavfi -i color=white:s=64x64 -frames:v 1 "$p/art/white square.svg.png"; $q -f lavfi -i color=white:s=64x64 -frames:v 1 "$p/cards/in/white.png"
svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
echo "$svg<image href=\"in/b.svg\" width=\"64\" height=\"64\"/></svg>" > "$p/cards/card.svg"
echo "$svg<image href=\"white.png\" width=\"64\" height=\"64\"/><image href=\"../card.svg\" width=\"64\" height=\"64\"/></svg>" > "$p/cards/in/b.svg"
echo "$svg<rect width=\"64\" height=\"64\"><set attributeName=\"fill\" to=\"white\" begin=\"1s\"/></rect></svg>" > "$p/cards/moving.svg"
# From a folder of its own, as a project has.
cp react/test/restless.js "$d/restless.js"; node react/bundle.mjs "$d/restless.js" "$d/scenes"
light() { $q -i "$1" ${2:-} -frames:v 1 -vf scale=1:1 -pix_fmt gray -f rawvideo - | od -An -tu1 | tr -d ' '; }
for id in Every Loop Late Art Card; do
  timeout 20 "$player" still 0 "$d/a.png" --comp $id -- "$d/scenes" >/dev/null || bad "$id has no first frame"
  [ "$(light "$d/a.png")" -gt 240 ] || bad "$id isn't white"
done
why=$(timeout 20 "$player" still 0 "$d/a.png" --comp Never -- "$d/scenes" 2>&1) && bad "a wait that never ends goes unnoticed"
[[ $why == *'delayRender("never")'* ]] || bad "$why"
# Its text never changes, so the dry run has to know that the drawing does.
timeout 40 "$player" render "$d/a.mp4" --comp Moving -- "$d/scenes" >/dev/null
[ "$(light "$d/a.mp4")" -lt 20 ] && [ "$(light "$d/a.mp4" "-ss 1.5")" -gt 230 ] || bad "a moving drawing stands still"
# A video on a canvas shows the picture asked for, also just before a keyframe.
$q -f lavfi -i testsrc2=s=64x36:r=30:d=5 -pix_fmt yuv420p -c:v libx264 -g 60 -x264-params open-gop=1 "$p/near.mp4"; $q -i "$p/near.mp4" -c:v libx264 -qp 0 -g 1 "$p/keys.mp4"
for id in Near AllKeys; do timeout 40 "$player" render "$d/$id.mkv" --codec ffv1 --muted --frames 0-7 --comp $id -- "$d/scenes" >/dev/null; $q -i "$d/$id.mkv" -f framemd5 "$d/$id.md5"; done
[ "$(grep -vc '^#' "$d/Near.md5")" = 8 ] && cmp -s "$d/Near.md5" "$d/AllKeys.md5" || bad "a video on a canvas shows another picture than the one asked for"
PLAYER=$player bash react/test/holes.sh
echo "8 scenes passed"

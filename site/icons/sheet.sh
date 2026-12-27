#!/usr/bin/env bash
# sheet.sh OUT.png: the three icons at 512, 64, 32 and 16 px on white and on #111214. Needs rsvg-convert and ImageMagick.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
for bg in '#ffffff' '#111214'; do n=${bg#\#}
  for i in slit slice drop; do
    for s in 512 64 32 16; do rsvg-convert -w $s -h $s "$here/$i.svg" -o "$t/$i-$s.png"; done
    magick -size 760x592 "xc:$bg" "$t/$i-512.png" -geometry +40+40 -composite "$t/$i-64.png" -geometry +600+40 -composite "$t/$i-32.png" -geometry +616+150 -composite "$t/$i-16.png" -geometry +624+228 -composite "$t/$n-$i.png"
  done
  magick "$t/$n-slit.png" "$t/$n-slice.png" "$t/$n-drop.png" +append "$t/$n.png"
done
magick "$t/ffffff.png" "$t/111214.png" -append "$1"

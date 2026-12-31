#!/usr/bin/env bash
# render.sh [NAME...]: renders the videos on the page and their first pictures into ../public/videos. Without a name it does all of them.
# Needs ./setup.sh and ./setup.sh react to have run. `morning` also needs npm and Chrome, because Remotion renders it too.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); o=$root/out/site; to=$here/../public/videos; mkdir -p "$o" "$to"
[ ! -x "$HOME/.blood/toolchains/v0.0.19/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.19:$PATH
# Blood builds what is in one workspace, so the library and these folders are copied into one of their own. The lock is for several of these scripts at once.
w=$o/workspace
program() { (
  flock 9; [ -x "$o/$1" ] && [ -z "${AGAIN:-}" ] && exit; mkdir -p "$w"
  for p in "$root"/scar "$root"/pkg "$here"/reel "$here"/hello "$here"/clips; do rm -rf "${w:?}/${p##*/}"; cp -r "$p" "$w/"; done
  echo 'Workspace { members: ["reel", "hello", "clips", "scar", "pkg/svg", "pkg/xml", "pkg/color", "pkg/image", "pkg/noise", "pkg/verify"] }' > "$w/workspace.blood"
  cd "$w" && blood build "$1.main" -o "$o/$1"
) 9> "$o/lock"; }
still() { ffmpeg -nostdin -v error -y -i "$to/$1.mp4" -vf "select=eq(n\,$2)" -frames:v 1 -c:v libwebp -quality "${3:-72}" "$to/$1.webp"; }
font() { [ -f "$o/inter-$1.ttf" ] || "$root/scar.sh" font Inter "$1" "$o/inter-$1.ttf"; }
clip() { program clips; "$o/clips" render "$o/$1.mp4" --comp "$1" --crf 10 --scale 1.3334; }
small=(--preset slow --crf)
[ $# -gt 0 ] || set -- reel space board boat lighthouse hello day morning
for v in "$@"; do case $v in
  reel) program reel; "$o/reel" render "$to/reel.mp4" "${small[@]}" 29; still reel 0 60;;
  space) "$root/scar.sh" render space.main "$to/space.mp4" "${small[@]}" 34 --scale 0.8334; still space 168 60;;
  board) "$root/scar.sh" render board.main "$to/board.mp4" "${small[@]}" 29 --scale 0.8334; still board 120;;
  # The first pictures of the films behind the headline are the ones page/main.blood starts them at, because an iPhone shows them until the film runs.
  # The two that fill the screen are cut out of the square clips.
  boat|lighthouse) clip $v; printf '{"size": [1600, 1000], "clips": [{"src": "%s.mp4"}]}\n' $v > "$o/$v.json"; "$root/edit/scar" render "$o/$v.json" "$to/$v.mp4" --crf 25; still $v 0;;
  hello) program hello; font 700; "$o/hello" render "$to/hello.mp4" "${small[@]}" 24 -- "$o/inter-700.ttf"; still hello 47;;
  # The same edit twice, the second time with one title changed.
  day) for c in boat train lighthouse; do [ -f "$o/$c.mp4" ] || clip $c; done; cp "$here/day.json" "$o/"; "$root/edit/scar" render "$o/day.json" "$to/day.mp4" --crf 23; still day 30
    cp "$here/day.json" "$o/later.json"; "$root/edit/scar" set "$o/later.json" 'layers[0].text' "Out at nine"; "$root/edit/scar" render "$o/later.json" "$to/later.mp4" --crf 23;;
  # Remotion above, Scar below, in one file, so the two halves can't drift apart.
  morning) p=$here/morning; font 600; mkdir -p "$p/public"; cp "$o/inter-600.ttf" "$p/public/inter.ttf"; (cd "$p" && { [ -d node_modules ] || npm install --no-audit --no-fund; } && npx remotion render src/index.tsx Morning "$o/morning-remotion.mp4" --codec=h264 --crf=14 --x264-preset=veryfast --color-space=bt709 --log=error)
    "$root/scar.sh" react "$p/src/index.tsx" render "$o/morning-scar.mp4" --comp Morning
    ffmpeg -nostdin -v info -i "$o/morning-scar.mp4" -i "$o/morning-remotion.mp4" -lavfi ssim -f null - 2>&1 | tail -1
    ffmpeg -nostdin -v error -y -i "$o/morning-remotion.mp4" -i "$o/morning-scar.mp4" -filter_complex vstack -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -movflags +faststart -an "$to/morning.mp4"; still morning 150;;
  *) echo "there is no $v" >&2; exit 2;;
esac; done
ls -l "$to"

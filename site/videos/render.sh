#!/usr/bin/env bash
# render.sh [NAME...]: renders the videos on the page and their first pictures into ../public/videos. Without a name it does all of them.
# Needs ./setup.sh and ./setup.sh react to have run, and npm for the React example.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); o=$root/out/site; to=$here/../public/videos; mkdir -p "$o" "$to"
[ ! -x "$HOME/.blood/toolchains/v0.0.19/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.19:$PATH
# Blood builds what is in one workspace, so the library and these folders are copied into one of their own.
w=$o/workspace; mkdir -p "$w"; for p in blotion pkg; do rm -rf "${w:?}/$p"; cp -r "$root/$p" "$w/"; done; for p in reel hello clips; do rm -rf "${w:?}/$p"; cp -r "$here/$p" "$w/"; done
echo 'Workspace { members: ["reel", "hello", "clips", "blotion", "pkg/svg", "pkg/xml", "pkg/color", "pkg/image", "pkg/noise", "pkg/verify"] }' > "$w/workspace.blood"
program() { (cd "$w" && blood build "$1.main" -o "$o/$1"); }
still() { ffmpeg -nostdin -v error -y -i "$to/$1.mp4" -vf "select=eq(n\,$2)" -frames:v 1 -c:v libwebp -quality "${3:-72}" "$to/$1.webp"; }
small=(--preset slow --crf)
[ $# -gt 0 ] || set -- reel hello day report space board
for v in "$@"; do case $v in
  reel) program reel; "$o/reel" render "$to/reel.mp4" "${small[@]}" 28 --scale 0.8; still reel 100 60;;
  hello) program hello; [ -f "$o/inter.ttf" ] || "$root/blotion.sh" font Inter 700 "$o/inter.ttf"; "$o/hello" render "$to/hello.mp4" "${small[@]}" 24 -- "$o/inter.ttf"; still hello 47;;
  day) program clips; for c in boat train lighthouse; do "$o/clips" render "$o/$c.mp4" --comp $c --crf 12; done; cp "$here/day.json" "$o/"; "$root/edit/blotion" render "$o/day.json" "$to/day.mp4" --crf 23; still day 30;;
  report) (cd "$root/examples/react" && [ -d node_modules ] || npm install --no-audit --no-fund); "$root/blotion.sh" react "$root/examples/react/src/index.tsx" render "$to/report.mp4" --comp Report "${small[@]}" 22 --scale 0.5; still report 150;;
  space) "$root/blotion.sh" render space.main "$to/space.mp4" "${small[@]}" 32 --scale 0.5; still space 290;;
  board) "$root/blotion.sh" render board.main "$to/board.mp4" "${small[@]}" 28 --scale 0.5; still board 410;;
  *) echo "there is no $v" >&2; exit 2;;
esac; done
ls -l "$to"

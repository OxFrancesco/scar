#!/usr/bin/env bash
# scar.sh render|still|sequence|studio|info|benchmark ENTRY ... : builds a video program and runs it. ENTRY is a package's main, such as titles.main.
#   scar.sh render titles.main out.mp4 --crf 18 -- FONT.ttf
#   scar.sh still titles.main 30 frame.png -- FONT.ttf
#   scar.sh studio titles.main -- FONT.ttf        (rebuilds when a .blood file changes)
#   scar.sh render titles.main out.gif -- FONT.ttf
#   scar.sh benchmark titles.main --runs 3 -- FONT.ttf
#   scar.sh font "Inter" 600 inter-600.ttf       (from Google Fonts)
#   scar.sh emoji 🔥 fire.json                    (an animated emoji as a Lottie file, by Google, CC BY 4.0)
#   scar.sh react src/index.tsx render out.mp4 --comp Main --props '{"title": "Hi"}'   (a Remotion project, written in React; also still, sequence, studio and info)
#   scar.sh whisper talk.wav talk.json base.en   (words with their times, as captions; builds whisper.cpp the first time)
# To edit a video without writing a program, use edit/scar, which setup.sh links into ~/.local/bin.
# Everything after ENTRY goes to the program, which can also be run by itself once it's built, from out/bin.
set -euo pipefail
# The version of Blood this is written for, whichever one is the default here.
[ ! -x "$HOME/.blood/toolchains/v0.0.19/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.19:$PATH
# Settings under the old name still count.
for v in READ PUBLIC KEY; do old=BLOTION_$v; new=SCAR_$v; [ -n "${!new+x}" ] || [ -z "${!old+x}" ] || export "$new=${!old}"; done
die() { echo "scar: $*" >&2; exit 1; }
[ $# -ge 2 ] || { sed -n '2,13p' "$0" | cut -c3-; exit 2; }
verb=$1; entry=$2; shift 2
if [ "$verb" = font ]; then
  weight=${1:-400}; out=${2:-$entry-$weight.ttf}
  # A client that names no browser is given plain TrueType, one file for each weight.
  url=$(curl -fsSL -A scar --get --data-urlencode "family=$entry:wght@$weight" https://fonts.googleapis.com/css2 | grep -oE 'https://[^)]*\.ttf' | head -1) || true
  [ -n "$url" ] || die "Google Fonts has no $entry in weight $weight"
  curl -fsSL "$url" -o "$out"; echo "$out"; exit
fi
if [ "$verb" = emoji ]; then
  out=${1:-emoji.json}
  code=$(python3 -I -c 'import sys; print("_".join(f"{ord(c):x}" for c in sys.argv[1] if ord(c) != 0xfe0f))' "$entry")
  curl -fsSL "https://fonts.gstatic.com/s/e/notoemoji/latest/$code/lottie.json" -o "$out" || die "there is no animated $entry"
  echo "$out"; exit
fi
[ "$verb" != whisper ] || exec bash "$(dirname "$0")/tools/whisper.sh" "$entry" "$@"
root=$(cd "$(dirname "$0")" && pwd); bin=$root/out/bin/$entry; mkdir -p "$root/out/bin"
if [ "$verb" = react ]; then
  # A project gets a folder of its own under out/react, with its bundle and what it fetched from the web.
  # The player is only built when Scar itself changed.
  [ -s "$root/react/quickjs/quickjs-amalgam.c" ] && [ -d "$root/react/tools/node_modules" ] || die "React projects need a few more things: run ./setup.sh react"
  src=$(realpath -e "$entry" 2>/dev/null) || die "there is no $entry"; [ $# -ge 1 ] || die "render, still, sequence, studio or info?"
  what=$1; shift; dir=$root/out/react/$(basename "$(dirname "$(dirname "$src")")")-$(printf %s "$src" | cksum | cut -d' ' -f1); bin=$root/out/bin/react.main; mkdir -p "$dir"
  mark=$(cd "$root" && cat scar/*.blood scar/*.[ch] react/*.blood react/*.c react/quickjs/.version workspace.blood | cksum)
  if [ "$(cat "$bin.mark" 2>/dev/null)" != "$mark" ] || ! [ -x "$bin" ]; then
    echo "scar: building the player, once" >&2; (cd "$root" && blood build react.main -o "$bin.new" >&2) || die "the player doesn't build"; mv -f "$bin.new" "$bin"; printf %s "$mark" > "$bin.mark"
  fi
  # Pictures of a run that was stopped half-way.
  find "$dir/cache" -name 'px-*' -mmin +60 -delete 2>/dev/null || true
  if [ "$what" = studio ]; then
    node "$root/react/bundle.mjs" "$src" "$dir" --watch & watch=$!; pid=; key=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n'); seen=
    trap 'kill $watch ${pid:-} 2>/dev/null' EXIT; trap 'exit 0' INT TERM
    while sleep 0.3; do
      kill -0 "$watch" 2>/dev/null || die "the project doesn't bundle"
      now=$(cat "$dir/stamp" 2>/dev/null || true); [ -n "$now" ] && [ "$now" != "$seen" ] || continue
      [ -z "$pid" ] || { kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }
      seen=$now; SCAR_KEY=$key "$bin" studio "$@" -- "$dir" & pid=$!
    done
  fi
  node "$root/react/bundle.mjs" "$src" "$dir" || die "the project doesn't bundle"
  verb=$what; set -- "$@" -- "$dir"; ready=1
fi
build() { (cd "$root" && blood build "$entry" -o "$bin.new" >&2) && mv -f "$bin.new" "$bin"; }
[ -n "${ready:-}" ] || build || die "$entry doesn't build"
case $verb in
  render)
    out=${1:-}; [ -n "$out" ] || die "where to?"
    if [ "${out##*.}" = gif ]; then
      # GIF colours are picked from the whole video, so it goes through a lossless copy first.
      # --number-of-gif-loops 0 plays once, 1 twice. Without it the GIF goes on for ever.
      shift; loop=0; rest=(); own=1
      while [ $# -gt 0 ]; do
        case "$own$1" in
          1--) own=0; rest+=("$1") ;;
          1--number-of-gif-loops) loop=$2; shift; [ "$loop" -gt 0 ] || loop=-1 ;;
          1--number-of-gif-loops=*) loop=${1#*=}; [ "$loop" -gt 0 ] || loop=-1 ;;
          *) rest+=("$1") ;;
        esac; shift
      done
      set -- "${rest[@]}"; tmp=$(mktemp -d "$(dirname "$out")/.gif.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
      "$bin" render "$tmp/a.mkv" --muted --codec ffv1 --pixel-format yuv444p "$@"
      ffmpeg -nostdin -v error -y -i "$tmp/a.mkv" -filter_complex "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a" -loop "$loop" "$out"; echo "$out"
    else exec "$bin" render "$@"; fi ;;
  benchmark)
    runs=3; [ "${1:-}" != --runs ] || { runs=$2; shift 2; }
    tmp=$(mktemp -d "$root/out/.bench.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
    for i in $(seq "$runs"); do /usr/bin/time -f "run $i: %e s, %U s of CPU" "$bin" render "$tmp/a.mp4" "$@" >/dev/null; done ;;
  studio)
    stamp() { find "$root" -name '*.blood' -not -path '*/pkg/*' -not -path '*/.blood/*' -printf '%T@ %p\n' | sort | md5sum; }
    pid=; trap '[ -z "$pid" ] || kill "$pid" 2>/dev/null' EXIT; trap 'exit 0' INT TERM
    # The same key after every rebuild, so the open page finds its way back.
    key=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
    SCAR_KEY=$key "$bin" studio "$@" & pid=$!; seen=$(stamp)
    while sleep 0.5; do
      now=$(stamp); [ "$now" != "$seen" ] || continue
      seen=$now; if build; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; SCAR_KEY=$key "$bin" studio "$@" & pid=$!; fi
    done ;;
  still|sequence|info) exec "$bin" "$verb" "$@" ;;
  *) die "unknown command $verb" ;;
esac

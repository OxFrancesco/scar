#!/usr/bin/env bash
# same.sh sums FILE | same.sh check FILE: renders the footage's timelines without loss, several at a time, and writes down or compares a sum over every decoded
# picture and all of the sound. Write the sums with an earlier version. A timeline without new settings has to come out bit for bit as before. The finished
# files can't be compared themselves: how the encoder cuts them into pieces depends on how busy the computer is.
set -euo pipefail
how=$1; file=$(realpath -m "$2"); scar=${SCAR:-$(cd "$(dirname "$0")/../.." && pwd)/edit/scar}; cd "$(dirname "$scar")/.."; all=(mixed ten hard tel joins looks duck type); d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; export scar d
one() { "$scar" render "out/prove/$1.json" "$d/$1.mp4" --no-cache --crf 0 >/dev/null 2>&1 || { echo "$1 fails"; exit 0; }; echo "$1 $(ffmpeg -v error -i "$d/$1.mp4" -f framemd5 - | md5sum | cut -d' ' -f1)"; rm -f "$d/$1.mp4"; }
export -f one; "$scar" check out/prove/mixed.json >/dev/null; printf '%s\n' "${all[@]}" | xargs -P 5 -I{} bash -c 'one {}' | sort > "$d/sums"
if [ "$how" = sums ]; then cp "$d/sums" "$file"; cat "$file"; elif diff "$file" "$d/sums"; then echo "ok   $(wc -l < "$file") timelines are bit for bit as before"; else echo "BAD  the lines above differ"; exit 1; fi

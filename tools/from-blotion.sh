#!/usr/bin/env bash
# from-blotion.sh FOLDER: makes a video program written for Blotion, Scar's name until December 2026, ready for Scar. Prints what it changes.
# It rewrites the package's name in .blood files, and nothing else. Run it on a copy, or in a folder that git looks after.
set -euo pipefail
[ $# = 1 ] && [ -d "$1" ] || { sed -n '2,3p' "$0" | cut -c3-; exit 2; }
found=$(grep -rlE --include='*.blood' '\<blotion\>' "$1" || true); [ -n "$found" ] || { echo "nothing in $1 names Blotion" >&2; exit; }
printf '%s\n' "$found" | while IFS= read -r f; do sed -i -E 's/\<blotion\>/scar/g' "$f"; echo "$f"; done

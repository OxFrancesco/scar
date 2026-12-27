#!/usr/bin/env bash
# Scar was called Blotion until December 2026. This keeps old scripts going.
exec "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/scar.sh" "$@"

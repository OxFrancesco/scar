#!/usr/bin/env bash
# build.sh: the website into dist/. Blood writes the pages, and the cutting becomes WebAssembly. Blood downloads the version in workspace.blood the first time.
#   bunx wrangler dev                                                                  to look at it
#   CLOUDFLARE_ACCOUNT_ID=157a8b025a13404b16f11ad7078e53f1 bunx wrangler deploy         to publish it
set -euo pipefail
cd "$(dirname "$0")"; export BLOOD_TOOLCHAIN_AUTO=1; o=../out/site; mkdir -p "$o"
[ ! -x "$HOME/.blood/toolchains/v0.0.26/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.26:$PATH
blood build cut --emit cdylib --target wasm32-unknown-unknown -o "$o/cut.wasm" & blood build page.main -o "$o/page" & wait %1; wait %2
rm -rf dist; mkdir dist; "$o/page" dist "$o/cut.wasm"; du -sh dist | cut -f1; ls -l dist/a | awk 'NR > 1 { print $5, $9 }'

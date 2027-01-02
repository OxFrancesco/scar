#!/usr/bin/env bash
# build.sh: the website into dist/. Blood writes the pages, and the cutting becomes WebAssembly. Blood downloads the version in workspace.blood the first time.
#   bunx wrangler dev                                                                  to look at it
#   CLOUDFLARE_ACCOUNT_ID=157a8b025a13404b16f11ad7078e53f1 bunx wrangler deploy         to publish it
set -euo pipefail
cd "$(dirname "$0")"; export BLOOD_TOOLCHAIN_AUTO=1; o=../out/site; mkdir -p "$o"
[ ! -x "$HOME/.blood/toolchains/v0.0.26/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.26:$PATH
blood build cut --emit cdylib --target wasm32-unknown-unknown -o "$o/cut.wasm" & blood build page.main -o "$o/page" & wait %1; wait %2
rm -rf dist; mkdir dist; "$o/page" dist "$o/cut.wasm"
# The editor, at /edit/. It brings headers of its own, and takes away the ones the rest of the site has. Cloudflare takes files of up to 25 MB, so what
# runs the speech model goes up in halves, and worker.ts puts them together.
for f in core-small core mixer; do [ -s "../web/build/$f.wasm" ] || { echo "web/build/$f.wasm is missing, run web/core/build.sh and web/core/build.sh --no-html" >&2; exit 1; }; done
(cd ../web/app && bun install --frozen-lockfile && bun build.ts > /dev/null); cp -r ../web/app/dist dist/edit; rm dist/edit/_headers
for f in dist/edit/ort/*.wasm; do split -n 2 -a 1 --numeric-suffixes=1 "$f" "$f."; rm "$f"; done
{ echo "/edit/*"; grep '^  ' ../web/app/dist/_headers | sed -E 's/^  ([^:]+):.*/  ! \1/'; grep '^  ' ../web/app/dist/_headers; } >> dist/_headers
du -sh dist | cut -f1; ls -l dist/a | awk 'NR > 1 { print $5, $9 }'

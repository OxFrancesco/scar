#!/usr/bin/env bash
# setup.sh [react]: gets a machine ready to build and run Scar, and links the `scar` command into ~/.local/bin. Safe to run again.
# Debian 13 and Ubuntu 24.04 get their packages here. On Arch, x86-64 or arm64, it only says which are missing and changes nothing by itself.
# With `react` it also fetches what React projects need: Node, esbuild, React, and the QuickJS-ng engine. All but Node are MIT, and so is most of Node.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); blood=0.0.19; export DEBIAN_FRONTEND=noninteractive
arch=; if ! command -v apt-get >/dev/null && command -v pacman >/dev/null; then
  # Libraries have to come from pacman. Tools can come from anywhere, such as a version manager.
  arch=1; need=(ffmpeg freetype2 harfbuzz); tools=(git:git curl:curl clang:clang ld.lld:lld fc-match:fontconfig)
  [ "${1:-}" != react ] || { need+=(mesa libglvnd); tools+=(node:nodejs npm:npm unzip:unzip); }
  missing=$(pacman -T "${need[@]}" | tr '\n' ' ') || true
  for t in "${tools[@]}"; do command -v "${t%%:*}" >/dev/null || missing+="${t##*:} "; done
  [ -z "$missing" ] || { echo "Install these first, then run this again:  sudo pacman -S --needed $missing" >&2; exit 1; }
  [ -n "$(fc-list :lang=en file 2>/dev/null | head -1)" ] || echo "There are no fonts here. For titles and captions:  sudo pacman -S inter-font" >&2
  type -P time >/dev/null || echo "scar.sh benchmark also needs:  sudo pacman -S time" >&2
fi
[ -n "$arch" ] || sudo apt-get update -qq
[ -n "$arch" ] || sudo apt-get install -y -qq git curl ffmpeg time clang-19 lld-19 fontconfig fonts-dejavu-core fonts-lmodern fonts-inter fonts-jetbrains-mono libavcodec-dev libavformat-dev libavfilter-dev libswscale-dev libswresample-dev libfreetype-dev libharfbuzz-dev libwebpdemux2 >/dev/null
if [ "$(cat "$here/pkg/.version" 2>/dev/null)" != "$blood" ] || ! [ -d "$here/pkg/svg" ] || ! [ -x "$HOME/.blood/toolchains/v$blood/blood" ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  git -c advice.detachedHead=false clone -q --depth 1 --branch "v$blood" https://github.com/anomalyco/blood "$tmp/blood"
  sh "$tmp/blood/tools/install/install.sh" --version "$blood" | grep -v '^$'
  # Blood's own packages, from the same version.
  rm -rf "$here/pkg"; mkdir -p "$here/pkg"; for p in svg xml color image noise verify; do cp -r "$tmp/blood/pkg/$p" "$here/pkg/"; done; echo "$blood" > "$here/pkg/.version"
fi
if [ "${1:-}" = react ]; then
  js=0.18.0; sum=6c05066a6b62b483e2ba0f83d7a16688c6958182b214bfd693529434cef84a9e; q=$here/react/quickjs
  command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || [ -n "$arch" ] || sudo apt-get install -y -qq nodejs npm >/dev/null
  [ -n "$arch" ] || sudo apt-get install -y -qq unzip fontconfig libegl-dev libgles-dev libegl1 libgles2 libgl1-mesa-dri >/dev/null
  if [ "$(cat "$q/.version" 2>/dev/null)" != "$js" ]; then
    z=$(mktemp -d)
    curl -fsSL "https://github.com/quickjs-ng/quickjs/releases/download/v$js/quickjs-amalgam.zip" -o "$z/q.zip"
    echo "$sum  $z/q.zip" | sha256sum -c --quiet
    rm -rf "$q"; mkdir -p "$q"; unzip -q -j "$z/q.zip" -d "$q"
    curl -fsSL "https://raw.githubusercontent.com/quickjs-ng/quickjs/v$js/LICENSE" -o "$q/LICENSE"; echo "$js" > "$q/.version"; rm -rf "$z"
  fi
  (cd "$here/react/tools" && npm ci --silent --no-audit --no-fund)
  [ -s "$here/react/tools/fonts.json" ] || curl -fsSL https://fonts.google.com/metadata/fonts | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s.slice(s.indexOf("{"))).familyMetadataList.map((f)=>f.family))))' > "$here/react/tools/fonts.json" || rm -f "$here/react/tools/fonts.json"
fi
# The command goes where most systems look already. A file of somebody else's by that name stays.
# `scar`, and `blotion`, its name until December 2026. Something else of that name stays where it is.
mkdir -p "$HOME/.local/bin"
for name in scar blotion; do
  cmd=$HOME/.local/bin/$name
  if { [ -e "$cmd" ] || [ -L "$cmd" ]; } && { ! [ -L "$cmd" ] || [[ $(readlink "$cmd") != */edit/@(scar|blotion) ]] || { [ -e "$cmd" ] && ! grep -qs 'edits videos from one JSON timeline' "$cmd"; }; }; then
    [ $name = blotion ] || echo "$cmd is there already and isn't Scar's, so it stays. Start $here/edit/scar instead" >&2
  else ln -sfn "$here/edit/scar" "$cmd"; fi
done
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "Add the scar command to your PATH:  export PATH=\"\$HOME/.local/bin:\$PATH\"" ;; esac
echo "Ready. Add Blood to your PATH:  export PATH=\"\$HOME/.blood/bin:\$PATH\""

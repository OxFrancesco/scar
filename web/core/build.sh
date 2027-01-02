#!/usr/bin/env bash
# build.sh [--no-html]: the core as one WebAssembly file, web/build/core.wasm. Without HTML it's web/build/core-small.wasm, for timelines that have no
# html layer. Needs Blood 0.0.19, node, and in $SCAR_WASM (~/.cache/scar-wasm) wasi-sdk,
# FreeType and HarfBuzz, which it fetches the first time.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); kit=${SCAR_WASM:-$HOME/.cache/scar-wasm}; less=${1:-}; out=$root/web/build/core${less:+-small}.wasm; ws=$root/web/build/ws${less:+-small}; ob=$root/web/build/o
[ ! -x "$HOME/.blood/toolchains/v0.0.19/blood" ] || PATH=$HOME/.blood/toolchains/v0.0.19:$PATH
get() { [ -d "$kit/$1" ] || { mkdir -p "$kit"; echo "fetching $1" >&2; curl -fsSL "$2" -o "$kit/get"; echo "$3  $kit/get" | sha256sum -c --quiet; tar xf "$kit/get" -C "$kit"; rm "$kit/get"; }; }
# The compiler for this computer's processor.
case $(uname -m) in
  aarch64 | arm64) sdk=wasi-sdk-35.0-arm64-linux sum=9f80f1cf1a9fcbcd205a9ac1f0a73b3e979b1f21a91838969429a4fd6401c76d ;;
  *) sdk=wasi-sdk-35.0-x86_64-linux sum=92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72 ;;
esac
get $sdk https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/$sdk.tar.gz $sum
# The versions Debian 13 has, which native renders use.
get freetype-2.13.3 https://download.savannah.gnu.org/releases/freetype/freetype-2.13.3.tar.xz 0550350666d427c74daeb85d5ac7bb353acba5f76956395995311a9c6f063289
get harfbuzz-10.2.0 https://github.com/harfbuzz/harfbuzz/releases/download/10.2.0/harfbuzz-10.2.0.tar.xz 620e3468faec2ea8685d32c46a58469b850ef63040b3565cde05959825b48227
ft=$kit/freetype-2.13.3; hb=$kit/harfbuzz-10.2.0
# FreeType jumps out of a letter with too many edges and tries again in smaller parts. That takes WebAssembly exceptions, in the form every browser knows.
flags="--target=wasm32-wasip1 -O2 -mllvm -wasm-enable-sjlj -mllvm -wasm-use-legacy-eh=true -msimd128 -mbulk-memory -ffunction-sections -fdata-sections -ffile-prefix-map=$kit/= -ffile-prefix-map=$root/="; cc="$kit/$sdk/bin/clang $flags"
mkdir -p "$ob"
if ! [ -s "$ob/type.a" ]; then
  mkdir -p "$ob/ft"
  # Outlines only: TrueType and CFF, with variable fonts, as `type.c` uses them.
  printf '%s\n' 'FT_USE_MODULE( FT_Driver_ClassRec, tt_driver_class )' 'FT_USE_MODULE( FT_Driver_ClassRec, cff_driver_class )' 'FT_USE_MODULE( FT_Module_Class, psaux_module_class )' 'FT_USE_MODULE( FT_Module_Class, psnames_module_class )' 'FT_USE_MODULE( FT_Module_Class, sfnt_module_class )' 'FT_USE_MODULE( FT_Renderer_Class, ft_smooth_renderer_class )' > "$ob/ft/modules.h"
  for f in base/ftsystem base/ftinit base/ftdebug base/ftbase base/ftbitmap base/ftmm base/ftsynth base/ftglyph truetype/truetype cff/cff psaux/psaux psnames/psnames sfnt/sfnt smooth/smooth gzip/ftgzip; do
    $cc -DFT2_BUILD_LIBRARY -DFT_CONFIG_MODULES_H='"'"$ob/ft/modules.h"'"' -I"$ft/include" -w -c "$ft/src/$f.c" -o "$ob/ft/$(basename $f).o" &
  done; wait
  "$kit/$sdk/bin/clang++" $flags -std=c++17 -fno-exceptions -fno-rtti -fno-threadsafe-statics -DHAVE_FREETYPE=1 -DHB_NO_MT -DHB_NO_OPEN -DHB_NO_BUFFER_SERIALIZE -DHB_NO_BUFFER_VERIFY -DHB_NO_BUFFER_MESSAGE -DHB_NO_SETLOCALE -DHB_NO_GETENV -DHB_DISABLE_DEPRECATED -DHB_NO_ATEXIT -DHB_NO_PAINT -DHB_NO_COLOR -DHB_NO_MATH -DHB_NO_META -DHB_NO_NAME -DHB_NO_STYLE -I"$ft/include" -w -c "$hb/src/harfbuzz.cc" -o "$ob/harfbuzz.o"
  "$kit/$sdk/bin/llvm-ar" rcs "$ob/type.a" "$ob"/ft/*.o "$ob/harfbuzz.o"
fi
node "$here/assemble.mjs" "$root" "$ws" $less
node "$here/stubs.mjs" "$root/scar/native.blood" "$root/edit/files.blood" "$here/shelf.c" "$root/scar/type.c" > "$ob/stubs.c"
$cc -std=gnu2x -Wall -I"$root/scar" -I"$ft/include" -I"$hb/src" -c "$here/shelf.c" -o "$ob/shelf.o"
$cc -std=gnu2x -w -c "$ob/stubs.c" -o "$ob/stubs.o"
# Blood brings its own small C library, malloc included, and the rest comes from wasi-libc. Where both have something, Blood's comes first.
lib=$kit/$sdk/share/wasi-sysroot/lib/wasm32-wasip1
# Blood links again only when this script changes, so it carries the sum of what it adds.
printf '#!/bin/sh\n# %s\nexec "%s" "$@" "%s" "%s" "%s" "%s" "%s" "%s" --gc-sections --strip-all --allow-multiple-definition\n' "$(cat "$ob"/{shelf,stubs}.o "$ob/type.a" | cksum)" "$kit/$sdk/bin/wasm-ld" "$ob/shelf.o" "$ob/stubs.o" "$ob/type.a" "$lib/libsetjmp.a" "$lib/libc.a" "$(find "$kit/$sdk/lib/clang" -name libclang_rt.builtins*.a | grep -m1 wasip1/)" > "$ob/ld.sh"; chmod +x "$ob/ld.sh"
(cd "$ws" && BLOOD_WASM_LD=$ob/ld.sh blood build edit --emit cdylib --target wasm32-unknown-unknown --opt "${OPT:-3}" -o "$out")
ls -l "$out" | awk '{print $5, $9}'
# The mixing desk by itself, small enough for the thread that plays sound. It's the same source again, and needs nothing but arithmetic.
desk=$root/web/build/ws-desk${less:+-small}; rm -rf "$desk"; mkdir -p "$desk/scar" "$desk/mixer"; cp "$root"/scar/{mixer,voice}.blood "$desk/scar/"; cp "$here/mixer.blood" "$desk/mixer/"
echo 'Workspace { members: ["scar", "mixer"] }' > "$desk/workspace.blood"; echo 'Package { name: "scar" }' > "$desk/scar/package.blood"
echo 'Package { name: "mixer", entry: "mixer.mixer_new", deps: [Dep { name: "scar" }], ffi: Ffi { symbols: ["mixer_*", "loud_*", "voice_*", "pitch_*"] } }' > "$desk/mixer/package.blood"
(cd "$desk" && BLOOD_WASM_LD=$ob/ld.sh blood build mixer --emit cdylib --target wasm32-unknown-unknown --opt 3 -o "$desk/mixer.wasm") && mv "$desk/mixer.wasm" "$root/web/build/mixer.wasm"
ls -l "$root/web/build/mixer.wasm" | awk '{print $5, $9}'

#!/usr/bin/env bash
# light.sh VIDEO OUT.mp4: a smaller copy of a video that the browser editor shows while somebody edits, because 4K takes a browser long to decode. The
# short side has 1080 pixels at most, every picture keeps its moment, and there's a whole picture every 4, so jumps are quick. Exports never read it.
# Copies are kept in OUT's folder, SCAR_LIGHT_SIZE megabytes of them at most (10000), and the ones used longest ago go first.
set -euo pipefail
die() { echo "scar: $*" >&2; exit 1; }
in=${1:?which video?}; out=${2:?where to?}; dir=$(dirname "$out"); most=${SCAR_LIGHT_SIZE:-10000}
[ -f "$in" ] || die "there is no $in"
mkdir -p "$dir"; exec 9> "$dir/.lock"; flock 9
[ ! -s "$out" ] || { touch "$out"; exit 0; }
find "$dir" -maxdepth 1 -name '.part-*' -mmin +600 -delete
q() { ffprobe -v error -select_streams v:0 -show_entries "stream=$1" -of default=nw=1:nk=1 "$in" | head -1; }
# 3 MB a second at most, and with little grain far less. The disk keeps 5 GB for everybody else.
seconds=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in" | cut -d. -f1); [[ $seconds =~ ^[0-9]+$ ]] || seconds=600; need=$((seconds * 3 + 50))
[ "$need" -le "$most" ] || die "a copy of this video would take $need MB, and $most are for all of them"
held() { du -cm "$dir"/*.mp4 2>/dev/null | tail -1 | cut -f1; }
while h=$(held || true); [ "$((${h:-0} + need))" -gt "$most" ]; do old=$(find "$dir" -maxdepth 1 -name '*.mp4' -printf '%T@ %p\n' | sort -n | head -1 | cut -d' ' -f2-); [ -n "$old" ] || break; rm -f "$old"; done
free=$(df -Pm "$dir" | awk 'NR==2 {print $4}'); [ "$((free - need))" -ge 5000 ] || die "there's too little room on the disk for a smaller copy"
size="scale=w='if(gt(iw,ih),-2,min(1080,iw))':h='if(gt(iw,ih),min(1080,ih),-2)':flags=bilinear"
case $(q color_transfer) in
  # High dynamic range becomes what the native engine makes of it.
  smpte2084|arib-std-b67) look="$size,zscale=t=linear:npl=100:p=bt709,format=gbrpf32le,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p" ;;
  *) # Without a word about its colours, HD and larger is BT.709.
     from=; case $(q color_space) in unknown|''|reserved) from=":in_color_matrix=bt709" ;; esac
     look="$size$from:out_color_matrix=bt709:out_range=tv,format=yuv420p" ;;
esac
part=$dir/.part-$$.mp4; trap 'rm -f "$part"' EXIT; trap 'exit 143' TERM INT HUP
run=(nice -n 19); if [ -S "${XDG_RUNTIME_DIR:-/none}/systemd/private" ] && systemd-run --user --scope -q -p CPUWeight=1 -- true 2>/dev/null; then run=(systemd-run --user --scope -q -p CPUWeight=1 -- nice -n 19); fi
"${run[@]}" ffmpeg -nostdin -v error -y -i "$in" -map 0:v:0 -an -sn -dn -fps_mode passthrough -enc_time_base demux -vf "$look" -c:v libx264 -preset superfast -tune fastdecode -crf 23 -maxrate 24M -bufsize 24M -g 4 -bf 0 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart "$part" 9>&- &
p=$!; trap 'kill -TERM $p 2>/dev/null; wait $p 2>/dev/null; exit 143' TERM INT HUP; wait $p || die "a smaller copy can't be made"
mv -f "$part" "$out"

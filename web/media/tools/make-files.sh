#!/usr/bin/env bash
# Makes the 60-minute 4K test files. Each is a 32-second piece repeated with stream copy, plus an hour of sound with a beep each second.
# The frame number within the piece is burned in twice: as digits for people, and as 14 black or white boxes the page can read.
# Usage: make-files.sh FOLDER FILE
# It keeps one hour-long file at a time: the others in the folder go first. The short pieces stay, so making a file again takes seconds.
set -euo pipefail
mkdir -p "$1"; cd "$1"; FILE=$2
find . -maxdepth 1 -name "*.m[pk][4v]" ! -name "*.piece.mp4" ! -name "$FILE" -delete
SECONDS_IN_PIECE=32 LOOPS=113 HOUR=3616

boxes() {
  local f="drawbox=x=180:y=80:w=1920:h=160:color=gray:t=fill,drawbox=x=200:y=100:w=100:h=120:color=white:t=fill,drawbox=x=320:y=100:w=100:h=120:color=black:t=fill"
  for i in $(seq 0 13); do
    f+=",drawbox=x=$((440 + i * 116)):y=100:w=116:h=120:color=black:t=fill,drawbox=x=$((440 + i * 116)):y=100:w=116:h=120:color=white:t=fill:enable='gte(mod(n\,$((2 << i)))\,$((1 << i)))'"
  done
  f+=",drawbox=x=1600:y=400:w=640:h=360:color=white:t=fill:enable='lt(mod(t\,1)\,0.0999)'"
  f+=",drawtext=text='%{frame_num}':fontsize=300:fontcolor=white:box=1:boxcolor=black:boxborderw=30:x=1500:y=1000"
  echo "$f"
}

[ -f beeps.m4a ] || ffmpeg -v error -y -f lavfi -i "aevalsrc='0.5*sin(2*PI*1000*t)*lt(mod(t,1),0.05)|0.5*sin(2*PI*1000*t)*lt(mod(t,1),0.05)':s=48000:d=$HOUR" -c:a aac -b:a 128k beeps.m4a

# piece NAME FPS BITRATE NOISE codec options...
piece() {
  local name=$1 fps=$2 rate=$3 noise=$4; shift 4
  [ -f "$name.piece.mp4" ] && return
  ffmpeg -v error -y -f lavfi -i "testsrc2=s=3840x2160:r=$fps:d=$SECONDS_IN_PIECE" -vf "format=yuv420p,${noise}$(boxes)${SIZE:+,scale=${SIZE/x/:}}" -b:v "$rate" -maxrate "$rate" -bufsize "$rate" -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv "$@" "$name.piece.mp4"
}
hour() { # NAME OUT options...
  local name=$1 out=$2; shift 2
  ffmpeg -v error -y -stream_loop $((LOOPS - 1)) -i "$name.piece.mp4" -i beeps.m4a -map 0:v -map 1:a -c copy "$@" "$out"
}

case $FILE in
  h264-30.mp4) piece h264-30 30 12M "noise=alls=12:allf=t," -c:v libx264 -preset veryfast -g 30 -bf 2; hour h264-30 $FILE;;
  h264-60*) piece h264-60 60 2M "" -c:v libx264 -preset veryfast -g 120 -bf 3
    if [[ $FILE == *frag* ]]; then hour h264-60 $FILE -movflags +frag_keyframe+empty_moov+default_base_moof; else hour h264-60 $FILE; fi;;
  h264-open.mp4) piece h264-open 30 2M "" -c:v libx264 -preset veryfast -x264-params open-gop=1:keyint=300:min-keyint=20:bframes=3:b-pyramid=normal; hour h264-open $FILE;;
  hevc-30.mp4) piece hevc-30 30 2M "" -c:v libx265 -preset ultrafast -tag:v hvc1 -x265-params "log-level=error:open-gop=1:keyint=60:min-keyint=60:bframes=3"; hour hevc-30 $FILE;;
  hevc-60.mp4) piece hevc-60 60 2M "" -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 -x265-params "log-level=error:open-gop=0:keyint=600:min-keyint=600:bframes=3"; hour hevc-60 $FILE;;
  small-60.mp4) SIZE=1920x1080 piece small-60 60 4M "" -c:v libx264 -preset veryfast -x264-params open-gop=1:keyint=120:bframes=3; hour small-60 $FILE;;
  *) echo "Files: h264-30.mp4 h264-60.mp4 h264-60.mkv h264-60-frag.mp4 h264-open.mp4 hevc-30.mp4 hevc-60.mp4 small-60.mp4" >&2; exit 2;;
esac
ls -la "$FILE"

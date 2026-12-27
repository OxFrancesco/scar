# make-hour.sh DIR: an hour of the talk, by repeating it, with its words.
cd "$1" && T=$(ffprobe -v error -select_streams v -show_entries stream=duration -of csv=p=0 "Ridge walk.mp4") && ffmpeg -y -v error -stream_loop 55 -i "Ridge walk.mp4" -c copy -movflags +faststart Hour.mp4 && python3 - "$T" <<'P'
import json, sys, subprocess
T = float(sys.argv[1]); w = json.load(open("ridge.json"))["words"]; D = float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0","Hour.mp4"],capture_output=True,text=True).stdout) / 56
json.dump({"words": [{"text": x["text"], "start": round(x["start"] + k * D, 3), "end": round(x["end"] + k * D, 3)} for k in range(56) for x in w]}, open("hour.json", "w")); print(D * 56, 56 * len(w))
P

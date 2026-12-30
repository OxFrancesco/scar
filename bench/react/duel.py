#!/usr/bin/env python3
"""React projects, drawn by Scar and by Remotion: time, processor time and memory of whole renders, measured as in bench/duel/duel.py.

  bash bench/duel/prepare.sh && ./setup.sh react && blood build react.main -o out/reactor
  sudo python3 bench/react/duel.py prepare          bundles every project for both sides
  sudo python3 bench/react/duel.py run --runs 5     renders in a random order with Scar and with Remotion, 4 and 8 pages at a time
  python3 bench/react/duel.py report

`phone` and `promo` are other people's projects. Clone them into bench/react/ext first, as projects.txt says, each with a node_modules that holds
Remotion. SCENES picks some of the videos, OUT is where the measurements go (default out/react-duel)."""
import json, os, random, statistics, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__)); root = os.path.realpath(os.path.join(here, "../..")); own = root + "/bench/remotion"; ext = here + "/ext"
os.environ.setdefault("OUT", root + "/out/react-duel"); sys.path.insert(0, root + "/bench/duel"); import duel
# Folder, entry, composition, frames, options for Remotion, props. `offthread` is the faster of Remotion's two video tags in this scene.
VIDEOS = {"titles": (own, "src/index.jsx", "titles", 360, [], {}), "page": (own, "src/index.jsx", "page", 300, [], {}),
          "mix": (own, "src/index.jsx", "mix", 600, [], {"tag": "offthread"}),
          "phone": (ext + "/template-three", "src/index.ts", "Scene", 300, ["--gl=swangle"], {}),
          "promo": (ext + "/claude-remotion-skill/examples", "src/index.ts", "SkillPromo", 450, [], {})}
NAMES = {"titles": "Titles", "page": "Dashboard", "mix": "Mixed", "phone": "3D phone", "promo": "Promo"}
SIDES = ("scar", "remotion-4", "remotion-8")
videos = [v for v in os.environ.get("SCENES", ",".join(VIDEOS)).split(",") if v in VIDEOS]; out = duel.out
duel.SCENES.update({v: VIDEOS[v][3] for v in VIDEOS})
def place(v): return f"{out}/bundles/{os.path.basename(VIDEOS[v][0])}"

def prepare():
    duel.ready(); os.makedirs(out + "/bundles", exist_ok=True); subprocess.run(["chown", "-R", duel.user, out])
    for v in {place(v): v for v in videos}.values():
        folder, entry = VIDEOS[v][:2]; do = lambda *c, cwd: subprocess.run(["sudo", "-u", duel.user, "env", "PATH=" + os.environ["PATH"], *c], cwd=cwd, check=True, stdout=subprocess.DEVNULL)
        do("node", root + "/react/bundle.mjs", f"{folder}/{entry}", place(v) + "/scar", cwd=root)
        do("npx", "remotion", "bundle", entry, f"--out-dir={place(v)}/remotion", "--log=error", cwd=folder); print("bundled", folder, flush=True)

def command(side, v, file):
    folder, _, comp, _, more, props = VIDEOS[v]; props = "--props=" + json.dumps(props)
    if side == "scar": return [root + "/out/reactor", "render", file, "--comp", comp, props, "--", place(v) + "/scar"], root
    return [folder + "/node_modules/.bin/remotion", "render", place(v) + "/remotion", comp, file, "--codec=h264", "--crf=14", "--x264-preset=veryfast", "--concurrency=" + side[9:], props, "--log=error", *more], folder

def run(n):
    duel.ready(); log = duel.fresh("runs"); now = out + "/videos/now.mp4"
    for i in range(n):
        jobs = [(v, s) for v in videos for s in SIDES]; random.shuffle(jobs)
        for v, s in jobs:
            r = duel.one(s, v, *command(s, v, now), now); r["round"] = i
            if r["ok"]: os.replace(now, f"{out}/videos/{v}-{s}.mp4")
            log.write(json.dumps(r) + "\n"); log.flush(); print(i, v, s, r["seconds"], "s", r["cpu"], "s cpu", round(r["held"] / 2**20), "MB", "" if r["ok"] else "FAILED " + r["said"][-200:], flush=True)

def report():
    rows = [json.loads(l) for l in open(out + "/runs.jsonl")]; mid = statistics.median; bad = sum(not r["ok"] for r in rows)
    L = [f"{duel.cores} CPUs, {bad} of {len(rows)} renders failed, {max(r['steal'] for r in rows) * 100:.0f} % of processor time at most taken by other machines.", "",
         "| Video | Scar | Remotion, 4 pages | Remotion, 8 pages | Faster | Scar's memory | Remotion's memory, 4 and 8 pages | Processor seconds, Scar and the faster Remotion | SSIM | File sizes |", "|---|---|---|---|---|---|---|---|---|---|"]
    for v in videos:
        get = lambda s, k: [r[k] for r in rows if r["ok"] and r["scene"] == v and r["side"] == s]
        if not all(get(s, "seconds") for s in SIDES): continue
        t = {s: get(s, "seconds") for s in SIDES}; m = {s: mid(get(s, "held")) / 2**20 for s in SIDES}; f = min(SIDES[1:], key=lambda s: mid(t[s])); a, b = (f"{out}/videos/{v}-{s}.mp4" for s in ("scar", f))
        said = subprocess.run(["ffmpeg", "-nostdin", "-v", "info", "-i", a, "-i", b, "-lavfi", "ssim", "-f", "null", "-"], capture_output=True, text=True).stderr
        show = lambda x: f"{mid(x):.2f} s ({min(x):.2f} to {max(x):.2f})"
        L.append(f"| {NAMES[v]} | {show(t['scar'])} | {show(t['remotion-4'])} | {show(t['remotion-8'])} | {mid(t[f]) / mid(t['scar']):.1f}× | {m['scar']:.0f} MB | {m['remotion-4']:.0f} and {m['remotion-8']:.0f} MB | {mid(get('scar', 'cpu')):.1f} and {mid(get(f, 'cpu')):.1f} | {float(said.rsplit('All:', 1)[-1].split()[0]):.4f} | {os.path.getsize(a) / 1e6:.1f} and {os.path.getsize(b) / 1e6:.1f} MB |")
    text = "\n".join(L) + "\n"; open(out + "/report.md", "w").write(text); print(text)

if __name__ == "__main__":
    a = sys.argv[1:] or [""]
    if a[0] == "prepare": prepare()
    elif a[0] == "run": run(int(a[a.index("--runs") + 1]) if "--runs" in a else 5)
    elif a[0] == "report": report()
    else: sys.exit(__doc__)

<img src="docs/icon.svg" width="96" alt="">

# Scar

A port of [Remotion](https://www.remotion.dev) to [Blood](https://github.com/anomalyco/blood). Make videos with code, where a frame is a function of its number, with no browser and no graphics card.

> Scar was called Blotion until December 2026. The `blotion` command still works, and `tools/from-blotion.sh FOLDER` moves a program written for it. You can delete `~/.cache/blotion` if it's there.
>
> Unofficial. Scar isn't affiliated with or endorsed by Remotion, and contains none of its code. You can write a video in Blood, [edit footage from one JSON file](#edit-videos-from-one-json-file), or [run a project written for Remotion](#remotion-projects-in-react). Blood is pre-alpha, and Scar is pinned to version 0.0.19.

It lays out HTML, CSS and SVG by itself, style sheets, Tailwind and CSS animations included, and has springs and easings, footage, sound, captions, transitions, shapes and paths, SVG, Lottie, gradients, blur, masks, blend modes, 3D tilts, motion blur, Remotion's effects and a live preview. **[PORTING.md](PORTING.md) lists Remotion's whole API** and says for each part whether it's ported, planned or not possible without a browser.

## Speed

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/race-dark.svg"><img alt="Scar against Remotion: time and memory for eight videos" src="docs/race-light.svg"></picture>

Bars grow at 4x real speed. On 8 processors, Scar beat Remotion 4.0.553 on all eight videos. It ran 2.1x faster on 1,200 moving dots, its smallest lead, up to 26.1x faster on effects. It used 3.5x less memory on credits and up to 13.2x less on mixed.

| Video | Scar | Remotion | Faster | Scar's memory | Remotion's memory | Less |
|---|---|---|---|---|---|---|
| Effects | 1.9 s | 48.6 s | 26.1× | 436 MB | 1.9 GB | 4.5× |
| Mixed | 5.6 s | 41.6 s | 7.5× | 523 MB | 6.7 GB | 13.2× |
| Web page | 0.7 s | 3.9 s | 5.6× | 324 MB | 1.3 GB | 4.0× |
| Titles | 0.7 s | 4.0 s | 5.3× | 313 MB | 1.2 GB | 3.8× |
| Footage | 6.4 s | 32.7 s | 5.1× | 492 MB | 4.3 GB | 9.0× |
| Credits | 1.8 s | 7.5 s | 4.1× | 310 MB | 1.1 GB | 3.5× |
| Slides | 6.5 s | 23.6 s | 3.6× | 390 MB | 1.9 GB | 4.9× |
| 1,200 dots | 2.1 s | 4.4 s | 2.1× | 318 MB | 1.6 GB | 5.0× |

Numbers are medians of 10 renders per side in a random order on 8-processor cloud machines without a graphics card, on 30 December 2026. For each machine size, three machines of the same kind shared the eight videos, and each comparison pairs renders from one machine. Both sides matched size, frame rate, H.264 encoder, and quality. The kernel measured all render processes and excluded build and bundle time. Scar used defaults. A run just before found Remotion's settings for each video and machine size across processes, concurrent pages, video tag, and drawing backend, and kept defaults when they ran faster.

The table below compares the same eight videos across three machine sizes, with 4, 8, and 16 processors. Across all 24 comparisons and 960 renders, no render failed. Scar ran faster and used less memory in all 24. On 1,200 moving dots, Scar was 2.1 to 3.0 times faster. On every other video, it was 3.3 to 26.4 times faster. Effects gained the most since the 23 December run because Scar's effects now work on many pixels at once. Each speed comparison uses whichever Remotion setup ran faster for that video. Even the leaner of the two measured Remotion setups used 2.4 to 10.1 times as much memory as Scar. The public [GitHub Actions run](https://github.com/OxFrancesco/scar/actions/runs/51400942697) is from 23 December, with an older Scar and Remotion 4.0.550. Its data is in `bench/duel/results/2026-12-23/github`.

| Video | 4 processors | 8 processors | 16 processors |
|---|---|---|---|
| Titles | 7.2× faster, 3.0× less memory | 5.3× faster, 3.8× less memory | 7.4× faster, 2.9× less memory |
| Web page | 8.1× faster, 2.7× less memory | 5.6× faster, 4.0× less memory | 8.1× faster, 3.4× less memory |
| 1,200 dots | 2.5× faster, 4.1× less memory | 2.1× faster, 5.0× less memory | 3.0× faster, 3.0× less memory |
| Credits | 4.1× faster, 3.1× less memory | 4.1× faster, 3.5× less memory | 6.0× faster, 2.5× less memory |
| Slides | 4.0× faster, 3.9× less memory | 3.6× faster, 4.9× less memory | 5.7× faster, 3.7× less memory |
| Footage | 3.3× faster, 7.4× less memory | 5.1× faster, 9.0× less memory | 6.0× faster, 10.8× less memory |
| Effects | 22.3× faster, 3.5× less memory | 26.1× faster, 4.5× less memory | 26.4× faster, 4.4× less memory |
| Mixed | 7.8× faster, 11.5× less memory | 7.5× faster, 13.2× less memory | 10.4× faster, 8.7× less memory |

Your video may differ. Some Remotion effects can use a graphics card. Method, limits, and raw data are in [bench/duel/README.md](bench/duel/README.md). Fork and run "Benchmark against Remotion" under Actions on GitHub's machines.

## Try it

You need Debian 13 or Ubuntu 24.04 on x86-64, or Arch Linux on x86-64 or ARM. On Debian, setup takes under a minute. On Arch, `setup.sh` installs no packages itself. It prints the `pacman` command for what's missing.

```sh
./setup.sh && export PATH="$HOME/.blood/bin:$PATH"
font=$(fc-match -f '%{file}' sans:bold)
./scar.sh render titles.main out/titles.mp4 -- "$font"
./scar.sh studio titles.main -- "$font"
```

| Example | Shows |
|---|---|
| [`titles`](examples/titles/main.blood) | Words and shapes |
| [`footage`](examples/footage/main.blood) | A clip, zoomed and cut to a round frame, with its sound |
| [`overlay`](examples/overlay/main.blood) | A see-through name tag that takes props |
| [`gallery`](examples/gallery/main.blood) | One page for each kind of thing it draws |
| [`motion`](examples/motion/main.blood) | A page that moves by its own CSS: keyframes, variables, a turning gradient, a line that draws itself |
| [`looks`](examples/looks/main.blood) | Twelve colour looks on a picture drawn by code |
| [`react`](examples/react/src/Report.tsx) | A chart video in React and TypeScript, written for Remotion, with a library from npm |
| [`bench/mix`](bench/mix/main.blood) | Blurred backdrops, transitions, captions and a volume curve, with [the same scene in Remotion](bench/remotion/src/index.jsx) |
| [`bench/page`](bench/page/main.blood) | A dashboard written as HTML and CSS, with the same page in Remotion |
| [`bench/lottie`](bench/lottie/match.sh) | Small Lottie files for every feature the player has, scored against lottie-web |
| [`edit/prove`](edit/prove/mix.json) | JSON timelines for the `scar` command, with a zoom, a transition, captions, an HTML layer and ducked music. [`run.sh`](edit/prove/run.sh) makes the footage and renders them |
| [`bench/cache`](bench/cache/main.blood) | A video that changes one thing at a time, to check `--cache` and `--copy-footage` |

## Edit videos from one JSON file

`scar` cuts footage and adds titles, captions, pictures and music, all described in one JSON file. You don't write or compile a program, and with `--json` every command answers in one JSON object, for scripts and agents.

```sh
./setup.sh && export PATH="$HOME/.local/bin:$PATH"
```

On Debian 13 and Ubuntu 24.04, `setup.sh` installs the packages it needs. On Arch, x86-64 or ARM, it prints the `pacman` command for what's missing, and you run `setup.sh` again afterwards. It links `scar` into `~/.local/bin`. The first command builds the editor once.

Save this as `edit.json` beside two videos and a song of your own. Times are seconds:

```json
{
  "size": [1080, 1920],
  "clips": [
    {"id": "hook", "src": "talk.mp4", "in": 1.2, "out": 4.8},
    {"id": "demo", "src": "screen.mp4", "in": 3, "out": 9, "fit": "blur"}
  ],
  "layers": [{"id": "title", "type": "text", "text": "Ten cuts", "end": 2, "at": "top", "enter": "rise"}],
  "audio": [{"id": "music", "src": "song.mp3", "volume": "-17dB", "fadeOut": 2, "duck": true}]
}
```

```sh
scar probe talk.mp4 screen.mp4                       # size, length, frame rate, sound
scar check edit.json                                 # every mistake at once
scar words edit.json                                 # transcript with word numbers and repeated-take hints
scar strike edit.json 12-18 "um" --pauses 0.8        # cut words and long pauses in the quiet beside them
scar sheet edit.json sheet.png                       # one picture of the frames around cuts and titles
scar render edit.json draft.mp4 --draft              # half size
scar set edit.json hook.out 4.2 title.text "Nine cuts"
scar render edit.json out.mp4 --crf 18
```

`scar new edit.json talk.mp4@1.2-8.5 screen.mp4` writes a first timeline for you. `scar restore` brings struck words back, and `scar --help` lists the other commands.

## Browser editor

`scar edit edit.json` (or `scar edit .`) opens a visual editor in your browser on the same JSON timeline. You strike out words like text with a synced timeline underneath, scrub footage straight from disk, add titles, captions and music, and export with the native engine. Commands run by an agent on the same file appear live in the page, and undo keeps your changes separate from the agent's.

Build the browser app once with Bun before running `scar edit`:

```sh
./web/core/build.sh
cd web/app && bun install && bun run build
```

`web/app/dist` is also a standalone static web app. It runs Scar's timeline engine in WebAssembly, decodes and exports with WebCodecs, transcribes speech on the device with Whisper, and keeps files local without an account.

On wide screens, the editor has four pages:

- **Edit** (`Shift+4`, or `Shift+2` for the Media tab): media pool, source viewer, effects, transitions, titles, multi-track timeline, and inspector for transforms, keyframes, masks, green screen, and clip audio.
- **Colour** (`Shift+6`): lift, gamma, gain, and offset wheels, curves, colour qualifier, windows, node graph, stills, LUTs, and video scopes.
- **Sound** (`Shift+7`): multi-track audio lanes, microphone recording, channel strips with six-band equaliser, gate, de-esser, compressor, and main limiter, plus a loudness meter.
- **Deliver** (`Shift+8`): export presets, container, codec, resolution, and frame rate settings, and a render queue.

On phones and the unfolded Fold, the editor shows the Edit page with a bottom toolbar that changes with the selection and opens panels for colour, audio, titles, effects and the aspect ratio, while the separate Colour, Sound and Deliver pages appear only on wide screens. Keyboard shortcuts follow DaVinci Resolve's defaults. Press `Ctrl+Alt+K` (`Cmd+Option+K` on macOS) to open the searchable shortcut list.

When `scar edit` opens a video whose short side has more than 1088 pixels, such as 4K, the computer makes a smaller copy in the background at 1080 pixels on the short side. You can edit with the video itself while it works. Moving around and playing show the copy. After about a third of a second at rest, the video's own picture comes in. Exports always read the video itself. Copies are in `~/.cache/scar/light`, at most 3 MB for each second of video and 10 GB together. `SCAR_LIGHT_SIZE=20000` allows 20 GB. The copies used longest ago go first, 5 GB of the disk stay free, and you can delete the folder at any time. In a browser without `scar edit`, the page also encodes smaller H.264 copies in the background with WebCodecs, one at a time, paused during playback and export. It makes them for playable SDR videos larger than 1088 pixels on the short side, and for non-H.264 videos at 1000 pixels or more that the browser cannot decode smoothly or power-efficiently. Copies are capped at 1080 pixels on the short side and 60 fps with a keyframe every 4 frames, stored in the page's storage under `light/` while leaving at least 1 GB free. HDR videos get no smaller copy in standalone browser mode. `node web/app/tools/pc-light.mjs DIST` tests this in the real page, and `node web/app/tools/smooth.mjs DIST FILM.json` measures it. Both need a page built with `bun build.ts --dev`. The ranges below are the middle values of several runs on an M1 Pro laptop on Linux with grainy 4K footage at 60 pictures a second, including runs with other programs busy. For dragging, the higher numbers now are close to the test browser's 60 Hz.

| Grainy 4K footage at 60 pictures a second | Before | Now |
|---|---|---|
| Jump on the timeline | 333 to 488 ms | 13 to 53 ms |
| Jump with a second 4K video on top | 527 to 831 ms | 27 to 81 ms |
| New pictures a second while dragging the timeline | 8 to 14 | 41 to 59 |
| Dragging with a second 4K video on top | 6 to 9 | 35 to 58 |

A render keeps its finished pieces in `~/.cache/scar`, 2 GB at most, and the next one draws and encodes only what changed. `--no-cache` turns that off, and `--cache-size 5G` allows more.

Renders give way to your other programs. Several at once share the memory and the processor, or wait their turn, so the computer stays usable. `--load full` turns that off.

| One minute of 1080 × 1920 video, 20 clips with captions, an inset and music | Seconds |
|---|---|
| Check the timeline | 0.04 |
| Draw one frame | 0.12 |
| Draft at half size | 2.1 |
| First render | 7.2 |
| Render after another title | 0.7 |
| Render with nothing changed | 0.2 |

[`edit/prove/speed.py`](edit/prove/speed.py) measured the median of five turns on a 16-processor cloud machine on 30 December 2026. That machine was busy, so the first render's five turns took 6.9 to 8.6 s. In alternating turns on another 16-processor machine, the first render took 5.9 s compared with 5.8 s on the 27 December code, so speed did not change. An edit that moves most of the later frames takes about as long as a first render. Phone footage in 4K takes much longer the first time, because decoding it is most of the work.

[edit/AGENTS.md](edit/AGENTS.md) describes every setting, and `scar schema` prints the format as JSON Schema.

Limits: it writes no GIFs and reads no HEIC photos. Frame rates are whole numbers, so 29.97 becomes 30. Sound at another `speed` can be up to about 20 ms off the picture, and looped music can slip by up to a frame each round. HTML layers run no scripts.

### Projects

The editor at https://scar.buddytools.org/edit and `scar edit` use projects. A project holds clips and one or more videos that share them. With `scar edit FOLDER`, the folder is the project and each timeline file is a video.

"Export project" under the project name has two choices. "Project file" writes one `.scar` file with the project's videos and clips, or only the open video under `scar edit`. "Timeline" writes one video as JSON, the format every `scar` command reads.

A `.scar` file is an uncompressed zip. `scar unpack` extracts it into a folder of the same name, with one timeline per video and clips in `media/`. Timeline JSON identifies clips by content, so `scar render` finds them in the same folder even if you rename them. `scar unpack` extracts only timelines, `media/`, and `files/`, refuses anything else, and leaves nothing behind when it fails.

Text without a font uses the Inter font that ships with Scar in both the browser and `scar render`, instead of whatever font the computer has. Titles look the same in both.

```sh
scar unpack "Moon trip.scar"
scar render "Moon trip/Moon trip.json" moon.mp4
```

## How a video is written

Prepare what doesn't change, ask for frames, and draw each one:

```rust
let c = scar.cli()?
let type = scar.Setter.new()
let bold = type.font("Inter-600.ttf")?
let title = type.set("Hello", scar.Font { slot: bold, size: 120.0 }, 150.0, 0.0)?

let j = c.start(scar.Video { w: 1080, h: 1920, fps: 30, frames: 90 })?
let f = j.frame()
while j.next(mut f)? is .Some(n) {
    let t = n.to_f64()
    f.video("clip.mp4", t / 30.0, scar.place(0, 0, 1080, 1920), scar.Look {})?
    f.stamp(title, 80.0, 400.0, scar.ink(0xffffff), scar.Look { opacity: scar.Spring { damping: 200.0 }.at(t, 30.0) })
    f.sound("music.mp3", t / 30.0, scar.Sound { volume: 0.5 })
}
```

Or write the frame as HTML and CSS, as a Remotion component would return it. Scar lays it out itself, without a browser:

```rust
let web = scar.Web.new()
web.font("Inter", "Inter.ttf", 0.0)?
while j.next(mut f)? is .Some(n) {
    let up = (1.0 - scar.Spring {}.at(n.to_f64(), 30.0)) * 80.0
    f.html(mut web, "<div style='display:flex;height:100%;align-items:center;justify-content:center;background:linear-gradient(#fdf1f7,#eef2ff)'><div style='font:800 80px Inter;transform:translateY(${up}px)'>Hello 👋</div></div>")?
}
```

| Remotion | Scar |
|---|---|
| `<Composition>` | `Video` |
| `useCurrentFrame()` | The number from `Job.next` |
| `interpolate()`, `spring()` | `track`, `Spring.at` |
| `<Sequence>`, `<TransitionSeries>` | `sequence`, `Series` |
| `<OffthreadVideo>`, `<Audio>`, `<Img>` | `Frame.video`, `Frame.sound`, `Frame.picture` |
| `<Lottie>` | `Lottie.load`, then `Frame.lottie` |
| Elements and styles | `Frame.html`, or functions: `Setter.set` and `Frame.stamp` for text, `Look` for opacity, corners, clipping, transform and blend mode |
| `<svg>` | `Frame.svg`, or inside `Frame.html` |
| `className` with Tailwind | `Web.style` with the CSS Tailwind makes, then `Frame.html` |
| `@remotion/luts` | `look("golden-hour")`, then `Frame.lut` |
| `effects={[halftone()]}` | `f.sheet()`, `s.effect("halftone", options)`, `f.lay_sheet(s)` |
| A wrapper with its own opacity or filter | A `<div>`, or `Frame.open`, draw, `Frame.close` |
| `npx remotion render`, `still`, `studio` | `./scar.sh render`, `still`, `studio` |

## Remotion projects, in React

A project written for Remotion renders as it is, without Chrome:

```sh
./setup.sh react          # once: Node, esbuild, React and a JavaScript engine
./scar.sh react src/index.tsx render out.mp4 --comp Main --props '{"title": "Hi"}'
./scar.sh react src/index.tsx studio --comp Main
```

`still`, `sequence` and `info` work too, with the same options as for other videos.

esbuild turns the project into one script. QuickJS-ng, a small JavaScript engine, runs it inside Scar with the project's own React, in a small page made for this. `remotion` and `@remotion/*` lead to an implementation of our own with the same public API. Every frame becomes HTML, which Scar lays out and paints. The workers share the frames, so scripts run on every core too.

| Video | Scar | Remotion 4.0.553 | Faster | Scar's memory | Remotion's memory | SSIM, whole video |
|---|---|---|---|---|---|---|
| **Titles**: words and shapes. 360 frames, 1920 × 1080 | 0.7 s | 4.0 s | **5.5×** | 320 MB | 1.2 GB | 0.998 |
| **Dashboard**: cards and a chart. 300 frames, 1920 × 1080 | 0.7 s | 4.0 s | **5.4×** | 331 MB | 1.3 GB | 0.998 |
| **Mixed**: footage, blurred backdrops, transitions, captions, sound. 600 frames, 1080 × 1920 | 5.3 s | 29.6 s | **5.6×** | 876 MB | 6.8 GB | 0.992 |
| **3D phone**: three.js with lights and a video on the screen. 300 frames, 1280 × 720 | 1.7 s | 12.3 s | **7.2×** | 814 MB | 1.7 GB | 1.000 |
| **Promo**: large soft glows and blended grain. 450 frames, 1920 × 1080 | 2.5 s | 18.2 s | **7.3×** | 882 MB | 2.8 GB | 0.995 |

[`bench/react/duel.py`](bench/react/duel.py) ran five renders per side in a random order on the same kind of 8-processor cloud machine as above on 30 December 2026, and the table shows the medians. All runs are in `bench/react/results/8-cores`. Both sides used H.264 at CRF 14 and the `veryfast` preset, and neither time includes bundling. The first three are [our own scenes](bench/remotion/src/index.jsx), unchanged. Mixed uses Remotion's `OffthreadVideo` tag because it ran faster here. The other two come from [`remotion-dev/template-three`](https://github.com/remotion-dev/template-three) and [`claude-remotion-skill`](https://github.com/haidrrrry/claude-remotion-skill), both MIT. Remotion rendered each video with 4 pages and with 8 pages at a time, and the table shows the faster setup. Its leaner setup used 917 MB on Titles, 958 MB on Dashboard, 6.2 GB on Mixed, 1.7 GB on 3D phone, and 1.7 GB on Promo, which is still more than Scar in all five. Remotion drew the 3D scene with `--gl=swangle`. On Promo, Remotion wrote a 9.7 MB file and Scar wrote a 1.8 MB file at the same settings. Chrome dithers gradients and adds fine noise that Scar does not draw, so Remotion has more to encode there. That explains part of the difference, though we did not measure whether it is the only reason.

How alike the pictures are, at three to five moments of each video:

| Projects | Videos | At 0.98 or better | Mean SSIM |
|---|---|---|---|
| Ten projects by other people: product promos, explainers, talk trailers, Tailwind templates, 3D ([list](bench/react/projects.txt)) | 33 | 31 | 0.990 |
| Hand-drawn looks: chalk, crayon, watercolour | 7 | 6 | 0.991 |
| [The lab](bench/react/lab/src): a scene for each library and feature | 58 | 54 | 0.993 |

The hand-drawn looks rose from 0.831 to 0.991 because Scar's `feTurbulence` noise now puts its specks where Chrome does. The crayon look is the lowest at 0.970. The rest is in [PORTING.md](PORTING.md#react-projects).

Works: hooks, context, class components, portals, Suspense, effects with `delayRender`, CSS, CSS modules, Tailwind 3 and 4, pictures and data that are imported or fetched, Google Fonts, sound with a volume for each frame, D3, Recharts, Chart.js, GSAP, framer-motion, styled-components, date-fns, lodash, zod, icon sets, `<canvas>` in 2D, and three.js with `@remotion/three`, shaders included. WebGL is drawn by Mesa, in software when there is no graphics card.

Doesn't work: anything that needs WebAssembly (Rive, Skia), Web Workers (Mapbox), Web Audio or an `<iframe>`. Frame rates are rounded to whole numbers. [PORTING.md](PORTING.md#react-projects) has the list.

### What a project's code can do

Render only projects you trust. Bundling runs the project's own build tools, such as its Tailwind config, plugins, Sass, and Less, as your user. They can do anything you can.

During rendering, the project's JavaScript has no API to start a program. Its limits:

- It reads the project's folder, the public folder, its own cache, this computer's fonts, and pictures, sounds, videos, fonts, Lottie files and 3D models that it imports from elsewhere. The same goes for everything the page shows. It follows symlinks only to files it could read anyway. It blocks hidden files and hidden folders such as `.env` and `.git/`, though `bundle.mjs` bakes `REMOTION_*` variables from `.env` and your shell environment into the bundle. `SCAR_READ=/data/footage:/data/fonts` allows extra folders.
- It writes only inside its cache folder, `out/react/PROJECT/cache`.
- It can fetch any HTTP or HTTPS address on the web or your local network, so it can send out anything it reads.

This is not a sandbox. The player runs as your user, and WebGL calls reach Mesa without browser bounds checks. An import can name any file of those kinds on your disk. For untrusted code, render inside a container or machine with no private files and no access to your local network.

Remotion has a [licence](https://www.remotion.dev/license) of its own. If your project's packages include Remotion, its terms are between you and Remotion, also when you render with Scar.

## Looks

Twelve colour looks come with it, each with a strength from 0 to 1. On every tile the left part is the picture as it was.

![Twelve looks on the same drawn landscape](docs/looks.jpg)

```rust
let warm = scar.look("golden-hour")?
while j.next(mut f)? is .Some(n) { f.video("clip.mp4", n.to_f64() / 30.0, all, scar.Look {})?; f.lut(warm, 0.7) }
```

The names are `warm-film`, `cold-night`, `bleach`, `faded-print`, `teal-and-orange`, `soft-pastel`, `hard-mono`, `old-sepia`, `golden-hour`, `moonlight`, `cross-processed` and `neon`. `Lut.parse` reads `.cube` files you have a licence for.

Run a built program without arguments to see every option. `./scar.sh font "Inter" 600` downloads a font from Google Fonts.

## Scar-Teaching

[`teaching`](teaching/CHALK.md) is a package for explainers. It has chalk that writes by itself, with a stick, dust and a wiper, on a board it draws or on your own pictures of one.

```sh
./scar.sh render board.main out/board.mp4
```

## Why it's fast

- **Nothing is done twice.** Workers draw side by side. An encoder takes their pictures in order from memory they share, and a reader decodes footage once for all of them, through ffmpeg's own libraries. There's one such pair for about every eight processors. There's no browser, and no screenshots or pipes.
- **It works in the video's own colours.** Frames stay in YUV 4:2:0 from decoder to encoder, so nothing is converted.
- **A dry run comes first.** Your code runs once for every frame without drawing. That finds the cuts, the sounds and the frames that repeat, which are drawn once.
- **It uses every core.** The program copies itself after setup, and each copy renders whole stretches of the video.
- **It draws things once.** A line of text becomes a mask, then only moves.
- **It skips pictures nobody sees.** Footage often has to be decoded from before a cut, and a 30 fps video shows only every other picture of 60 fps footage. The reader leaves out the unseen pictures that no other picture needs. This works for H.264 and H.265 in MP4 and MOV files. In Matroska files it only works before a cut.
- **Sound is encoded while the pictures are drawn.** Long AAC sound is encoded on several cores.
- **It can keep finished pieces.** With `--cache FOLDER`, the next render draws and encodes only what changed. The `scar` command does this by itself.

What's left is mostly H.264. In the credits video, encoding takes 76 % of the processor time. Going much faster means changing the output, for example `--preset ultrafast` for larger files.

## Hardware encoding

`--hardware-acceleration if-possible` uses the video chip in Apple M1 and later computers on Linux when the kernel has the `apple-ave` driver. It works for `scar render` and `scar.sh render`, for H.264 and H.265. We tested it on one M1 Pro. `--hardware-acceleration chip` uses only the computer's own video chip, never NVIDIA, Intel or AMD encoders, and otherwise behaves like `if-possible`. `--hardware-acceleration required` fails when no chip can be used. Exports from the browser editor started with `scar edit` use `--hardware-acceleration chip` by themselves, except drafts.

The chip takes one video at a time. With H.264, x264 encodes other parts of the same video at the same time when the processor has room, and the file holds both. `--encoders 1` uses the chip alone. Because timing decides which encoder handles each part, two renders of the same video may differ slightly unless you pass `--encoders 1`. With `if-possible` and `chip`, x264 or x265 does the work when another render uses the chip, when the video is smaller than 320 by 240, or when most of the video stands still. The same goes when `--copy-footage` is on or `--color-space` is not BT.709, and for H.265 with a cache. `scar` keeps a cache by default, so H.265 needs `--no-cache` or `--hardware-acceleration required` to use the chip. `scar.sh render` has no cache unless you pass `--cache`, and H.264 uses the chip with a cache too. If another program takes the chip just before a render starts, x264 or x265 takes over.

Quality is about the same as x264 at the same `--crf`. The files were 0.8 to 1.3 times the size in most tests. The weak spot is a grainy photo that stands still, where the file was 1.9 times the size, so `if-possible` and `chip` leave such a video to x264 or x265.

Scar draws blurs with a radius of 32 or more on a smaller copy. In a model test they were at most 2 steps of 255 away from the exact curve, where the earlier method was up to 10 away on a grainy photo.

| 3840 × 2160 video, CRF 18 | Before | After |
|---|---|---|
| Scrolling text | 88.6 | 102.9 |
| 1,200 moving dots | 40.9 | 64.5 |
| Full HD footage enlarged with a title | 42.6 | 58.8 |
| Full-screen blur and colour effects | 8.5 | 25.9 |

Numbers are frames per second on an M1 Pro laptop with other programs running, before and after both changes. Each is the median of three renders of 1.5 to 6 seconds of video. The last row gains mostly from the blur.

## Tests

`blood test scar`. Springs, easings, paths, shapes, noise and captions are checked against numbers recorded from Remotion 4.0.550. `react/test/run.sh` checks the JavaScript half the same way, in its own engine, with 245 checks and a few scenes. It ends with `react/test/holes.sh`, where a project tries to reach what isn't its own in 31 ways.

[`bench/react`](bench/react/stills.mjs) draws moments of whole React projects with Remotion and with Scar and scores them. `lab` holds a small scene for each library and feature.

[`edit/prove/run.sh`](edit/prove/run.sh) renders timelines from made footage and measures cuts, sync and ducking in the finished videos. [`bench/cache/check.py`](bench/cache/check.py) changes one thing after another and compares each cached render with one that starts from an empty cache. [`bench/cache/copy.py`](bench/cache/copy.py) compares copied footage with its source, picture by picture. [`bench/cache/sound.py`](bench/cache/sound.py) tries in 47 steps to get a wrong sound out of the cache. [`bench/chip/check.py PROGRAM CLIPS`](bench/chip/check.py) checks the chip end to end. It compares every picture with a lossless render and tries odd sizes, H.265, bitrates, the cache, two renders at once and a killed render.

[`bench/match`](bench/match/match.sh) draws 482 effects, transitions and HTML pages with both and scores how alike they are. 415 reach 0.98, where 1 is identical. Most of the others are noise textures in Remotion's own effects, such as paper and snow, whose specks fall in other places. SVG's `feTurbulence` now puts its specks where Chrome does. [What's ported](PORTING.md) has the scores for each group.

## Licence

MIT. `setup.sh` downloads Blood and its `svg`, `xml`, `color`, `image` and `noise` packages, which are MIT too and aren't included here. The test pages in `bench/match/cases/tailwind.json` hold style sheets made by Tailwind CSS, also MIT. `setup.sh react` downloads [QuickJS-ng](https://github.com/quickjs-ng/quickjs), [esbuild](https://github.com/evanw/esbuild), [React](https://github.com/facebook/react) and [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss), all MIT, with their notices beside them, and Mesa's libraries from Debian or Ubuntu, mostly MIT. On Arch you install Mesa with `pacman`. Programs you build use your system's ffmpeg, which on Debian includes parts under the GPL, such as x264. That matters if you hand out the built program, not for the videos you make.

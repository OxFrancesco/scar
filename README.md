<img src="docs/icon.svg" width="96" alt="">

# Scar

A port of [Remotion](https://www.remotion.dev) to [Blood](https://github.com/anomalyco/blood). Make videos with code, where a frame is a function of its number, with no browser and no graphics card.

> Scar was called Blotion until December 2026. The `blotion` command still works, and `tools/from-blotion.sh FOLDER` moves a program written for it. You can delete `~/.cache/blotion` if it's there.
>
> Unofficial. Scar isn't affiliated with or endorsed by Remotion, and contains none of its code. You can write a video in Blood, [edit footage from one JSON file](#edit-videos-from-one-json-file), or [run a project written for Remotion](#remotion-projects-in-react). Blood is pre-alpha, and Scar is pinned to version 0.0.19.

It lays out HTML, CSS and SVG by itself, style sheets, Tailwind and CSS animations included, and has springs and easings, footage, sound, captions, transitions, shapes and paths, SVG, Lottie, gradients, blur, masks, blend modes, 3D tilts, motion blur, Remotion's effects and a live preview. **[PORTING.md](PORTING.md) lists Remotion's whole API** and says for each part whether it's ported, planned or not possible without a browser.

## Speed

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/race-dark.svg"><img alt="Scar against Remotion: time and memory for eight videos" src="docs/race-light.svg"></picture>

Bars grow at 4x real speed. Scar beat Remotion 4.0.550 on all eight videos, 2.2x to 6.8x faster with 2.6x to 12.6x less memory. The smallest speed lead was 2.2x on 1,200 moving dots.

| Video | Scar | Remotion | Faster | Scar's memory | Remotion's memory | Less |
|---|---|---|---|---|---|---|
| Effects | 5.1 s | 34.6 s | 6.8× | 574 MB | 1.9 GB | 3.5× |
| Mixed | 5.5 s | 36.6 s | 6.7× | 619 MB | 7.6 GB | 12.6× |
| Footage | 5.6 s | 28.0 s | 5.0× | 646 MB | 4.2 GB | 6.7× |
| Web page | 1.0 s | 5.1 s | 5.0× | 496 MB | 1.3 GB | 2.6× |
| Titles | 1.0 s | 4.6 s | 4.7× | 346 MB | 1.2 GB | 3.5× |
| Slides | 6.4 s | 21.9 s | 3.4× | 442 MB | 2.2 GB | 5.0× |
| Credits | 2.4 s | 7.6 s | 3.2× | 352 MB | 1.2 GB | 3.5× |
| 1,200 dots | 2.5 s | 5.5 s | 2.2× | 356 MB | 1.6 GB | 4.5× |

Numbers are medians of 10 random alternating runs per side on one 8-processor cloud machine without a graphics card, 23 December 2026. Both matched size, frame rate, H.264 encoder, and quality. The kernel measured all render processes, excluding build and bundle time. Scar used defaults. Remotion was tuned per video for processes, concurrent pages, video tag, and drawing backend, keeping defaults when faster.

The table below compares the same eight videos across four machines. The [GitHub Actions run](https://github.com/OxFrancesco/scar/actions/runs/51400942697) is public. Across all 31 counted comparisons, Scar ran faster and used less memory. On the 1,200 moving dots video, Scar was 1.5 to 2.6 times faster. On every other video, it was 3.1 to 10.9 times faster. Each speed comparison uses whichever Remotion setup ran faster for that video. Even the Remotion setup that needed the least memory still used 1.7 to 6.6 times as much as Scar.

| Video | 4 processors | 8 processors | 16 processors | GitHub, 4 processors |
|---|---|---|---|---|
| Titles | 5.5× faster, 2.9× less memory | 4.7× faster, 3.5× less memory | 7.9× faster, 2.6× less memory | 5.2× faster, 2.9× less memory |
| Web page | 4.9× faster, 2.3× less memory | 5.0× faster, 2.6× less memory | 6.3× faster, 2.3× less memory | 4.4× faster, 2.2× less memory |
| 1,200 dots | 1.9× faster, 4.2× less memory | 2.2× faster, 4.5× less memory | 2.6× faster, 2.7× less memory | 1.5× faster, 4.1× less memory |
| Credits | 3.3× faster, 2.9× less memory | 3.2× faster, 3.5× less memory | 6.1× faster, 2.6× less memory | 3.1× faster, 2.9× less memory |
| Slides | 3.6× faster, 4.1× less memory | 3.4× faster, 5.0× less memory | 6.3× faster, 3.1× less memory | 3.5× faster, 3.5× less memory |
| Footage | 3.4× faster, 5.7× less memory | 5.0× faster, 6.7× less memory | 7.0× faster, 8.6× less memory | 3.6× faster, 3.6× less memory |
| Effects | 6.8× faster, 3.0× less memory | 6.8× faster, 3.5× less memory | 10.9× faster, 3.4× less memory | 6.9× faster, 2.9× less memory |
| Mixed | not counted | 6.7× faster, 12.6× less memory | 6.8× faster, 7.6× less memory | 9.0× faster, 13.0× less memory |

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

A render keeps its finished pieces in `~/.cache/scar`, 2 GB at most, and the next one draws and encodes only what changed. `--no-cache` turns that off, and `--cache-size 5G` allows more.

Renders give way to your other programs. Several at once share the memory and the processor, or wait their turn, so the computer stays usable. `--load full` turns that off.

| One minute of 1080 × 1920 video, 20 clips with captions, an inset and music | Seconds |
|---|---|
| Check the timeline | 0.04 |
| Draw one frame | 0.14 |
| Draft at half size | 1.7 |
| First render | 5.5 |
| Render after another title | 0.6 |
| Render with nothing changed | 0.4 |

Middle of five turns on a cloud machine with 16 processors, 27 December 2026, measured with [`edit/prove/speed.py`](edit/prove/speed.py). An edit that moves most of the later frames takes about as long as a first render. Phone footage in 4K takes much longer the first time, because decoding it is most of the work.

[edit/AGENTS.md](edit/AGENTS.md) describes every setting, and `scar schema` prints the format as JSON Schema.

Limits: it writes no GIFs and reads no HEIC photos. Frame rates are whole numbers, so 29.97 becomes 30. Sound at another `speed` can be up to about 20 ms off the picture, and looped music can slip by up to a frame each round. HTML layers run no scripts.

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

| Seconds, three runs, by turns | Scar | Remotion 4.0.550, concurrency 8 | Middle run | SSIM, whole video |
|---|---|---|---|---|
| **Titles**: words and shapes. 360 frames, 1920 × 1080 | 0.80, 0.79, 1.31 | 7.0, 6.6, 7.5 | **9 times faster** | 0.998 |
| **Dashboard**: cards and a chart. 300 frames, 1920 × 1080 | 1.1, 1.1, 1.0 | 6.3, 5.9, 6.2 | **6 times faster** | 0.998 |
| **Mixed**: footage, blurred backdrops, transitions, captions, sound. 600 frames, 1080 × 1920 | 10.1, 8.2, 7.9 | 44.2, 46.5, 42.5 | **5 times faster** | 0.992 |
| **3D phone**: three.js with lights and a video on the screen. 300 frames, 1280 × 720 | 4.9, 5.0, 5.1 | 19.9, 19.8, 19.2 | **4 times faster** | 1.000 |
| **Promo**: large soft glows and blended grain. 450 frames, 1920 × 1080 | 13.8, 13.6, 17.2 | 25.1, 27.1, 27.5 | **2 times faster** | 0.995 |

Same machine as above, H.264 at CRF 14, `veryfast`. Bundling isn't counted for either. The first three are [our own scenes](bench/remotion/src/index.jsx), unchanged. The others are by [`remotion-dev/template-three`](https://github.com/remotion-dev/template-three) and [`claude-remotion-skill`](https://github.com/haidrrrry/claude-remotion-skill), both MIT. Remotion drew the 3D scene with `--gl=swangle`. For the dashboard a frame takes about 2 ms of JavaScript, 1 ms of layout and 8 ms of painting, each on one core.

How alike the pictures are, at three to five moments of each video:

| Projects | Videos | At 0.98 or better | Mean SSIM |
|---|---|---|---|
| Ten projects by other people: product promos, explainers, talk trailers, Tailwind templates, 3D ([list](bench/react/projects.txt)) | 33 | 31 | 0.990 |
| Hand-drawn looks: chalk, crayon, watercolour | 7 | 1 | 0.831 |
| [The lab](bench/react/lab/src): a scene for each library and feature | 58 | 54 | 0.993 |

The hand-drawn looks are close to the eye, but their paper and pencil grain falls in other places. The rest is in [PORTING.md](PORTING.md#react-projects).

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

What's left is mostly H.264. In the footage and mixed videos, 86 to 92 % of the processor time goes into decoding and encoding, and 4 to 10 % into Scar's own drawing. Going much faster means changing the output, for example `--preset ultrafast` for larger files.

## Tests

`blood test scar`. Springs, easings, paths, shapes, noise and captions are checked against numbers recorded from Remotion 4.0.550. `react/test/run.sh` checks the JavaScript half the same way, in its own engine: 236 checks and a few scenes. It ends with `react/test/holes.sh`, where a project tries to reach what isn't its own in 31 ways.

[`bench/react`](bench/react/stills.mjs) draws moments of whole React projects with Remotion and with Scar and scores them. `lab` holds a small scene for each library and feature.

[`edit/prove/run.sh`](edit/prove/run.sh) renders timelines from made footage and measures cuts, sync and ducking in the finished videos. [`bench/cache/check.py`](bench/cache/check.py) changes one thing after another and compares each cached render with one that starts from an empty cache. [`bench/cache/copy.py`](bench/cache/copy.py) compares copied footage with its source, picture by picture.

[`bench/match`](bench/match/match.sh) draws 472 effects, transitions and HTML pages with both and scores how alike they are. 406 reach 0.98, where 1 is identical. Most of the others are noise textures whose specks fall in other places. [What's ported](PORTING.md) has the scores for each group.

## Licence

MIT. `setup.sh` downloads Blood and its `svg`, `xml`, `color`, `image` and `noise` packages, which are MIT too and aren't included here. The test pages in `bench/match/cases/tailwind.json` hold style sheets made by Tailwind CSS, also MIT. `setup.sh react` downloads [QuickJS-ng](https://github.com/quickjs-ng/quickjs), [esbuild](https://github.com/evanw/esbuild), [React](https://github.com/facebook/react) and [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss), all MIT, with their notices beside them, and Mesa's libraries from Debian or Ubuntu, mostly MIT. On Arch you install Mesa with `pacman`. Programs you build use your system's ffmpeg, which on Debian includes parts under the GPL, such as x264. That matters if you hand out the built program, not for the videos you make.

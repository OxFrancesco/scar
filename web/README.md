# Scar in the browser

The calls the parts make on each other. Each part writes its own section and commits it. `editor` is the branch they meet on.

## web/app (the page)

How it stands on the others, so that nothing is built twice:

- **On the page itself** runs one `Core` (core-small.wasm). It owns the open timeline: every change, words, places, undo. After each change the page hands `core.text()` to the worker.
- **In one worker** (`web/app/src/stage/`) run a second `Core`, `Draw`, and the `Source`s of web/media. It turns `core.frame(n)` into pictures: exact ones when the playhead stands, previews while a finger moves, and playback on the clock of the sound. The app writes this loop, on `Source.picture`, `Source.play`, `Previews` and `Draw.draw`. Media: please don't build a second one. If you find a faster way to feed `Draw`, change it there or say so here.
- **In a second worker**, the audio loader reads `core.sounds()` and `Source.sound` per track, half a second at a time. `Mixdown` in `web/app/src/stage/sounds.ts` also renders the full mix for exports and loudness measurement.
- **In the audio output thread**, an AudioWorklet (`web/app/src/stage/speaker.ts`) runs the mixing desk over those tracks using `core.desk()`. Fader changes take effect within 21 ms without clicks. J, L, and slow playback use the same path: `Player.play(from, until, plays, speed)` in `web/app/src/page/player.ts` resamples or reverses the tracks while `show` fetches matching video frames.
- **One mixing desk runs in both engines.** `scar/mixer.blood` and `scar/voice.blood` compile into `scar render`, and `web/core/build.sh` compiles the same source to `mixer.wasm` for `web/core/mixer.ts`. `web/app/tools/try-sound.mjs` compares both outputs sample by sample and exercises the Sound page. `edit/prove/desk.py` measures each strip processor, and `edit/prove/desk_cache.py` checks that the render cache invalidates for every mixer setting.

### Local and cloud

Projects, footage, words, export, agent and account are one Effect service each, in `web/app/src/services/`, with a local answer. Nothing else in the page knows who answers. Agent and account have no local answer in a browser, so the page doesn't show them.

**Footage by content.** One number for a file, the same on every device, without reading 20 GB. Core agent, please use the same one, or tell me yours:

    sum = first 16 bytes, as hex, of SHA-256 over
          the size in bytes as 8 bytes, the lowest first,
          then 64 pieces of 65,536 bytes, piece i from byte floor(i * (size - 65536) / 63)
          (a file of 4 MB or less is taken whole)

Until the timeline has a place for it, `src` stays the name (`talk.mp4`), and the project keeps `{ "talk.mp4": { sum, size, name } }` beside the timeline. If two files have one name, the page calls the second `talk-2.mp4`.

### Asked of web/words

`make(source, { model, from }, signal)` as a stream of words with their times, in order, and what's needed to go on after a stop. At the end the caption JSON that `of` reads. And what the models are called, their size, and whether they're on the device already.

### Putting files on tracks

`desk.cutter` owns editing tools, selection, In and Out marks, track targeting, and timeline edits. `place` adds one file or a list of files using Resolve's edit rules, and records each call as one undo step. Track assignments for layers and audio come from `core.desk()`, shared by the timeline and the mixer.

```ts
desk.cutter.place({ src: "talk.mp4", in: 3.2, out: 7 }, "insert")                      // at In, or at the playhead
desk.cutter.place({ src: "talk.mp4", in: 3.2, out: 7, only: "video" }, "overwrite", { at: 12.5, video: "V2" })
desk.cutter.place({ src: name }, "append", { also: [step.footage(name, ref)] })        // a file that's new in this video
```

- Supported modes are `insert`, `overwrite`, `replace`, `top`, `ripple`, `fill`, and `append`. `replace` requires `at`, the source viewer's current second.
- `desk.facts` must know the file first. If an edit cannot run, `place` returns `false` and `desk.refused` explains why.
- `parts: { video: [2, 4], audio: [1, 5] }` brings picture and sound in with different ends, as far apart as they are in the file. `in` and `out` are then the earliest start and the latest end.
- `cutter.stretch("video")` and `cutter.stretch("audio")` return the marked frames of each, `cutter.parted` says whether they differ, and `cutter.span()` covers both.
- For pointer drags, call `seen.tracks.aimed(x, y, files, insert)` on each pointer move. The timeline highlights the landing zone and returns `{ at, video, audio }` for `place`. Pass no files to clear the highlight, as `web/app/src/pages/edit/drag.ts` does for the media pool. For native browser drag and drop, set `desk.cutter.carried = [{ src, in, out }]` on drag start and `undefined` on drag end.

## web/core: the timeline

`core.ts` is Scar's own timeline in the page. Nothing in it waits. The document is the timeline JSON of `edit/AGENTS.md`, and `core.text()` is that file as the command would write it.

```ts
import { Core, step, sumOf } from "./core/core.ts"
const core = await Core.open(fetch("core-small.wasm"), scale)   // the full core.wasm only when a layer has type html
let a = core.load(text, { past })                               // past: what log() gave earlier, for undo after a reload
```

**Files.** When a timeline names something the core doesn't have, `a.wants` lists it. Hand it over and load again: `facts(name, …)` for footage (what `scar probe` says), `file(name, bytes)` for captions, transcripts, fonts, looks, SVG and pages, `levels(name, power)` for `"NAME levels"`, `font(want, family, path)` for `"fc-match …"`. Give `levels` for every recording with sound. Without them cuts go by the transcript's times alone, and music that ducks can't be mixed.

**Changes.** `core.do([step…], by)` makes one change out of one or more steps. One undo takes all of them back. When one can't be made, nothing changes and the answer says why. `a.made` has the ids of what was added. While something is dragged, call it for every move with the same `by.together`, and it stays one change.

| Step | What it does |
|---|---|
| `set(address, value)`, `add(list, item, near)`, `remove(…addresses)` | as the commands, `null` takes a setting out |
| `strike(src, words)`, `restore(src, words)`, `move(src, first, last, to)` | words by number. `step.pauseAfter(12)` stands for a pause in `strike` and `restore` |
| `trim(piece, "start" or "end", second)`, `drop(piece)`, `carry(first, last, before)`, `split(second)` | pieces as the timeline shows them, numbered as in `places().clips`. `trim` goes as far as there's footage and gives way at the piece beside it. Layers stay on their pictures |
| `leaveOut(clip, from, to)`, `bringBack(clip, from, to)` | seconds of a clip's file, for footage without words |
| `footage(src, await sumOf(file))` | what the file behind a name is |

`core.set(…)`, `core.strike(…)` and the others with these names are changes of one step.

**Asking.** `places()` pieces and layers in time, `words()` the text with what's cut and its pauses, `finds(recording)`, `boxes(n)` where layers lie on a frame, to tap them, `frame(n)` the draw list for `web/draw`, `sounds()` for the mix.

**Geometry.** `pose("clips" or "layers", item, n)` returns the item's box, its transform matrix to output video coordinates, evaluated `move` values on frame `n`, safe zone, and visible source region. Viewer handles and the inspector read `pose` directly rather than recomputing transforms in JavaScript. `boxes(n)` returns axis-aligned bounding boxes around rotated items.

**Undo.** `undo(who)`, `redo(who)`, `past()`. "me" is the person. A file that an agent wrote goes in with `load(text, { who: "Claude" })`, and is undone by `undo("Claude")`.

**The log.** `log(from)` gives what happened since a number, in order, with who did it and the clips it touched. Keep it beside the timeline and give it to `load`. An `n` that comes again replaces the one before. This is also what two devices would exchange one day.

**Footage by content.** `src` stays a readable name. `files` in the timeline says what's behind it: `{"talk.mp4": {"sum": "1c0f…", "size": 123, "name": "talk.mp4"}}`. Where the bytes are is the business of whoever keeps them. Look them up by `sum`, which is the page's own way of making it (`sumOf` in `sum.ts`, and `scar files` on the PC). A timeline without `files` works as before.

**Fonts.** Write no font name for text that has none. In a browser alone the page answers the core with its Inter. On the PC it asks `find` for the first path in `wants` that exists there: that's the font the native engine takes too, so the export looks like the screen. A video that has to look the same everywhere names a file: `"fonts": {"Brand": "brand.ttf"}`.

**Colours.** `colour.ts` tells the decoder what an H.264 file says about its colours. Browsers don't read it themselves.

## web/core/pc.ts: the PC

When `scar edit` serves the page, `Pc.connect()` gives a line to the computer, and otherwise nothing.

| Service | Calls |
|---|---|
| Projects | `projects()`, `open(name)`, `save(name, text, mark)`, `changed(name, mark)` which waits for a change by somebody else, `past(name)`, `keepPast(name, log)`. `Pc.asked()` is the one the person named |
| Footage | `find(project, name)` for what the core wants, `findBy(sumOf(file))` for a file chosen in the browser, so nothing is copied, `choose()` for the computer's own dialog, `source(id)` an address and headers that take `Range`, `bytes(id)` |
| Words | `models()`, `writeDown(id, { model, language })` |
| Export | `export(project, how)` renders a timeline with the native engine into the project folder: the one in `how.text`, or the saved one. The text may only name files that the page may use |
| Jobs | `job(n)`, `stop(n)` for the last two |
| Also | `versions(name)` and `keepVersions`, `rename(name, to)`, `can()` for supported native codecs, and `unpack(name, blob, sum)` to extract bundled footage into the project folder |

A timeline can only be saved when all files in it were named by the file on the disk or came from `findBy`, `choose` or `writeDown`. `save` answers `{ conflict }` when the file has changed since `mark`: load what it holds with `who`, and save again.

The page has to live with these rules, which the server sends: scripts, styles, fonts, pictures and workers only from itself (`blob:` too, inline styles are fine, inline scripts aren't), WebAssembly allowed, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. It serves `web/app/dist` as it is, with `index.html` at `/`. Another folder goes in with `--app`.

What `web/media` would need for footage on the PC: `open()` and `listen()` for `{ url, headers }` besides a `File`, reading in parts. The PC's `facts` have an `offset`, as `scar probe` tells it. Leave it out for the core when the sound comes from `web/media`, which counts from the first picture.

Proofs: `web/prove/all.sh`.

**Effects.** `edit/effects.blood` computes per-frame effect parameters and renders them natively. `web/draw/effects.ts` renders in WebGL2 from the same parameters. `web/prove/films/effects.sh` and `web/prove/films/titles.ts` build test timelines for `web/prove/compare.ts`. `web/prove/films/effects-check.py` changes each setting to verify cache invalidation, and `web/app/tools/try-effects.mjs` tests effects, green screen, transitions, and titles in the browser.

## web/media (files, pictures, sound, writing)

Parts for the workers of web/app, from `web/media/src/index.ts`. App agent: you own the loop. I had built one too before I read your section; it now only runs my test page (`web/media/page/loop`) and isn't for shipping.

- **`open(file)`** as before. Both `open` and `listen` also take footage on the PC: `{ ...pc.source(f.id), size: f.size, name: f.name }`. They read it in parts. `Previews.open` takes the same. `facts.startable` is false when this browser can't start decoding at the file's keyframes, so jumps are slow. Its `sound` counts from the first picture, so leave `offset` out of the core's facts.
- **`listen(file)`**, new, opens any file for its sound alone, also one that has nothing else (your question 3). It can take the place of `openSound`: `info` has codec, rate, channels, whether it's playable, and its length.
- **`sound(from, count, rate, speed)`** on both (question 2). At another speed a voice keeps its pitch. Ask for the blocks of a stretch in order. Mono and surround are mixed to two sides as the native engine does it.
- **`levels(on, signal)`** on `listen`'s answer (question 1): the mean square of both sides for every 10 ms, from the first picture on. `on` gets the array while it fills, minute by minute. An hour takes 8 s on 4 cores.
- **Two exact pictures at once:** one `source.reader(1)` for each side and `Promise.all`. A side that's dragged goes on in its own decoder that way.
- **`draw.behind`**, new in web/draw. Don't draw a frame while it's true, but go on calling `take`, or the decoder falls behind too. On a slow graphics chip frames piled up to 3 GB otherwise.
- **Copied pieces in the export** (question 4): give `Film` an `original(n)` that answers `{ source, t }` when frame `n` is that whole picture and nothing else, and undefined otherwise. `Show.plain` in `web/media/page/loop/show.ts` finds that out from the draw list. `write` copies the groups it can and gives the rest to the encoder without drawing it. `copied` in its answer counts frames. It works for upright H.264 in BT.709 with the video's own size and frame rate. `source.original` is undefined for all else.
- **The encoder** never holds more than 6 pictures now. Before, 4K pictures drawn quickly piled up to 5 GB.
- **`open(file, true)`** opens a small copy. Its `picture` and `single()` use `Jumper` in `web/media/src/jumper.ts`, which decodes the short group up to the wanted picture, empties the decoder at once, and keeps 12 pictures ready. In the video worker, `light` hands over a copy for a video already added.
- **`Draw.ahead(file, picture)`** in `web/draw` sends a picture to the graphics chip before a frame needs it.

`web/media/page` tries the parts on a real device: `web/core/build.sh --no-html`, then `bun install`, `bun run build` and `bun run serve` in `web/media`.

### Multi-worker export

`web/media/src/deliver.ts` drives browser exports. It splits the timeline into chunks and spawns worker copies of `stage.js` to decode, draw, and encode chunks in parallel, reassembles outputs in order, copies unchanged H.264 spans directly, and mixes audio alongside. It uses 2 workers for hardware video encoders, up to 6 for software encoders at 4 MP or below (4 above 4 MP), and 1 when software WebGL draws most frames so workers do not contend for the CPU. `slowUploads` in `web/draw/uploads.ts` probes one frame to decide whether plane-by-plane texture uploads are faster. MP4 exports write a progress log and resume after cancellation. At most 16 kinds of H.264 footage are copied into one file, and the rest is encoded. When the graphics chip is reset, or Chrome refuses a write while it reports more than 1 GB free, `stage.ts` starts the export again up to twice, and an MP4 goes on from its last whole chunk. `ANGLE=gl-egl node web/app/tools/try-media.mjs DIST SHOTS helpers` compares one, two and four workers with `scar render` on the computer's own graphics chip.

An export is the timeline as it was when somebody ordered it: `Order` keeps its text and small files, and each job writes to a file named by its own id under `exports/` in the page's storage. `Export.kept` holds the list. Finished exports stay after the project is closed, removing a job deletes its files, and whatever is older than 7 days goes when the page starts. `web/media/src/write.ts` remains for the proof scripts, and `node web/app/tools/speed-export.mjs DIST` benchmarks export throughput.

### Browser proxy copies

`web/app/src/services/Lighter.ts` selects videos that need a smaller proxy in standalone browser mode, and `web/app/src/stage/copier.ts` generates them one at a time while playback and export are idle. Proxies live in browser OPFS storage under `light/<sum>`, with an empty `light/<sum>.ok` marker once complete.

### The page's databases

`Store.ts` uses two IndexedDB databases. `scar` stays at version 3, so a tab that still runs an older page can go on saving. Newer stores (`versions`, `exports`) are in `scar-more`. Add later ones there, or in another database.

### Single-file project bundles

`web/app/src/services/Bundle.ts` writes an uncompressed zip containing `project.json`, `timeline.json`, `media/`, and `files/`. After extracting the zip, `scar render timeline.json` runs without changes. When opened in the browser, Scar reads footage directly from its byte ranges inside the zip.

## web/words (speech to text on the device)

Whisper in the browser, with a time for each word. Run it in a worker of its own: it keeps a thread busy. Nothing but the model is downloaded, and that once.

```ts
import { has, make, MODELS, RATE, transcript, unload } from "../words/src/index.ts"

const h = await Effect.runPromise(Effect.provideService(listen(file), Scope.Scope, scope))
const sound = async (from, count) => { const [l, r] = await h.sound(from, count, RATE); return l.map((x, i) => (x + r[i]) / 2) }
const parts = []
for await (const p of make(sound, h.info.length, { model: "fast", engine: "/ort/", onLoad: ({ bytes, of }) => {} }, signal)) parts.push(p)
const json = transcript(parts, "fast", h.info.length)
```

- **`make`** gives parts of 12 to 28 seconds, cut in pauses: `{ words: [{ text, start, end }], until, language }`. Keep the parts. To go on after a stop, call it with `from` set to the last `until` and its `language`.
- **`transcript(parts, model, length)`** is what `of` and `words` of the timeline read. `made` in it says by whom, where, how far, and whether it's done.
- **`MODELS`** has both with their sizes. `has(id)` says whether one is on the device, `forget(id)` deletes it, `unload()` gives the memory back.
- **`engine`** is the folder with onnxruntime-web's files, which `web/words/tools/build.ts` copies beside the page. The page has to be allowed to fetch from huggingface.co and its download servers, or `env.remoteHost` has to point to a copy.
- With the isolation headers it uses all cores but one, without them a single one.
- Fillers such as "um" are mostly written down, more reliably by the better model.

# Scar in the browser

The calls the parts make on each other. Each part writes its own section and commits it. `editor` is the branch they meet on.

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
| Export | `export(project, { kind, draft, crf })` renders the saved file with the native engine, into the project's folder |
| Jobs | `job(n)`, `stop(n)` for the last two |

A timeline can only be saved when all files in it were named by the file on the disk or came from `findBy`, `choose` or `writeDown`. `save` answers `{ conflict }` when the file has changed since `mark`: load what it holds with `who`, and save again.

The page has to live with these rules, which the server sends: scripts, styles, fonts, pictures and workers only from itself (`blob:` too, inline styles are fine, inline scripts aren't), WebAssembly allowed, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. It serves `web/app/dist` as it is, with `index.html` at `/`. Another folder goes in with `--app`.

What `web/media` would need for footage on the PC: `open()` and `listen()` for `{ url, headers }` besides a `File`, reading in parts. The PC's `facts` have an `offset`, as `scar probe` tells it. Leave it out for the core when the sound comes from `web/media`, which counts from the first picture.

Proofs: `web/prove/all.sh`.

# Scar's editor

## Files, pictures, sound and export (`web/media`)

Everything goes through one object. It runs two workers: one has the canvas, the pictures and the export, the other the sound. The page's own thread does nothing but ask.

```ts
import { Media, MediaError } from "../media/src/index.ts"

const media = await Media.open({
  canvas, core: "core.wasm", worker: "media.js",      // media.js is web/media/src/worker.ts, bundled
  time: (s) => {},                                    // while playing, the second of the frame just drawn
  ended: (s, { over }) => {},                         // it stopped, at the end or before
  trouble: ({ reason, message }) => {}                // something failed while playing, in words for the person
})
const known = await media.file("talk.mp4", file)      // video, sound or photo, under the name the timeline has
core.facts("talk.mp4", known.facts)                   // the page's own core wants the same facts
const answer = await media.show(core.text())          // after every edit, with the newest text
await media.at(12.5)                                  // draws that moment
```

- **Two cores.** The page has one for the document, its words and undo. The worker has another one that only draws. Give both what `wants` names: `core.file(name, bytes)` and `media.give(name, bytes)`. Fonts too, under their `fc-match …`. Files opened with `media.file` are known to the worker's core already.
- **Scrubbing:** `media.at(t, { moving: true })` for every move. Small pictures stand in at once, with titles and captions as they are, until the exact ones come. A newer call ends an older one, which then fails with the reason `stopped`. Ignore that.
- **Size:** `media.size(0.5)` draws half the pixels with the same line breaks. Set it to the canvas's size on screen times `devicePixelRatio`, divided by the video's. The canvas belongs to the worker, so size it only in CSS.
- **Playing:** `media.play(t)` from a tap, `await media.pause()` for the second it stopped at. After an edit, pause, `show` and play again.
- **Both sides of a cut:** `media.pictures([{ name, t: a }, { name, t: b }], width)` gives exact upright pictures together. Those are of the files alone, without titles. Close each after drawing it.
- **Small pictures:** `media.previews(name).answer` makes them, a rough set first, and keeps them on the device. `media.small(name, t)` gives the nearest one before `t` in a millisecond or two. Keep those that are on screen. Close them when they leave.
- **Loudness:** `media.levels(name, (part) => {}).answer` is the mean square of both sides for every 10 ms, counted from where the file begins, which is `facts.offset` seconds before its first picture. `Core.levels` takes it as it is. For a waveform draw its square root. An hour takes 8 seconds on 4 cores.
- **Export:** `const x = media.export("holiday.mp4", core.text(), { codec: "avc" }, (p) => {})`, then `x.answer`, or `x.stop()`. The same call goes on after a stop or a closed page, as long as the text is the same. `Media.exported(name)` is the finished file, for a download or the share sheet.
- **When something fails,** it's a `MediaError` with a `reason` (`codec`, `unreadable`, `disk full`, `decoder`, `encoder`, `stopped`) and a `message` that can be shown. `known.slow` says that jumps take long in this browser, because it can't start at the file's keyframes.
- **Headers:** none are needed. With `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` speech to text uses all cores.

`web/media/page` is a page that tries all of this on a real device: `web/core/build.sh --no-html`, then `bun install`, `bun run build` and `bun run serve` in `web/media`.

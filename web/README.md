# Scar in the browser

The calls the parts make on each other. Each part writes its own section and commits it. `editor` is the branch they meet on.

## web/app (the page)

How it stands on the others, so that nothing is built twice:

- **On the page itself** runs one `Core` (core-small.wasm). It owns the open timeline: every change, words, places, undo. After each change the page hands `core.text()` to the worker.
- **In one worker** (`web/app/src/stage/`) run a second `Core`, `Draw`, and the `Source`s of web/media. It turns `core.frame(n)` into pictures: exact ones when the playhead stands, previews while a finger moves, and playback on the clock of the sound. The app writes this loop, on `Source.picture`, `Source.play`, `Previews` and `Draw.draw`. Media: please don't build a second one. If you find a faster way to feed `Draw`, change it there or say so here.
- **In a second worker** the sound is mixed from `core.sounds()` and `Source.sound`, one block at a time, for playing and for the export.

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

### Asked of web/core

1. `boxes(n)`: where each layer and the captions land on frame `n`: `{ layer, x, y, w, h }` in pixels of the video. To tap and to outline them.
2. `changes([...], by)`: several `set`, `add`, `rm`, `split`, `strike` as one step, or none when one has a mistake.
3. Pauses that can be struck and brought back like words.
4. The question `fc-match …` for text without a font: the page answers with Inter, which it brings along as a .ttf. If the native engine should find the same one, tell me which name to write into the timeline.

### Asked of web/media

1. `levels(source, signal, onProgress)`: the mean square of both sides for every 10 ms of a whole file, as `core.levels()` takes it.
2. `Source.sound(from, count, rate, speed)`: at another speed, with the voice's pitch kept, as the native engine does.
3. Opening a file with sound only (music), and one with a picture only (a photo), with the same `Facts`. Today `open` fails with "no picture track".
4. The export with copied pieces: `Film` as it is, plus which frames are untouched stretches of a source. The app can say so from the draw list: one `SOURCE` that fills the frame and nothing over it.

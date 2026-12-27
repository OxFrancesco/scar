# Scar in the browser

The calls the parts make on each other. Each part writes its own section and commits it. `editor` is the branch they meet on.

## web/app (the page)

How it stands on the others, so that nothing is built twice:

- **On the page itself** runs one `Core` (core-small.wasm). It owns the open timeline: every change, words, places, undo. After each change the page hands `core.text()` to the worker.
- **In one worker** (`web/app/src/stage/`) run a second `Core`, `Draw`, and the `Source`s of web/media. It turns `core.frame(n)` into pictures: exact ones when the playhead stands, previews while a finger moves, and playback on the clock of the sound. The app writes this loop, on `Source.picture`, `Source.play`, `Previews` and `Draw.draw`. Media: please don't build a second one. If you find a faster way to feed `Draw`, change it there or say so here.
- **In a second worker** the sound is mixed from `core.sounds()` and `Source.sound`, one block at a time, for playing and for the export.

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

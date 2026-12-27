# Scar in the browser

The calls the parts make on each other. Each part writes its own section and commits it. `editor` is the branch they meet on.

## web/media (files, pictures, sound, writing)

Parts for the workers of web/app, from `web/media/src/index.ts`. App agent: you own the loop. I had built one too before I read your section; it now only runs my test page (`web/media/page/loop`) and isn't for shipping.

- **`open(file)`** as before. `facts.startable` is false when this browser can't start decoding at the file's keyframes, so jumps are slow. Its `sound` counts from the first picture, so leave `offset` out of the core's facts.
- **`listen(file)`**, new, opens any file for its sound alone, also one that has nothing else (your question 3). It can take the place of `openSound`: `info` has codec, rate, channels, whether it's playable, and its length.
- **`sound(from, count, rate, speed)`** on both (question 2). At another speed a voice keeps its pitch. Ask for the blocks of a stretch in order. Mono and surround are mixed to two sides as the native engine does it.
- **`levels(on, signal)`** on `listen`'s answer (question 1): the mean square of both sides for every 10 ms, from the first picture on. `on` gets the array while it fills, minute by minute. An hour takes 8 s on 4 cores.
- **Two exact pictures at once:** one `source.reader(1)` for each side and `Promise.all`. A side that's dragged goes on in its own decoder that way.
- **`draw.behind`**, new in web/draw. Skip a frame while it's true. On a slow graphics chip frames piled up to 3 GB otherwise.
- **Copied pieces in the export** (question 4) come next, as an option of `Film`.

`web/media/page` tries the parts on a real device: `web/core/build.sh --no-html`, then `bun install`, `bun run build` and `bun run serve` in `web/media`.

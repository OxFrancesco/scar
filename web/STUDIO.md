# The studio: a cutting room in the browser

The goal is an editor with the reach of DaVinci Resolve, on the web. Several people build it at once, each with files of their own. This is what they share.

## What has to hold

- **One film, two engines.** The page draws with WebGL2 (`web/draw`) and mixes sound in a worker. `scar render` draws with Blood (`scar/`, `edit/draw.blood`) and mixes in `edit/sound.blood`. Both read the same timeline through the same core (`edit/*.blood`, compiled to WebAssembly by `web/core/build.sh`). A setting counts as done when it's in the schema, looks or sounds the same in both, and both exports have it. Work out numbers once, in Blood, and hand the result to the page (a colour table, a matrix, filter coefficients), rather than writing the same sums twice.
- **It works in a plain browser** without `scar edit`, exports included.
- **Old timelines stay as they are.** Settings are optional, and a film without them renders bit for bit as before. The render cache has to notice every new setting.
- **Smooth.** What a hand turns follows at 60 pictures a second in Full HD. Nothing on the page's thread takes longer than 8 ms.
- **Every change is one undo**, through `Desk` (`begin`, `live`, `commit`, or `edit`).
- **Quiet design.** Load the design-system skill and use the tokens in `ttheme.tokens.css` and the controls in `pages/kit.ts`. No slogans, counts, badges, explaining footers or labels that say what's plain to see. Dark and light. Names in the page are plain English.

- **Resolve's keys, one to one.** `pages/commands.ts` has DaVinci Resolve's own default shortcuts. A page says what it can do with `command(id, run)` and never listens for keys itself. When a key isn't right or is missing, look it up in Blackmagic's manual, which lies on the cloud machine as text (`~/manual/m.txt`), and correct the table there. What a key does has to be what Resolve does with it, also in the details, such as whether a gap stays. Buttons show their key in their title with `written(id)`.

## Where things go

`web/app/src/pages/` has a folder for each page of the studio. `room.ts` says what a page is and gets, `kit.ts` has the controls. The Edit page's inspector is a list of parts (`edit/parts/index.ts`), and its left side a list of tabs (`edit/tabs/index.ts`). New Blood goes in a file of its own, with as few lines as possible in `schema.blood`, `timeline.blood`, `draw.blood` and `core.blood`. The same for `web/draw/draw.ts` and `shaders.ts`.

| Who | Pages and files of their own | Settings in the timeline | Numbers in the draw list (`web/core/core.blood`) |
|---|---|---|---|
| colour | `pages/colour/`, `edit/grade.blood`, `web/draw/grade.ts`, scopes | `grade` on clips, image and video layers | 20 to 24 |
| motion | `edit/parts/transform.ts`, `edit/parts/keys.ts`, handles on the picture, `edit/motion.blood` | `move` with keys, `blend`, `mask`, `flip` | 25 to 29 |
| effects | `edit/parts/effects.ts`, `edit/tabs/effects.ts`, `edit/tabs/titles.ts`, `edit/effects.blood`, `web/draw/effects.ts` | `effects` list, `key` for green screens | 30 to 39 |
| timeline | `web/app/src/page/` with `cut.ts` (what cuts do), `cutter.ts` (`desk.cutter`), `tracks.ts` (the timeline), `keys.ts` (what the keys do), `asks.ts`, and `timeline.ts`, `lanes.ts`, `desk.ts`, `acts.ts`; `pages/commands.ts` | `track`, `tracks` (name, lock, hide), `markers`, `off`, `link`, `freeze`, `speed` of sounds | none |
| sound | `pages/sound/`, `edit/parts/sound.ts`, `edit/mixer.blood`, the sound worker | `tracks` (volume, pan, mute, solo), `eq`, `compressor`, `gate`, volume keys | none |
| media | `edit/tabs/media.ts`, `pages/deliver/`, `services/Export.ts`, `web/media/src/write.ts`, smaller copies in a plain browser | `bins` | none |

Somebody else's file may be changed when there's no other way, by a few lines, and is named in the report.

## Building and trying

The laptop is small and has an ARM processor, and the core builds on x86 only. So everything that builds, renders or opens a browser runs on the cloud machine: `scar-box NAME 'commands'` copies this worktree there and runs them (see the script). `scar-box NAME --get out/shots/x.png DIR` brings files back.

- `web/core/build.sh --no-html` and `web/core/build.sh` after a change in Blood that the page needs.
- `bash web/prove/films/studio.sh out/film out/clips` makes a film to try things on, and `node web/app/tools/pages.mjs out/film/film.json out/shots` takes pictures of the pages. Import `studio` from it for a test of your own, `web/app/tools/try-NAME.mjs`, which works in the real page as a person would and compares the page's picture or sound with `scar still` or `scar render`.
- `out/prove` has footage for `cd web/prove && bun pc.ts ../../out/prove ../../out/shots`.
- `blood test scar`, `web/prove/pc.ts`, `bench/cache/check.py` and `edit/prove/run.sh` have to pass still.

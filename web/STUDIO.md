# Studio guide

How the browser editor's pages, slots, commands, draw pipeline, and tests fit together.

## Architecture and invariants

- **One timeline, two engines.** The browser draws frames in WebGL2 (`web/draw/`) and mixes audio in an AudioWorklet (`web/app/src/stage/speaker.ts`) backed by `mixer.wasm`. `scar render` draws in Blood (`scar/`, `edit/draw.blood`) and mixes in `edit/sound.blood` and `scar/mixer.blood`. Both read the same JSON timeline through `edit/*.blood`, which `web/core/build.sh` compiles to WebAssembly. Compute tables, matrices, and filter coefficients once in Blood and pass them to the browser rather than duplicating the math in TypeScript.
- **Standalone browser support.** Every page, preview, and export works in a plain browser without `scar edit`.
- **Backward compatibility and cache invalidation.** New timeline fields are optional so existing timelines render bit for bit as before. Every new visual or audio field must invalidate the render cache.
- **Frame budget.** Interactive edits target 60 fps in Full HD, keeping main-thread work under 8 ms per frame.
- **Single-undo edits.** Every user change goes through `Desk` (`edit`, or `begin`, `live`, and `commit` while dragging) so it collapses into one undo step.
- **Design tokens.** UI components use the tokens in `web/app/src/ui/ttheme.tokens.css` and shared controls in `web/app/src/pages/kit.ts` in both light and dark modes.

## Pages and slots

`web/app/src/pages/room.ts` defines the page contract:

- `Page`: `{ id, name, left?, source?, side?, below? }` where `id` is `"edit" | "colour" | "sound" | "deliver"`.
- `Fill`: `(room: Room, node: HTMLElement) => () => void`. A slot mounts into `node`, subscribes to `room.desk.on`, and returns a teardown function.
- `Room`: bundles `desk`, the `pictures` and `ears` worker clients, `pool`, `smalls`, `queue`, `can`, `table` (for importing `.cube` LUTs), `go` (page switch), `bring`, `say`, `keep`, and `order`.

`web/app/src/pages/index.ts` registers the four pages in order: `Edit`, `Colour`, `Sound`, and `Deliver`. `web/app/src/ui/App.ts` mounts a page's slots around the viewer on wide screens. Omitting `left`, `source`, or `side` gives that space to the viewer. Omitting `below` keeps the shared Edit timeline in place. On smaller screens, `App.ts` renders only the `Edit` page.

- **Edit** (`web/app/src/pages/edit/index.ts`): `left` renders a tab strip from `pages/edit/tabs/index.ts` (`Media`, `Effects`, `Titles`, plus `Text` when the timeline has a transcript). `source` mounts the source viewer (`pages/edit/source.ts`). `side` mounts every inspector section in `pages/edit/parts/index.ts` (`titles`, `letters`, `transition`, `key`, `effects`, `transform`, `keys`, `sound`), and each section hides itself when it does not apply to the current selection. `below` is omitted so the multi-track timeline stays mounted.
- **Colour** (`web/app/src/pages/colour/index.ts`): `left` holds `Stills` and `Looks` tabs (`gallery.ts`), `side` holds the node graph (`nodes.ts`), and `below` holds the clip strip, wheels, curves, qualifier, windows, and scopes.
- **Sound** (`web/app/src/pages/sound/index.ts`): `side` holds the loudness meter (`loud.ts`), and `below` holds the track lanes (`lanes.ts`), recording controls (`record.ts`), mixer strips (`strips.ts`), and floating EQ and dynamics window (`window.ts`).
- **Deliver** (`web/app/src/pages/deliver/index.ts`): `left` holds presets and export settings (`settings.ts`), and `side` holds the render queue (`list.ts`).

On phones and the unfolded Fold, `web/app/src/pages/hand/index.ts` renders the toolbar for the current selection and opens panels over the timeline. `panels.ts` lists the panels in `PANELS` and builds each from the same `Fill` functions as the wide pages, so you can reuse a new desktop part there. `hand.css` sets the sizes for touch. Run `tools/try-hand.mjs DIST SHOTS` to test every tool by touch.

## Commands and shortcuts

`web/app/src/pages/commands.ts` defines every keyboard shortcut in `KEYS`, matching DaVinci Resolve's default bindings.

- Pages and components register handlers with `command(id, run)` and do not attach their own keydown listeners. The most recently registered handler runs first; returning `false` passes the command to the previous handler.
- Entries with `on` apply only on the listed pages. Entries with `browser: true` are shortcuts browsers reserve in normal tabs, so they work in installed app windows or from menus and the shortcut list.
- Every entry needs a handler on each page it applies to. The `flags` group of `try-timeline.mjs` fails when one has none.
- While something is held, only playing, navigation, undo and redo run. Escape, `pointercancel`, undo and a page change put it back. Anything that can be held outside a timeline change adds its own way back to `desk.backs`.
- `written(id)` formats a shortcut for tooltips using the host OS modifier labels.
- `listen(page)` runs while a studio page is open and ignores keystrokes inside text inputs. `web/app/src/page/keys.ts` renders the searchable shortcut dialog opened with `Ctrl+Alt+K` (`Cmd+Option+K` on macOS).

## Projects and empty states

- `services/Projects.ts` stores one record per video. `in` names its project; a record without `in` is its own project, from before projects existed.
- Opening a video adds to its pool any clips that other videos in the same project imported. `asAlways` in `web/app/src/services/Pool.ts` also writes those clips into the video's saved undo history as if they had always been there. Without that rewrite, undo refuses any saved step whose result no longer matches the timeline. `had` lists clips it has had, so a clip removed from its media pool does not come back.
- An empty video is a timeline with one clip that has only a `duration`.
- `ui/scenes.ts` holds empty-state drawings, `ui/scenes.css` their animations, and `ui/film.ts` the start page film. Call `empty(scene, words, ...actions)` to add an empty state.
- `tools/try-projects.mjs DIST SHOTS` tests projects, both exports, and `scar unpack`.

## Code layout and draw-list opcodes

Keep new Blood code in its own file under `edit/` and limit changes in `edit/schema.blood`, `edit/timeline.blood`, `edit/draw.blood`, `web/core/core.blood`, `web/draw/draw.ts`, and `web/draw/shaders.ts`.

`web/core/core.blood` emits flat numeric draw lists consumed by `web/draw/draw.ts` (constants exported from `web/core/core.ts` and `web/draw/effects.ts`): base draw operations use opcodes `1` to `12`, grading uses `20` (`GRADE`), motion uses `25` (`CUT`) and `26` (`SMEAR`), and effects use `30` (`FX`), `31` (`KEYED`), and `32` (`AS_BELOW`).

| Area | Files | Timeline fields | Draw opcodes |
|---|---|---|---|
| Colour | `web/app/src/pages/colour/`, `edit/grade.blood`, `web/draw/grade.ts` | `grade` on clips, image and video layers, and adjustment layers | `20` (`GRADE`) |
| Motion | `web/app/src/pages/edit/parts/transform.ts`, `parts/keys.ts`, `web/app/src/pages/edit/handles.ts`, `edit/motion.blood` | `move`, `blend`, `mask`, `flip` | `25` (`CUT`), `26` (`SMEAR`) |
| Effects | `web/app/src/pages/edit/parts/effects.ts`, `parts/key.ts`, `tabs/effects.ts`, `tabs/titles.ts`, `edit/effects.blood`, `web/draw/effects.ts` | `effects`, `key` | `30` (`FX`), `31` (`KEYED`), `32` (`AS_BELOW`) |
| Timeline | `web/app/src/page/` (`cut.ts`, `cutter.ts`, `tracks.ts`, `keys.ts`, `asks.ts`, `timeline.ts`, `lanes.ts`, `desk.ts`, `acts.ts`), `web/app/src/pages/commands.ts` | `track`, `tracks` (`name`, `lock`, `hide`), `markers`, `off`, `link`, `freeze`, audio `speed` | none |
| Sound | `web/app/src/pages/sound/`, `web/app/src/pages/edit/parts/sound.ts`, `edit/mixer.blood`, `scar/mixer.blood`, `web/app/src/stage/speaker.ts`, `web/app/src/stage/sounds.ts` | `tracks` (`volume`, `pan`, `mute`, `solo`, `eq`, `gate`, `deesser`, `compressor`, `limiter`), `pan`, `levels`, `pitch`, `denoise`, `fadeInCurve`, `fadeOutCurve` | none |
| Media | `web/app/src/pages/edit/tabs/media.ts`, `web/app/src/pages/deliver/`, `web/app/src/services/Export.ts`, `web/app/src/services/Lighter.ts`, `web/app/src/services/Bundle.ts`, `web/media/src/deliver.ts`, `web/media/src/write.ts` | `bins` (`files` with `in`, `out`, `split`, `flags`, and `subclips`) | none |

## Building and testing

`web/core/build.sh` requires x86-64 Linux because it downloads the x86-64 `wasi-sdk`. On another architecture or OS, run the builds on an x86-64 Linux machine.

- Rebuild WebAssembly after Blood changes: `./web/core/build.sh --no-html` (produces `web/build/core-small.wasm` and `web/build/mixer.wasm`) and `./web/core/build.sh` (produces `web/build/core.wasm` and `web/build/mixer.wasm`).
- Build the browser app: `cd web/app && bun install && bun run build` (use `bun build.ts --dev` to expose `window.scar` for tools that inspect state).
- Generate sample footage and a studio test timeline: `bash bench/clips.sh out/clips` and `bash web/prove/films/studio.sh out/film out/clips`.
- Capture screenshots of all four pages: `node web/app/tools/pages.mjs out/film/film.json out/shots`.
- End-to-end browser tests live in `web/app/tools/try-*.mjs` (`try-colour.mjs`, `try-effects.mjs`, `try-keys.mjs`, `try-media.mjs`, `try-motion.mjs`, `try-sound.mjs`, `try-timeline.mjs`, `try-undo.mjs`). They import `studio` from `web/app/tools/pages.mjs`, drive the real UI, and compare output frames or audio against `scar still` and `scar render`.
- Core and server proofs: `cd web/prove && bun pc.ts ../../out/prove ../../out/shots` (requires footage from `web/prove/footage.sh`), `python3 edit/prove/odd.py edit/scar out/prove`, `blood test scar`, `bench/cache/check.py`, `edit/prove/run.sh`, `edit/prove/desk.py`, `edit/prove/desk_cache.py`, and `web/prove/films/effects-check.py`.

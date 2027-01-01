# Editing videos with `scar`

One JSON file describes the video. `scar` checks it, shows frames of it and renders it. Nothing is compiled, except once after Scar itself changed.

## Steps

```sh
scar probe talk.mp4 screen.mp4                 # size, length, frame rate, sound
scar silences talk.mp4                         # quiet stretches, and the parts to keep
scar new edit.json talk.mp4@1.2-8.5 screen.mp4 --size 1080x1920 --captions talk.json --music song.mp3
scar check edit.json --json                    # every mistake at once, and when each clip and layer is on
scar sheet edit.json sheet.png                 # look at this picture before rendering
scar render edit.json draft.mp4 --draft        # half size, quick
scar render edit.json out.mp4 --crf 18
```

Change the file by hand, or with `set`, `add`, `rm` and `split`. Those write nothing when the change would add a mistake, and neither do the commands for words below.

```sh
scar set edit.json hook.out 4.2 title.text "Ten cuts" clips[1].zoom 1.12 title.exit null
scar add edit.json layers '{"id": "logo", "type": "image", "src": "logo.png", "at": "top-left", "width": 160}'
scar split edit.json 4.5
scar rm edit.json logo c3
```

## By the words

A recording with a transcript can be edited like a text.

```sh
scar words edit.json                           # the text with word numbers. [Struck words] stand in brackets
scar strike edit.json 12-18 40 "you know"      # cuts words out
scar strike edit.json "so this … anyway"       # from the first of these words to the last
scar strike edit.json 52/53 --pauses 0.8       # shortens the pause between two words, and all of 0.8 s or more
scar restore edit.json 12-18                   # brings them back, and the file is as it was before
scar move edit.json 120-164 --before 12
```

Numbers are those of the recording and never change, so several edits can be planned from one `words`. Below the text, `words` lists what may be worth striking: `filler`, `maybe` (words such as "like" that sometimes matter), `broken` words, `noise`, words `doubled` in a row, and a `take` that was said again, with where. It strikes nothing itself. Read around each one, and keep the last complete take. After a round of edits, read `words` once more from start to end, without the brackets.

Cuts go into the quiet beside a word, found in the sound. A warning names words that had no quiet beside them: listen there. A pause that's cut keeps what's natural between two words, and in the text it stands in brackets too. The transcript is the one of the captions, or `"words": {"talk.mp4": "talk.json"}` in the timeline when the video shows none. With `--json`, `lines` has each line with its clip and times, `cut` the struck numbers in it, and `found` the hints. `--each` adds every word.

## Together with a person

`scar edit film.json` opens the editor in the browser and runs until it's stopped, so start it in the background. Commands can change the same file meanwhile: the page takes them over, as your changes, and the person can undo theirs without undoing yours.

## More

`still edit.json 2.5 frame.png` draws one frame. `cut out.mp4 a.mp4@1-4 b.mp4` trims and joins without a timeline. `new` and `cut` take `--tight`, which leaves silences out. `scar COMMAND --help` has the options, and `scar schema` prints every setting with its meaning.

`render` and `still` accept `--resize 3840x2160` to render at another resolution of the same aspect ratio, and `render` accepts `--rate 25` to change the frame rate. With `--frames A-B`, frame numbers count at that output rate. `--codec h265`, `av1`, `vp9`, or `prores` sets the output codec.

No command writes over the timeline or a file it names. Results appear under their name once they're finished, so a render that fails or is stopped leaves the old one. Two changes to a timeline at once wait for each other.

A render keeps its finished pieces in `~/.cache/scar` (2 GB at most), so the next one draws only what changed. `rendered` and `reused` in the answer count the frames. Drafts and full renders have pieces of their own. `--no-cache` leaves it out, `--cache-size 5G` allows more, and `SCAR_CACHE` names another folder. `--copy-footage` copies clips that nothing is drawn on instead of encoding them again: faster, with the quality and size of the original. It works for upright H.264 in the video's own size and frame rate.

Several renders at once are fine. They share the computer, leave memory and processor time to everything else, and wait their turn when there's no room, which `waited` counts in seconds. `slowed` says that fewer workers drew than on an idle computer, because memory was short or other renders ran. `--load full` turns that off, for a machine that only renders.

With `--json`, stdout is one object: `ok`, `command`, the results, `errors` and `warnings`. Each error has a `path` such as `clips[2].out` and a `message` with the fix. The same messages go to stderr. Exit codes: 0 done, 1 something's wrong with the timeline or a file, 2 the command was written wrong.

## A timeline

```json
{
  "size": [1080, 1920],
  "fps": 30,
  "clips": [
    {"id": "hook", "src": "talk.mp4", "in": 1.2, "out": 4.8},
    {"id": "why", "src": "talk.mp4", "in": 7.5, "out": 12, "zoom": 1.12},
    {"id": "demo", "src": "screen.mp4", "in": 3, "out": 9, "fit": "blur",
     "zoom": [{"t": 0, "scale": 1}, {"t": 1, "scale": 1.8, "x": 0.3, "y": 0.4}]}
  ],
  "layers": [
    {"id": "title", "type": "text", "text": "Ten cuts", "end": 2, "at": "top", "enter": "rise"},
    {"id": "face", "type": "video", "src": "talk.mp4", "in": 12, "clip": "demo", "at": "top-right", "width": 320, "radius": 24},
    {"id": "said", "type": "captions", "src": "talk.json", "of": "talk.mp4", "active": "#ffd400", "outline": 8, "hide": ["title"]}
  ],
  "audio": [
    {"id": "music", "src": "song.mp3", "volume": "-17dB", "fadeIn": 0.5, "fadeOut": 2, "duck": true}
  ]
}
```

- Times are seconds. Sizes are pixels of the finished video, or parts of it such as `"50%"`. Paths count from the timeline's folder.
- `size` and `fps` come from the first clip when left out (60 fps at most). Frame rates are whole numbers: 29.97 becomes 30, and sound stays in sync.
- `files` says what footage is by its content: `scar files edit.json --note` writes it. A video, sound or picture that was moved within the timeline's folder, or renamed, is found again by it. Without it only the path counts.
- `bins` stores the editor's media pool, including files not placed on the timeline yet. Renders ignore it. Example: `[{"id": "master", "files": {"talk.mp4": {"name": "First take", "in": 1.2, "out": 8.5}}}, {"id": "day-2", "name": "Second day", "in": "master", "files": {"walk.mp4": {}}}]`. A bin's `in` names its parent bin. A file's `name` is its display label in the editor, and `in` and `out` store its marked source range. `split` marks picture and sound apart (`{"video": {"in": 1, "out": 4}, "audio": {"in": 0.5, "out": 4}}`), with `in` and `out` around both. `flags` lists marker colours that tag the file everywhere. `subclips` lists parts of files as pool items of their own: `{"walk.mp4#1": {"of": "walk.mp4", "name": "The turn", "start": 3, "end": 7}}`. Clips still name the file itself in `src`. Add footage here to provide media without placing it on the timeline.
- `words` names transcripts of recordings: `{"talk.mp4": "talk.json"}`. Captions with `of` count too.
- An `id` is optional and unique in the whole file. Without one, the address is `clips[0]`.
- Unknown settings are errors.

## Clips

They play in order with hard cuts.

| Setting | Meaning |
|---|---|
| `src` | A video or a picture. Without it, a plain card of `color` |
| `in`, `out` | Seconds of the file. The whole file when left out |
| `struck` | Parts of a video that are left out, as `[[3.2, 4.1]]` in seconds of the file. `strike` writes them. What hangs on the clip, and its `zoom`, still count as if nothing were struck, and move along |
| `duration` | Only for pictures and cards |
| `speed`, `volume` | 2 is twice as fast, and voices keep their pitch. Volume is 0.5 or `"-6dB"` |
| `sound` | Another file to hear at the same `in` and `out`, such as a cleaned-up voice |
| `fit` | `cover` cuts the overhang, `contain` shows it all, `blur` fills the rest with a blurred copy |
| `focus` | What `cover` keeps in view, as `[0.5, 0.3]` |
| `crop`, `box`, `radius` | The part of the file to use, where it goes, round corners |
| `zoom` | `1.12`, or `{"scale", "x", "y"}`, or keys with `t` in seconds from the clip's start. `x` and `y` are 0 to 1 across the picture |
| `look` | A name such as `golden-hour`, a `.cube` file, or `{"name", "amount", "brightness", "contrast", "saturation"}` |
| `grade` | Node-based colour grading, see below. Applied before `look` |
| `transition` | Incoming transition: `"fade"` or `{"type": "slide", "duration": 0.4, "direction": "from-right", "ease": "out"}`. Clips overlap, shortening the video |
| `key`, `effects` | Chroma key and video effects, see below |
| `fadeIn`, `fadeOut` | From and to the background and silence |
| `freeze` | `true` holds the frame at `in`, muted, for `duration` seconds |
| `off` | `true` hides the clip and mutes its sound while keeping its duration on the timeline |

A gap is a card with only `duration`, such as `{"duration": 1.5}`. It shows the background.

A split screen is a clip with `"box": "right"` and a video layer with `"box": "left"`. A cutaway is a video layer over the whole frame. Layers are silent unless they have a `volume`, so the clip keeps talking.

## Layers

Later ones lie on top. All have `start`, `end`, `enter`, `exit` and `opacity`. With `"clip": "demo"`, `start` and `end` count from where that clip starts, so they move with it. `enter` and `exit` are `fade`, `rise`, `drop`, `left`, `right` or `pop`, or `{"type": "rise", "duration": 0.3}`.

| Type | Its own settings |
|---|---|
| `text` | `text`, `at`, `width`, `size`, `font`, `weight`, `color`, `align`, `background`, `padding`, `radius`, `outline`, `shadow` |
| `image`, `video` | `src`, then `at` and `width`, or `box`. Also `fit`, `focus`, `crop`, `radius`, `zoom`, `grade`, `key`, `effects`. Videos: `in`, `speed`, `volume`, `look` |
| `html` | `html` or `src`, and `box`. CSS animations start with the layer. Paths resolve from the timeline folder. No scripts. `font` sets the default font for text without one. `var(--layer)` holds the layer duration, and `in` offsets animation start by that many seconds |
| `adjustment` | Applies `effects`, `grade`, and `look` to everything below it, optionally restricted by `box` and `radius`. `opacity` scales its strength |
| `captions` | `src`, `of`, `at`, `lines`, `hold`, `active`, `plate`, `pop`, `hide`, and the letters' settings of `text` |

- `at` is `top`, `center`, `off-center`, `bottom`, `left`, `right`, a corner such as `top-right`, or `[x, y]` for the middle.
- Named places keep out of what Instagram covers on tall videos: at 1080 by 1920 that leaves 220 to 1430 down, and 130 to 950 across (870 below 890). Elsewhere they leave 5%. `check` warns about text outside of it.
- Captions read Remotion's JSON, word times from Whisper or ElevenLabs, SRT and VTT. With `of`, their times are those of that recording, and they follow its cuts and speed. Without it, times count from the start of the video.
- Lines follow the recording: they end at sentences and at silences of half a second, cut out or not. So an edit leaves the lines of other clips alone.
- `hide` names layers that say the same words. Captions stay away while one is on.
- `font` is a name from the timeline's `fonts`, a `.ttf` file, or an installed font. `scar font "Inter" 700 inter.ttf` downloads one.

## Grading

`grade` works on clips, image and video layers, and adjustment layers. It runs after `key` and before `look` and `effects`. Its `nodes` list (up to 32) applies corrections in order:

```json
"grade": {"nodes": [
  {"name": "Balance", "gain": [1.05, 1, 0.95, 1.1], "temperature": -8, "contrast": 1.15, "saturation": 1.1},
  {"name": "Skin", "pick": {"hue": [22, 40, 15], "saturation": [0.1, 0.6, 0.08]}, "exposure": 0.3},
  {"name": "Sky", "window": {"shape": "gradient", "y": 0.4, "soft": 0.3}, "exposure": -0.5, "amount": 0.8}
]}
```

- `lift` (shadows), `gamma` (midtones), `gain` (highlights), and `offset` (all tones) take four numbers: `[red, green, blue, master]`. Defaults are `[0, 0, 0, 0]`, except `gain` at `[1, 1, 1, 1]`. Small adjustments are visible, such as `0.03` on `lift`.
- `temperature`, `tint`, `highlights`, and `shadows` run from -100 to 100. `exposure` is in stops, `contrast` pivots around `pivot` (default `0.435`), `hue` rotates in degrees, and `saturation` defaults to 1.
- `curves` takes point lists: `master`, `red`, `green`, and `blue` from 0 to 1 on both axes, `hueHue`, `hueSaturation`, and `hueLuminance` keyed by hue in degrees, and `luminanceSaturation`.
- `lut` names a `.cube` file or a built-in look, applied last in its node.
- `pick` qualifies a colour range: `hue` takes `[center, width, softness]` in degrees; `saturation` and `luminance` take `[low, high, softness]` from 0 to 1.
- `window` restricts a node to a shape: `round`, `box`, or `gradient` (everything above a line). Coordinates are relative to the clip's own image, so a window moves with `zoom` and `move` transforms but does not track moving subjects inside the footage.
- `amount` scales node opacity, `off` bypasses the node, and `outside` inverts its combined `pick` and `window` mask.
- `versions` keeps other grades of the same clip for the editor to switch between, and `version` says which one `nodes` is, counted from 1. Its own place in the list is `{}`. Renders only use `nodes`.
- `"join": "parallel"` feeds the node the same input as the previous node and blends both results. `"join": "layer"` composites it over the previous node.

Inspect changes with `scar still`, comparing against a render with `"off": true` on `grade`.

## Effects and green screens

```json
{"src": "talk.mp4", "key": {"color": "#25b04e", "shrink": 1}, "effects": [{"type": "glow", "strength": 0.6}, {"type": "grain"}]}
```

`effects` runs in list order: `blur`, `sharpen`, `glow`, `vignette`, `grain`, `chromatic-aberration`, `pixelate`, `mirror`, `posterize`, `edge-glow`, `light-leak`, and `lens-distortion`. Run `scar schema` for each effect's parameters. All parameters are optional, and `"on": false` bypasses an effect while keeping its settings. Effects stay within the clip or layer bounds. To blur a face or number plate, place an `adjustment` layer with a `box` over it.

`key` removes a green or blue screen before grading and effects. Set `color` to the screen colour sampled from a frame rather than pure green. Higher `reach` removes a wider range around `color`, `softness` preserves hair and soft edges, `shrink` and `feather` refine the matte edge, and `spill` removes colour spill from the foreground. Whatever lies underneath shows through. On a clip, the background `color` shows through, so place keyed subjects on a `video` layer above the replacement background. `"view": "mask"` outputs the matte in white, including in renders, so remove it before exporting.

## Moving, cropping, masks and blending

Clips and layers support these fields on top of `box`, `at`, `zoom`, `enter`, and `exit`:

```json
{"id": "face", "type": "video", "src": "talk.mp4", "box": [1200, 200, 480, 270], "blend": "screen", "flip": "across",
 "move": {"x": [{"t": 0, "v": -300}, {"t": 1, "v": 0, "ease": "out"}], "scale": 1.2, "rotation": 8, "blur": 0.5},
 "mask": {"shape": "ellipse", "width": 0.8, "height": 0.9, "soft": 40}}
```

| Setting | Meaning |
|---|---|
| `move` | `x` and `y` offset in pixels, `scale` plus optional `scaleX` and `scaleY`, `rotation` in clockwise degrees, `anchorX` and `anchorY` from 0 to 1 across the box, `opacity`, `cropLeft`, `cropRight`, `cropTop`, `cropBottom`, and `cropSoft`. Each accepts a number or a keyframe list |
| `move.blur` | Motion blur driven by `move` keyframes, where 0.5 matches a 180-degree shutter. `enter`, `exit`, and `zoom` do not add motion blur |
| `flip` | `across`, `down`, or `both` |
| `mask` | `rectangle`, `ellipse`, or `polygon`. `x`, `y`, `width`, `height`, and `points` are fractions of the item's box; `soft` and `radius` are in pixels |
| `blend` | Layers only: `multiply`, `screen`, `overlay`, `soft-light`, `hard-light`, `add`, `darken`, `lighten`, `difference`, `color-dodge`, `color-burn` |

- Each keyframe is `{"t", "v", "ease"}`. `t` is in seconds from the start of the clip or layer, and `ease` controls interpolation from the previous keyframe (`linear`, `in`, `out`, `in-out`, or four cubic-bezier numbers).
- `crop` chooses which part of the source fills the box. Crop properties inside `move` trim the edges in place without resizing the rest. Negative `cropSoft` feathers inside the cut edge; positive values feather outside.
- When `effects` are present, Scar renders the item at its `box` size before applying `move`, so scaling far above 1 softens the image. Enlarge `box` instead. A `key` alone stays sharp. Captions and `html` layers also rasterise at their box size before scaling, while `text` layers render at their displayed size.
- `grade` windows follow their clip or layer's `move` transform.
- On an `adjustment` layer, `move` and `mask` control which region of the frame is affected; the image underneath does not move.
- For a slow zoom across a whole clip, place two keyframes in `zoom` at its first and last second. If the clip is trimmed later in the editor, that zoom still spans the whole clip. All other keyframes stay on the source pictures they were set on.

## Sound

Clips bring their own. `audio` adds music, effects and recorded voice: `src`, `start`, `end`, `in`, `volume`, `fadeIn`, `fadeOut`, `loop`, `clip`. `duck` turns it down while somebody speaks, by 12 dB for `true` or as much as `"-20dB"` says. Speech is what's heard in the clips, and any audio with `"voice": true`. Joins overlap by 12 ms, so they don't click.

`speed` works on audio the same way as on clips.

Clips, video layers, and audio entries also support these fields:

| Setting | Meaning |
|---|---|
| `pan` | -1 is full left, 1 is full right |
| `levels` | Volume keyframes on top of `volume`: `[{"t": 2, "volume": 1}, {"t": 3, "volume": "-14dB"}]`, in seconds from item start, interpolated in dB |
| `fadeInCurve`, `fadeOutCurve` | 0 is linear, 1 rises early, -1 rises late, and 0.5 gives an equal-power crossfade. Video layers also accept `fadeIn` and `fadeOut` for their audio |
| `pitch` | Pitch shift in semitones (-24 to 24) without changing speed |
| `denoise` | 0 to 1 reduction of steady background noise such as fans or hiss; 1 removes up to 30 dB |

### Tracks

Every audio source routes to a track: `clips` for V1 clips, `V2` and up for video layers, `A1` and up for audio entries, and `main` for the master bus. Audio entries pick a track with `track` or take the first free track. `tracks` configures track strips, and `scar set` can address tracks by name even before they exist in the file:

```sh
scar set edit.json tracks[clips].compressor '{"threshold": -20, "ratio": 3}' tracks[A1].volume -6dB tracks[main].limiter '{"ceiling": -1}'
```

| Setting | Meaning |
|---|---|
| `volume`, `pan`, `mute`, `solo` | If any track has `solo`, only soloed tracks play. Muted tracks are skipped during render and do not trigger ducking |
| `eq` | Up to six bands: `{"bands": [{"type": "high-pass", "freq": 80, "slope": 24}, {"type": "bell", "freq": 2500, "gain": 3, "q": 1}]}`, with types `bell`, `low-shelf`, `high-shelf`, `notch`, `high-pass`, `low-pass` |
| `gate` | `threshold`, `range`, `attack`, `hold`, `release` (levels in dB, times in ms) |
| `deesser` | `freq` (Hz), `threshold` (dB), `range` (dB) |
| `compressor` | `threshold`, `ratio`, `knee`, `attack`, `release`, `gain` |
| `limiter` | Only on `main`: `ceiling` in dB true peak, `release` in ms |

Signal order is gate, de-esser, compressor, equaliser, volume, and pan, followed by the `main` limiter. `"on": false` bypasses a processor while keeping its settings. Timelines without track processing render identically to before tracks existed. Partial renders with `--frames` start compressors and gates from a clean state at the first frame.

## Tracks and markers

The browser editor lays out the timeline in tracks. Clips sit on V1, and layers take `"track": "V3"` just as audio takes `A1`. Drawing order still follows the `layers` array order regardless of `track`.

```json
"tracks": [{"id": "V2", "name": "Titles", "hide": true}, {"id": "A1", "name": "Music", "lock": true}],
"markers": [{"t": 12.4, "color": "red", "name": "Breath", "note": "Cut before this", "duration": 1}]
```

- `hide` removes a track's video from output (V1 or any layer track) without muting its audio. Use `mute` for audio.
- `lock` prevents manual edits in the browser editor. CLI commands can still edit locked tracks.
- `off` disables a single clip, layer, or audio item (both video and audio) while keeping its position.
- `link` groups items in the editor, such as linked video on V2 and audio on A1 sharing `"link": "talk"`.
- `markers` store editor notes and do not appear in rendered output.

## Limits

- An SVG shows pictures inside it only in an `html` layer.
- It writes no GIFs, though it can show them, and reads no HEIC photos.
- Sound at another `speed` can be up to about 20 ms off the picture.
- Loops of music are cut to whole frames, so a beat can slip by up to a frame each round.
- A `sheet` shows the last frame before and the first after each cut, the keyframes of `zoom` and `move`, and each layer's first, middle, and last frame. `--at 1,2.5` picks your own, `--only cuts`, `layers` or ids fewer.

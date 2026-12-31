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

`render` and `still` take `--resize 3840x2160` for another size of the same shape, which draws everything at that size, and `render` takes `--rate 25` for another frame rate. With `--frames A-B` the numbers are frames at that rate. `--codec h265`, `av1` or `prores` picks how it's compressed.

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
- `bins` is the editor's media pool: every file of the project, also what the video doesn't show yet. Renders don't read it. `[{"id": "master", "files": {"talk.mp4": {"name": "First take", "in": 1.2, "out": 8.5}}}, {"id": "day-2", "name": "Second day", "in": "master", "files": {"walk.mp4": {}}}]`. `in` of a bin is the bin it lies in. A file's `name` is only what the editor calls it, and its `in` and `out` are the part marked for the next edit. Put footage in here to hand it to a person without placing it.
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
| `grade` | Colour correction in nodes, see below. It comes before `look` |
| `transition` | How it comes in: `"fade"` or `{"type": "slide", "duration": 0.4, "direction": "from-right", "ease": "out"}`. The clips overlap, so the video gets shorter |
| `key`, `effects` | A green screen, and what's done to the picture. See below |
| `fadeIn`, `fadeOut` | From and to the background and silence |
| `freeze` | `true` shows only the picture at `in`, silent, for `duration` seconds |
| `off` | `true` shows the background instead, silent. The clip keeps its place |

A gap is a card with only a `duration`: `{"duration": 1.5}`. It shows the background.

A split screen is a clip with `"box": "right"` and a video layer with `"box": "left"`. A cutaway is a video layer over the whole frame. Layers are silent unless they have a `volume`, so the clip keeps talking.

## Layers

Later ones lie on top. All have `start`, `end`, `enter`, `exit` and `opacity`. With `"clip": "demo"`, `start` and `end` count from where that clip starts, so they move with it. `enter` and `exit` are `fade`, `rise`, `drop`, `left`, `right` or `pop`, or `{"type": "rise", "duration": 0.3}`.

| Type | Its own settings |
|---|---|
| `text` | `text`, `at`, `width`, `size`, `font`, `weight`, `color`, `align`, `background`, `padding`, `radius`, `outline`, `shadow` |
| `image`, `video` | `src`, then `at` and `width`, or `box`. Also `fit`, `focus`, `crop`, `radius`, `zoom`, `grade`, `key`, `effects`. Videos: `in`, `speed`, `volume`, `look` |
| `html` | `html` or `src`, and `box`. CSS animations start with the layer. Files it names count from the timeline's folder. No scripts. `font` is for text that names none. `var(--layer)` in its CSS is how long the layer lasts, and `in` starts its animations that many seconds in |
| `adjustment` | `effects`, `grade` and `look` for everything below it, and `box` and `radius` for only a part. Its `opacity` says how much |
| `captions` | `src`, `of`, `at`, `lines`, `hold`, `active`, `plate`, `pop`, `hide`, and the letters' settings of `text` |

- `at` is `top`, `center`, `off-center`, `bottom`, `left`, `right`, a corner such as `top-right`, or `[x, y]` for the middle.
- Named places keep out of what Instagram covers on tall videos: at 1080 by 1920 that leaves 220 to 1430 down, and 130 to 950 across (870 below 890). Elsewhere they leave 5%. `check` warns about text outside of it.
- Captions read Remotion's JSON, word times from Whisper or ElevenLabs, SRT and VTT. With `of`, their times are those of that recording, and they follow its cuts and speed. Without it, times count from the start of the video.
- Lines follow the recording: they end at sentences and at silences of half a second, cut out or not. So an edit leaves the lines of other clips alone.
- `hide` names layers that say the same words. Captions stay away while one is on.
- `font` is a name from the timeline's `fonts`, a `.ttf` file, or an installed font. `scar font "Inter" 700 inter.ttf` downloads one.

## Grading

`grade` works on clips, on image and video layers, and on adjustment layers, where it changes everything below. It comes after a green screen and before `look` and `effects`. Its `nodes` change the picture one after another:

```json
"grade": {"nodes": [
  {"name": "Balance", "gain": [1.05, 1, 0.95, 1.1], "temperature": -8, "contrast": 1.15, "saturation": 1.1},
  {"name": "Skin", "pick": {"hue": [22, 40, 15], "saturation": [0.1, 0.6, 0.08]}, "exposure": 0.3},
  {"name": "Sky", "window": {"shape": "gradient", "y": 0.4, "soft": 0.3}, "exposure": -0.5, "amount": 0.8}
]}
```

- `lift` (dark parts), `gamma` (middle), `gain` (bright parts) and `offset` (all) are red, green, blue and all three together. They rest at `[0, 0, 0, 0]`, and `gain` at `[1, 1, 1, 1]`. Small numbers go far: 0.03 of lift is easy to see.
- `temperature`, `tint`, `highlights` and `shadows` go from -100 to 100, `exposure` counts stops, `contrast` turns around `pivot`, `hue` is in degrees, and `saturation` 1 leaves colours as they are.
- `curves` has lists of points: `master`, `red`, `green` and `blue` from 0 to 1 both ways, `hueHue`, `hueSaturation` and `hueLuminance` by hue in degrees, and `luminanceSaturation`.
- `lut` is a `.cube` file or the name of a look, and comes last in its node.
- `pick` takes only some colours: `hue` as middle, width and softness in degrees, `saturation` and `luminance` as from, to and softness.
- `window` takes only a part of the picture: `round`, `box`, or `gradient`, which is everything above a line. Its place counts across the clip's own picture, so it stays on a face while the clip zooms. It doesn't follow something that moves inside the picture.
- `amount` counts a node in part, `off` leaves it out, and `outside` turns what it takes around.
- `"join": "parallel"` gives a node the same colours as the one before and adds both changes. `"join": "layer"` lays it over that one.

Look at `scar still` after a change, and compare it with one where the grade is `"off": true`.

## Effects and green screens

```json
{"src": "talk.mp4", "key": {"color": "#25b04e", "shrink": 1}, "effects": [{"type": "glow", "strength": 0.6}, {"type": "grain"}]}
```

`effects` is a list, and they're done in its order: `blur`, `sharpen`, `glow`, `vignette`, `grain`, `chromatic-aberration`, `pixelate`, `mirror`, `posterize`, `edge-glow`, `light-leak`, `lens-distortion`. `scar schema` has the settings of each. All of them are optional, and `"on": false` leaves one out without losing its settings. They work on what the clip or layer shows and stay inside of it. To blur a face or a number plate, put an `adjustment` layer with a `box` over it.

`key` takes a screen out before colours and effects. `color` is the screen as it was filmed: pick it from a frame, because it's hardly ever pure green. More `reach` takes more away, `softness` keeps hair, `shrink` and `feather` clean the edge, and `spill` takes the screen's light off the person. What lies below shows through: for a clip that's its `color`, so put the person into a `video` layer over the new background. `"view": "mask"` shows what stays in white, also in a render, so take it out again.

## Moving, cropping, masks and blending

Clips and layers all take these, on top of `box`, `at`, `zoom`, `enter` and `exit`:

```json
{"id": "face", "type": "video", "src": "talk.mp4", "box": [1200, 200, 480, 270], "blend": "screen", "flip": "across",
 "move": {"x": [{"t": 0, "v": -300}, {"t": 1, "v": 0, "ease": "out"}], "scale": 1.2, "rotation": 8, "blur": 0.5},
 "mask": {"shape": "ellipse", "width": 0.8, "height": 0.9, "soft": 40}}
```

| Setting | Meaning |
|---|---|
| `move` | `x` and `y` in pixels from its place, `scale` with `scaleX` and `scaleY` on top of it, `rotation` in degrees clockwise, `anchorX` and `anchorY` (0 to 1 across its box, the point it turns and grows around), `opacity`, `cropLeft`, `cropRight`, `cropTop`, `cropBottom` and `cropSoft`. Each is a number or a list of keys |
| `move.blur` | Motion blur while its keys move it: 0.5 looks like film. `enter`, `exit` and `zoom` don't blur |
| `flip` | `across`, `down` or `both` |
| `mask` | `rectangle`, `ellipse` or `polygon`. `x`, `y`, `width`, `height` and `points` are parts of the box it belongs to, `soft` and `radius` pixels |
| `blend` | Only for layers: `multiply`, `screen`, `overlay`, `soft-light`, `hard-light`, `add`, `darken`, `lighten`, `difference`, `color-dodge`, `color-burn` |

- A key is `{"t", "v", "ease"}`. `t` is seconds from the start of the clip or layer, as in `zoom`, and `ease` how it gets there from the key before.
- `crop` picks the part of the file that fills the box. The crops in `move` cut the sides off and leave the rest where it is. A `cropSoft` below 0 fades inside of the cut, above 0 outside.
- With `effects`, a picture is made at the size of its box and then moved, so a `scale` far above 1 gets soft. Make the `box` larger instead. A green screen alone stays sharp. Captions and pages are enlarged like pictures too. A `text` layer is drawn at the size it shows, so it stays sharp.
- The windows of a `grade` move, grow and turn with their picture.
- On an adjustment layer, `move` and `mask` say which part of the video it counts for. The picture below stays where it is.
- For a slow zoom over a whole clip, use two keys in `zoom`, on its first and its last second. When the clip is trimmed later, such a zoom still goes over all of it. All other keys stay on the pictures they were set on.

## Sound

Clips bring their own. `audio` adds music, effects and recorded voice: `src`, `start`, `end`, `in`, `volume`, `fadeIn`, `fadeOut`, `loop`, `clip`. `duck` turns it down while somebody speaks, by 12 dB for `true` or as much as `"-20dB"` says. Speech is what's heard in the clips, and any audio with `"voice": true`. Joins overlap by 12 ms, so they don't click.

`speed` works as for clips.

Clips, video layers and audio also take these:

| Setting | Meaning |
|---|---|
| `pan` | -1 is left, 1 is right |
| `levels` | Volume over time, on top of `volume`: `[{"t": 2, "volume": 1}, {"t": 3, "volume": "-14dB"}]`, in seconds from its start. It goes from key to key in dB |
| `fadeInCurve`, `fadeOutCurve` | 0 is a straight fade, 1 is loud early, -1 loud late. 0.5 keeps two sounds that cross equally loud. A video layer has `fadeIn` and `fadeOut` for its sound too |
| `pitch` | Semitones up or down at the same speed |
| `denoise` | 0 to 1: how much of a steady noise goes, such as a fan. 1 takes 30 dB |

### Tracks

Every sound is on a track: `clips` for the clips' own, `V2` and up for video layers, `A1` and up for audio, and `main` is everything together. Audio says with `track` where it is, or gets the first one with room. `tracks` sets each of them, and `scar set` takes them by name, also when they aren't in the file yet.

```sh
scar set edit.json tracks[clips].compressor '{"threshold": -20, "ratio": 3}' tracks[A1].volume -6dB tracks[main].limiter '{"ceiling": -1}'
```

| Setting | Meaning |
|---|---|
| `volume`, `pan`, `mute`, `solo` | With a `solo` somewhere, only those tracks are heard. Muted tracks aren't rendered, and don't duck music |
| `eq` | `{"bands": [{"type": "high-pass", "freq": 80, "slope": 24}, {"type": "bell", "freq": 2500, "gain": 3, "q": 1}]}`, six at most: `bell`, `low-shelf`, `high-shelf`, `notch`, `high-pass`, `low-pass` |
| `gate` | `threshold`, `range`, `attack`, `hold`, `release`. Levels are dB and times milliseconds |
| `deesser` | `freq`, `threshold`, `range` |
| `compressor` | `threshold`, `ratio`, `knee`, `attack`, `release`, `gain` |
| `limiter` | Only on `main`: `ceiling` in dB true peak, `release` |

Sound goes through gate, de-esser, compressor and equaliser, then volume and pan. `"on": false` switches a part off and keeps its settings. A film without any of this sounds exactly as it did before there were tracks. A render of a part with `--frames` starts its compressors and gates fresh at the first frame.

## Tracks and markers

The editor in the browser shows the timeline as tracks. The clips are V1, and `"track": "V3"` on a layer works as it does on audio. Which layer is on top follows the order of the list, whatever `track` says.

```json
"tracks": [{"id": "V2", "name": "Titles", "hide": true}, {"id": "A1", "name": "Music", "lock": true}],
"markers": [{"t": 12.4, "color": "red", "name": "Breath", "note": "Cut before this", "duration": 1}]
```

- `hide` takes a whole track out of the picture: V1, or one of the layers' tracks. Its sound stays, and `mute` is for that.
- `lock` only keeps hands off it in the editor. Commands can still change it.
- `off` on a clip, a layer or a sound takes that one out, picture and sound, and it keeps its place.
- `link` ties things together for the editor, such as a picture on V2 and its sound on A1: `"link": "talk"` on both.
- `markers` are notes for whoever edits. They aren't in the finished video.

## Limits

- An SVG shows pictures inside it only in an `html` layer.
- It writes no GIFs, though it can show them, and reads no HEIC photos.
- Sound at another `speed` can be up to about 20 ms off the picture.
- Loops of music are cut to whole frames, so a beat can slip by up to a frame each round.
- A `sheet` shows the last frame before and the first after each cut, the keys of zooms and moves, and each layer's first, middle and last frame. `--at 1,2.5` picks your own, `--only cuts`, `layers` or ids fewer.

// Scar's timeline in the page: core.wasm with names and types. Nothing here waits for anything. When a timeline names a file that the core doesn't
// have yet, `load` says so in `wants`: hand it over with `file`, `facts` or `levels` and load again.

import type { Known } from "./sum"
export { type Known, sumOf } from "./sum"

interface Exports {
  readonly memory: WebAssembly.Memory
  readonly blood_alloc: (size: number, align: number) => number
  readonly blood_free: (at: number, size: number) => void
  readonly __blood_last_trap_ptr: () => number
  readonly __wasm_call_ctors?: () => void
  readonly shelf_file: (path: number, n: number, data: number, size: number) => void
  readonly shelf_facts: (path: number, n: number, facts: number, names: number, nn: number, bad: number, bn: number) => void
  readonly shelf_wants: (out: number, room: number) => number
  readonly shelf_near: (names: number, n: number) => void
  readonly core_new: (scale: number) => bigint
  readonly core_load: (h: bigint, doc: number, n: number, who: number, wn: number, past: number, pn: number) => number
  readonly core_log: (h: bigint, from: number) => number
  readonly core_change: (h: bigint, steps: number, n: number, by: number, bn: number) => number
  readonly core_boxes: (h: bigint, n: number) => number
  readonly core_pose: (h: bigint, clip: number, item: number, n: number) => number
  readonly core_let_go: (h: bigint, who: number, n: number, together: number, m: number) => number
  readonly core_step: (h: bigint, who: number, n: number, redo: number) => number
  readonly core_past: (h: bigint) => number
  readonly core_words: (h: bigint) => number
  readonly core_texts: (h: bigint, talk: number) => number
  readonly core_finds: (h: bigint, talk: number) => number
  readonly core_text: (h: bigint) => number
  readonly core_reply: (h: bigint, out: number, n: number) => void
  readonly core_said: (h: bigint) => number
  readonly core_places: (h: bigint) => number
  readonly core_frame: (h: bigint, n: number) => number
  readonly core_list: (h: bigint, out: number, n: number) => void
  readonly core_stamp: (h: bigint, hi: number, lo: number, out: number, n: number) => number
  readonly core_drawing: (h: bigint, hi: number, lo: number, out: number, n: number) => number
  readonly core_html: (h: bigint, layer: number, t: number, w: number, hh: number, out: number, n: number) => number
  readonly core_look: (h: bigint, hi: number, lo: number, side: number, out: number, n: number) => number
  readonly core_sounds: (h: bigint, of: number, item: number) => number
  readonly core_desk: (h: bigint) => number
  readonly core_strip: (h: bigint, track: number, n: number) => number
  readonly core_grade: (h: bigint, hi: number, lo: number, out: number, n: number) => number
  readonly core_peek: (h: bigint, who: number, node: number, how: number) => void
  readonly core_lies: (h: bigint, who: number, n: number) => number
  readonly core_bend: (points: number, n: number, around: number, out: number, count: number) => void
}

/** What a file holds, as `scar probe` tells it. Sizes are upright and times are seconds. */
export interface Facts {
  readonly kind: "video" | "picture" | "sound"
  readonly width?: number
  readonly height?: number
  /** Degrees it's turned to stand upright. */
  readonly rotation?: number
  readonly codec?: string
  readonly alpha?: boolean
  readonly hdr?: boolean
  /** Length of its pictures. */
  readonly seconds?: number
  readonly fps?: number
  /** How much later its pictures start than its sound. */
  readonly offset?: number
  readonly sound?: { readonly codec: string; readonly channels: number; readonly rate: number; readonly seconds: number } | null
}

export interface Problem { readonly path: string; readonly message: string }
export interface Answer {
  readonly ok: boolean
  readonly errors: ReadonlyArray<Problem>
  readonly warnings: ReadonlyArray<Problem>
  /** The files it looked for and hasn't been given. Those that aren't there at all can stay away. */
  readonly wants: ReadonlyArray<string>
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly frames: number
  readonly seconds: number
  /** After a change: the ids of what was added, and of the second half of what was split. */
  readonly made: ReadonlyArray<string>
  /** The files of the video. A `source` in a draw list is a number in here. */
  readonly files: ReadonlyArray<string>
}

/** One stretch of sound. `gains` is the loudness at every frame, and one more when it runs on under what follows. */
export interface Play {
  readonly file: number
  readonly first: number
  readonly frames: number
  /** Second of the file it starts at, and how fast it plays. */
  readonly at: number
  readonly rate: number
  /** Whether its first 12 ms come in from silence, and the second after its start from which 12 ms go out. */
  readonly fadesIn: boolean
  readonly fadesOutAt: number
  /** Which strip of the mixing desk it's on, from -1 left to 1 right, how much noise is taken out, and its pitch, 2 being an octave up. */
  readonly track: number
  readonly pan: number
  readonly clean: number
  readonly tone: number
  /** What it is the sound of, and which one of the list. */
  readonly of: "clips" | "layers" | "audio"
  readonly item: number
  readonly gains: Float32Array
}
const OF = ["clips", "layers", "audio"] as const
/** The mixing desk. `numbers` has the 54 of `scar.STRIP` for every strip, `main` being the last. */
export interface MixingDesk {
  readonly strips: ReadonlyArray<string>
  readonly numbers: Float64Array
  /** The track of each layer and of each piece of audio, and when that plays. */
  readonly layers: ReadonlyArray<string>
  readonly audio: ReadonlyArray<{ readonly on: string; readonly start: number; readonly end: number }>
}
/** `item` is which clip or layer of the list. A clip with struck words has a place for each piece that's left. `from` and `to` are seconds of its file. */
export interface Place { readonly start: number; readonly end: number; readonly first: number; readonly last: number; readonly item: number; readonly from: number; readonly to: number }

/** Where a layer lies on a frame, in pixels of the finished video. `layer` is its place in the list. For captions it's the box around the words that are on. */
export interface Box { readonly layer: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly opacity: number }

/** Left, top, width and height. */
export type Rect = readonly [number, number, number, number]
/** The values of `move`, in the order the core gives them. */
export const DIALS = ["x", "y", "scale", "scaleX", "scaleY", "rotation", "anchorX", "anchorY", "opacity", "cropLeft", "cropRight", "cropTop", "cropBottom", "cropSoft"] as const
export type Dial = typeof DIALS[number]
/** Where a clip or a layer is on a frame. `t` is the second on the clock of its keys and `long` how long it lasts there, `box` where it would be without `move`, and `seen` the part of that which shows something. `matrix` goes from there to the
 *  finished video: x = a * x + b * y + c, y = d * x + e * y + f. */
export interface Pose { readonly t: number; readonly long: number; readonly box: Rect; readonly seen: Rect; readonly matrix: readonly [number, number, number, number, number, number]; readonly opacity: number; readonly values: Readonly<Record<Dial, number>>; readonly safe: Rect; /** Of a picture or a video, in pixels of its file: what's used of it, what of that is in the box now, and what is at the first and the last key of `zoom`. */ readonly view?: { readonly all: Rect; readonly now: Rect; readonly first: Rect; readonly last: Rect } }

/** One step of a change, made by `step`. */
export type Step = ReadonlyArray<string>
type Words = ReadonlyArray<readonly [number, number]>
const clipOf = (clip: number | undefined) => clip === undefined ? "" : String(clip)
/**
 * The steps a change is made of. `core.do([step.strike(…), step.set(…)])` makes them one after another as one change: one undo, and when one of them can't be
 * made, none is. Each sees the video as the ones before it left it. Clips are named by their place in the list and pieces by theirs in `places().clips`.
 */
export const step = {
  /** `null` takes the setting out. */
  set: (address: string, value: unknown): Step => ["set", address, JSON.stringify(value)],
  add: (list: "clips" | "layers" | "audio", item: unknown, near: { readonly before?: string | undefined; readonly after?: string | undefined } = {}): Step => ["add", list, JSON.stringify(item), near.before ?? "", near.after ?? ""],
  remove: (...addresses: ReadonlyArray<string>): Step => ["rm", ...addresses],
  /** At a second of the video. */
  split: (seconds: number): Step => ["split", String(seconds)],
  /** Words from the first to the last, by their numbers. `clip` is for a recording that's used twice. */
  strike: (src: string, words: Words, clip?: number): Step => ["strike", src, clipOf(clip), ...words.flat().map(String)],
  restore: (src: string, words: Words, clip?: number): Step => ["restore", src, clipOf(clip), ...words.flat().map(String)],
  /** For `strike` and `restore`: the pause after a word, or before the first one with -1. */
  pauseAfter: (word: number): readonly [number, number] => [word + 1, word],
  move: (src: string, first: number, last: number, to: { readonly before: number } | { readonly after: number }, clip?: number): Step => ["move", src, clipOf(clip), String(first), String(last), String("before" in to ? to.before : to.after), "before" in to ? "before" : "after"],
  /** Moves an edge of a piece to a second of its file, as far as it goes. A card or a picture has only an end, and there it's how long it stays. */
  trim: (piece: number, edge: "start" | "end", second: number): Step => ["trim", String(piece), edge, String(second)],
  drop: (piece: number): Step => ["drop", String(piece)],
  /** Pieces from the first to the last one go before another, or to the end when that's how many there are. */
  carry: (first: number, last: number, before: number): Step => ["carry", String(first), String(last + 1), String(before)],
  /** A stretch of a clip in seconds of its file goes or comes back, for footage without words. */
  leaveOut: (clip: number, from: number, to: number): Step => ["leave", String(clip), String(from), String(to)],
  /** Says what the file behind a name in `src` is, from `sumOf` in sum.ts, or forgets it. */
  footage: (src: string, known: Known | null): Step => ["footage", src, JSON.stringify(known)],
  bringBack: (clip: number, from: number, to: number): Step => ["bring", String(clip), String(from), String(to)],
}

/** Who makes a change. One person's can be undone without another's. Changes in a row with the same `together` count as one, as while dragging. */
export interface By { readonly who?: string | undefined; readonly together?: string | undefined; /** What it's called in `past()`. */ readonly what?: string | undefined }
export interface Done { readonly who: string; readonly what: string; readonly undone: boolean }
/** Something that happened to the timeline. `n` only grows. A change says what it took out of which list and what it put in, and an undo or a redo names a change. */
export type Happened =
  | { readonly n: number; readonly who: string; readonly what: string; readonly hunks: ReadonlyArray<{ readonly key: string; readonly at: number; readonly left: string; readonly old: ReadonlyArray<unknown>; readonly new: ReadonlyArray<unknown> }> }
  | { readonly n: number; readonly who: string; readonly undo: number }
  | { readonly n: number; readonly who: string; readonly redo: number }
  /** A change that was let go before it was finished. It was never made. */
  | { readonly n: number; readonly who: string; readonly gone: number }

/** A word where it stands in the text of the video. */
export interface Word {
  /** Which of `recordings`, and its number there. That number never changes. */
  readonly recording: number
  readonly word: number
  readonly text: string
  /** Its clip in the list. Nothing when no clip reaches as far as this word. */
  readonly clip: number | undefined
  /** Seconds of the video. Nothing when it's cut. */
  readonly at: { readonly start: number; readonly end: number } | undefined
  /** Seconds of the recording, and how long it's quiet there afterwards. */
  readonly from: number
  readonly to: number
  readonly pause: number
  /** How much of that pause is left in the video. */
  readonly left: number
}
export interface Recording { readonly src: string; readonly transcript: string; readonly texts: ReadonlyArray<string> }
export interface Find { readonly recording: number; readonly kind: "filler" | "maybe" | "broken" | "noise" | "doubled" | "take"; readonly first: number; readonly last: number; readonly again?: { readonly first: number; readonly last: number } }
const KINDS = ["filler", "maybe", "broken", "noise", "doubled", "take"] as const

/** The text of the video, struck words and all. `length` words, each made when it's asked for, because a long talk has thousands. */
export class Text {
  constructor(readonly recordings: ReadonlyArray<Recording>, private readonly rows: Float64Array) {}
  get length() { return this.rows.length / 9 }
  word(i: number): Word {
    const r = this.rows, k = i * 9, recording = r[k]!, word = r[k + 1]!
    return { recording, word, text: this.recordings[recording]!.texts[word]!, clip: r[k + 2]! < 0 ? undefined : r[k + 2]!, at: r[k + 3]! < 0 ? undefined : { start: r[k + 3]!, end: r[k + 4]! }, from: r[k + 5]!, to: r[k + 6]!, pause: r[k + 7]!, left: r[k + 8]! }
  }
  /** Whether a word is cut, without making it. */
  isCut(i: number) { return this.rows[i * 9 + 3]! < 0 }
  /** The word that's said at a second of the video, or the last one before it. -1 before the first. */
  at(seconds: number) { let best = -1, from = -1; for (let i = 0; i < this.length; i++) { const s = this.rows[i * 9 + 3]!; if (s >= 0 && s <= seconds + 1e-6 && s >= from) { best = i; from = s } } return best }
}

/** What the entries of a draw list are. `web/core/core.blood` has their numbers. */
export const CLEAR = 1, RECT = 2, STAMP = 3, SOURCE = 4, DRAWING = 5, OPEN = 6, CLOSE = 7, BLUR = 8, TONE = 9, LOOK = 10, JOIN = 11, HTML = 12, GRADE = 20, CUT = 25, SMEAR = 26

/** From here on `peek` counts layers. */
export const LAYERS = 1000000

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class Core {
  private readonly wasm: Exports
  private readonly h: bigint
  private at = 0
  private room = 0
  answer: Answer | undefined

  /** `scale` draws smaller than the timeline asks, with the same line breaks: 0.5 for a small screen. */
  constructor(instance: WebAssembly.Instance, scale = 1) {
    this.wasm = instance.exports as unknown as Exports
    this.wasm.__wasm_call_ctors?.()
    this.h = this.wasm.core_new(scale)
  }

  static async open(wasm: Response | Promise<Response>, scale = 1) {
    return new Core((await WebAssembly.instantiateStreaming(wasm, {})).instance, scale)
  }

  /** Room for `n` bytes that stays valid until the next call of this. */
  private scratch(n: number) {
    if (n > this.room) {
      if (this.at) this.wasm.blood_free(this.at, this.room)
      this.room = Math.max(n, 65536, this.room * 2)
      this.at = this.wasm.blood_alloc(this.room, 16) >>> 0
      if (!this.at) { this.room = 0; throw new Error("out of memory") }
    }
    return this.at
  }
  /** Calls into the core. A trap inside leaves it broken for good, so its reason goes into the error. */
  private run<A>(f: () => A): A {
    try { return f() } catch (e) {
      let why = ""
      try { const b = new Uint8Array(this.wasm.memory.buffer, this.wasm.__blood_last_trap_ptr() >>> 0, 200); why = decoder.decode(b.subarray(0, Math.max(b.indexOf(0), 0))) } catch { /* it has none */ }
      throw new Error(`the core stopped: ${why || String(e)}`)
    }
  }
  private put(...parts: ReadonlyArray<Uint8Array>) {
    const at = this.scratch(parts.reduce((n, p) => n + p.length + 16, 0))
    const all = new Uint8Array(this.wasm.memory.buffer)
    let k = at
    return parts.map((p) => { const here = k; all.set(p, here); k = (k + p.length + 15) & ~15; return here })
  }

  /** Hands over a whole file: captions, fonts, colour tables, SVG drawings, pages. */
  file(path: string, bytes: Uint8Array) {
    const data = this.wasm.blood_alloc(Math.max(bytes.length, 1), 16) >>> 0
    if (!data) throw new Error("out of memory")
    new Uint8Array(this.wasm.memory.buffer).set(bytes, data)
    const name = encoder.encode(path)
    const [p] = this.put(name)
    this.wasm.shelf_file(p!, name.length, data, bytes.length)
  }
  /** Says what's in a video, a sound or a photo. Its contents stay outside. A string says why it can't be used. */
  facts(path: string, f: Facts | string) {
    const n = new BigInt64Array(15)
    const names = encoder.encode(typeof f === "string" ? "\n" : `${f.codec ?? ""}\n${f.sound?.codec ?? ""}`)
    if (typeof f !== "string") {
      const micro = (s = 0) => BigInt(Math.round(s * 1e6))
      const values = [BigInt((f.width ?? 0) & ~1), BigInt((f.height ?? 0) & ~1), BigInt((f.rotation ?? 0) / 90), BigInt(f.kind !== "sound"), BigInt(!!f.sound), BigInt(!!f.alpha), BigInt(f.kind === "picture"), BigInt(!!f.hdr),
        micro(f.seconds), micro(f.sound?.seconds), BigInt(Math.round((f.fps ?? 0) * 1000)), BigInt(Math.round((f.fps ?? 0) * 1000)), micro(f.offset), BigInt(f.sound?.channels ?? 0), BigInt(f.sound?.rate ?? 0)]
      n.set(values)
    }
    const name = encoder.encode(path), bad = encoder.encode(typeof f === "string" ? f : "")
    const [p, q, r, s] = this.put(name, new Uint8Array(n.buffer), names, bad)
    this.wasm.shelf_facts(p!, name.length, q!, r!, names.length, s!, bad.length)
  }
  /** The names of files that are there too, so that a slip in the timeline gets "Did you mean a.mp4?". */
  nearby(names: ReadonlyArray<string>) { const b = encoder.encode(names.join("\n")); const [at] = this.put(b); this.wasm.shelf_near(at!, b.length) }
  /** How loud a file is: the mean square of both sides for every 10 ms. Only needed when music makes room for speech. */
  levels(path: string, power: Float32Array) { this.file(`${path} levels`, new Uint8Array(power.buffer, power.byteOffset, power.byteLength)) }
  /** Answers for a font asked for by name: `wants` has it as `fc-match …`. `family` is the name it was found under. */
  font(want: string, family: string, path: string) { this.file(want, encoder.encode(`${family}\n${path}`)) }

  private reply(n: number) {
    const at = this.scratch(n)
    this.wasm.core_reply(this.h, at, n)
    return decoder.decode(new Uint8Array(this.wasm.memory.buffer, at, n))
  }
  private answered(n: number): Answer {
    const said = JSON.parse(this.reply(n)) as Answer
    const at = this.scratch(65536)
    const wants = decoder.decode(new Uint8Array(this.wasm.memory.buffer, at, this.wasm.shelf_wants(at, 65536))).split("\n").filter(Boolean)
    const answer = { ...said, wants }
    if (answer.ok) this.answer = answer
    return answer
  }
  /**
   * Takes in a timeline, with the checks and the words of `scar check`. With a mistake in it, the one before stays. With `who`, it's the open timeline as
   * somebody else changed it, such as an agent that wrote the file, and their change can be undone by itself. Without it, it's a timeline that's opened, and
   * `past` can be what `log` gave for it earlier, so undo goes on where it was.
   */
  load(doc: string, by: { readonly who?: string | undefined; readonly past?: ReadonlyArray<Happened> | undefined } = {}): Answer {
    const b = encoder.encode(doc), who = encoder.encode(by.who ?? ""), past = encoder.encode(JSON.stringify(by.past ?? []))
    const [at, w, p] = this.put(b, who, past)
    return this.answered(this.run(() => this.wasm.core_load(this.h, at!, b.length, w!, who.length, p!, past.length)))
  }
  /** Makes a change of one or more steps. With a mistake in it, everything stays as it was and the answer says why. */
  do(steps: ReadonlyArray<Step>, by: By = {}): Answer {
    const b = encoder.encode(JSON.stringify(steps)), who = encoder.encode(JSON.stringify([by.who ?? "me", by.together ?? "", by.what ?? ""]))
    const [at, w] = this.put(b, who)
    return this.answered(this.run(() => this.wasm.core_change(this.h, at!, b.length, w!, who.length)))
  }
  // Changes of one step, for short.
  set(address: string, value: unknown, by?: By) { return this.do([step.set(address, value)], by) }
  add(list: "clips" | "layers" | "audio", item: unknown, near: { readonly before?: string; readonly after?: string } = {}, by?: By) { return this.do([step.add(list, item, near)], by) }
  remove(addresses: ReadonlyArray<string>, by?: By) { return this.do([step.remove(...addresses)], by) }
  split(seconds: number, by?: By) { return this.do([step.split(seconds)], by) }
  strike(src: string, words: Words, by: By & { readonly clip?: number | undefined } = {}) { return this.do([step.strike(src, words, by.clip)], by) }
  restore(src: string, words: Words, by: By & { readonly clip?: number | undefined } = {}) { return this.do([step.restore(src, words, by.clip)], by) }
  move(src: string, first: number, last: number, to: { readonly before: number } | { readonly after: number }, by: By & { readonly clip?: number | undefined } = {}) { return this.do([step.move(src, first, last, to, by.clip)], by) }
  private back(who: string, redo: boolean): Answer {
    const b = encoder.encode(who), [at] = this.put(b)
    return this.answered(this.run(() => this.wasm.core_step(this.h, at!, b.length, redo ? 1 : 0)))
  }
  /** Takes back the last change of one person. When somebody else has changed the same setting since, the answer says so and nothing changes. */
  undo(who = "me") { return this.back(who, false) }
  redo(who = "me") { return this.back(who, true) }
  /** Lets go of the change that's still being made under the name `together`. It was never made then: it can't be made again, and what was undone before it still can. */
  letGo(together: string, who = "me"): Answer { const a = encoder.encode(who), b = encoder.encode(together), [p, q] = this.put(a, b); return this.answered(this.run(() => this.wasm.core_let_go(this.h, p!, a.length, q!, b.length))) }
  /** What happened since number `from`, that one included. Keep it next to the timeline, and give it to `load`. An `n` that came before replaces that one, as
   * while something is dragged. */
  log(from = 0) { return JSON.parse(this.reply(this.wasm.core_log(this.h, from))) as ReadonlyArray<Happened> }
  /** Everybody's changes, the oldest first. */
  past() { return JSON.parse(this.reply(this.wasm.core_past(this.h))) as ReadonlyArray<Done> }
  /** The timeline as the command would write it. */
  text() { return this.reply(this.wasm.core_text(this.h)) }

  /** The list the core just made. An empty one can have a reason. */
  private list(n: number) {
    if (n === 0) { const why = this.wasm.core_said(this.h); if (why) throw new Error(this.reply(why)) }
    const at = this.scratch(n * 8)
    this.wasm.core_list(this.h, at, n)
    return new Float64Array(this.wasm.memory.buffer, at, n)
  }
  private texts = new Map<string, ReadonlyArray<string>>()
  /** What's said, in the order of the video. */
  words(): Text {
    const n = this.run(() => this.wasm.core_words(this.h)), rows = n ? Float64Array.from(this.list(n)) : new Float64Array()
    const said = this.wasm.core_said(this.h), all = (said ? JSON.parse(this.reply(said)) : []) as ReadonlyArray<{ src: string; transcript: string; mark: string }>
    const texts = new Map<string, ReadonlyArray<string>>()
    const recordings = all.map((r, i) => {
      const key = `${r.transcript} ${r.mark}`, t = this.texts.get(key) ?? JSON.parse(this.reply(this.wasm.core_texts(this.h, i))) as ReadonlyArray<string>
      texts.set(key, t)
      return { src: r.src, transcript: r.transcript, texts: t }
    })
    this.texts = texts
    return new Text(recordings, rows)
  }
  /** Fillers, words said twice and lines said again in a recording. Nothing is changed. */
  finds(recording: number): ReadonlyArray<Find> {
    const n = this.run(() => this.wasm.core_finds(this.h, recording)), b = n ? this.list(n) : new Float64Array()
    return Array.from({ length: n / 5 }, (_, i) => { const [k, a, z, x, y] = b.subarray(i * 5, i * 5 + 5) as unknown as [number, number, number, number, number]; return { recording, kind: KINDS[k]!, first: a, last: z - 1, ...(x >= 0 ? { again: { first: x, last: y - 1 } } : {}) } })
  }
  /** Where every piece of a clip, every layer and every sound is, in the order of the timeline. */
  places(): { clips: ReadonlyArray<Place>; layers: ReadonlyArray<Place>; audio: ReadonlyArray<Place> } {
    const n = this.wasm.core_places(this.h), [clips = 0, layers = 0, ...b] = n ? this.list(n) : []
    const all = Array.from({ length: b.length / 7 }, (_, i) => ({ start: b[i * 7]!, end: b[i * 7 + 1]!, first: b[i * 7 + 2]!, last: b[i * 7 + 3]!, item: b[i * 7 + 4]!, from: b[i * 7 + 5]!, to: b[i * 7 + 6]! }))
    return { clips: all.slice(0, clips), layers: all.slice(clips, clips + layers), audio: all.slice(clips + layers) }
  }
  /** Where the layers lie on frame `n`, to tap them. The last one in the list is on top. */
  boxes(n: number): ReadonlyArray<Box> {
    const k = this.run(() => this.wasm.core_boxes(this.h, n)), b = this.list(k)
    return Array.from({ length: k / 6 }, (_, i) => ({ layer: b[i * 6]!, x: b[i * 6 + 1]!, y: b[i * 6 + 2]!, w: b[i * 6 + 3]!, h: b[i * 6 + 4]!, opacity: b[i * 6 + 5]! }))
  }
  /** Where a clip or a layer is on frame `n`, by its place in its list. Nothing when it isn't on. */
  pose(list: "clips" | "layers", item: number, n: number): Pose | undefined {
    const k = this.run(() => this.wasm.core_pose(this.h, list === "clips" ? 1 : 0, item, n)); if (!k) return undefined
    const b = [...this.list(k)], rect = (i: number) => b.slice(i, i + 4) as unknown as Rect
    return { t: b[0]!, long: b[1]!, box: rect(2), seen: rect(6), matrix: b.slice(10, 16) as unknown as Pose["matrix"], opacity: b[16]!, values: Object.fromEntries(DIALS.map((d, i) => [d, b[17 + i]!])) as Record<Dial, number>, safe: rect(31), ...(b.length > 35 ? { view: { all: rect(35), now: rect(39), first: rect(43), last: rect(47) } } : {}) }
  }
  /** What to draw on frame `n`: entries of a kind, a count and that many numbers. A view into the core, so copy what has to outlive the next call. */
  frame(n: number): Float64Array {
    const k = this.run(() => this.wasm.core_frame(this.h, n))
    return this.list(k)
  }
  /** A mask for a `STAMP`, one byte a pixel. */
  stamp(hi: number, lo: number, w: number, h: number) { return this.bytes(w * h, (at, n) => this.wasm.core_stamp(this.h, hi, lo, at, n)) }
  /** A `DRAWING`: light, both colours at half size, then how solid it is, all multiplied by that already. */
  drawing(hi: number, lo: number, w: number, h: number) { return this.bytes(w * h * 2.5, (at, n) => this.wasm.core_drawing(this.h, hi, lo, at, n)) }
  /** The page of an `HTML` entry, in the same form. */
  html(layer: number, t: number, w: number, h: number) { return this.bytes(w * h * 2.5, (at, n) => this.wasm.core_html(this.h, layer, t, w, h, at, n)) }
  private bytes(n: number, f: (at: number, n: number) => number) {
    const at = this.scratch(n)
    return this.run(() => f(at, n)) ? new Uint8Array(this.wasm.memory.buffer, at, n) : undefined
  }
  /** A colour table, `side` colours along each edge, red first. */
  look(hi: number, lo: number, side: number) {
    const n = side ** 3 * 3, at = this.scratch(n * 4)
    return this.run(() => this.wasm.core_look(this.h, hi, lo, side, at, n)) ? new Float32Array(this.wasm.memory.buffer, at, n) : undefined
  }
  /** The tables of a grade, `n` numbers in all: for each pass its lines, then the cubes. web/draw/grade.ts reads them. */
  grade(hi: number, lo: number, n: number) {
    const at = this.scratch(n * 4)
    return this.run(() => this.wasm.core_grade(this.h, hi, lo, at, n)) ? new Float32Array(this.wasm.memory.buffer, at, n) : undefined
  }
  /** Draws from now on what one node of a grade picks, or the picture it gets, and without `how` the finished one again. `who` is a clip's place in the
   *  list, or a layer's after `LAYERS`. */
  peek(who: number, node: number, how?: "node" | "before") { this.wasm.core_peek(this.h, who, node, how === "node" ? 1 : how === "before" ? 2 : 0) }
  /** Where the whole picture of a clip or a layer lies on frame `n`, in pixels of the finished video, also what's cut off, and as if it weren't turned.
   *  `matrix` goes there from a place on the picture in parts of it, as in `Pose`, and an angle on it becomes `turn[0] + turn[1] * angle`. */
  lies(who: number, n: number) { const k = this.wasm.core_lies(this.h, who, n); if (!k) return undefined; const b = [...this.list(k)]; return { x: b[0]!, y: b[1]!, w: b[2]!, h: b[3]!, matrix: b.slice(4, 10) as unknown as Pose["matrix"], turn: [b[10]!, b[11]!] as const } }
  /** The line a curve draws through points, as `count` heights. `around` is 360 for one that goes around the hues, and otherwise 0. */
  bend(points: ReadonlyArray<readonly [number, number]>, around: number, count: number) {
    const at = this.scratch((points.length * 2 + count) * 8), out = at + points.length * 16
    new Float64Array(this.wasm.memory.buffer, at, points.length * 2).set(points.flat())
    this.run(() => this.wasm.core_bend(at, points.length * 2, around, out, count))
    return Float64Array.from(new Float64Array(this.wasm.memory.buffer, out, count))
  }
  /** Every sound, already mixed down to loudness for each frame. With `only`, those of the clips, or of one layer or piece of audio. */
  sounds(only?: { readonly of: Play["of"]; readonly item: number }): ReadonlyArray<Play> {
    const n = this.run(() => this.wasm.core_sounds(this.h, only ? OF.indexOf(only.of) : -1, only?.item ?? 0))
    const b = this.list(n), all: Array<Play> = []
    for (let i = 0; i < n;) {
      const k = b[i + 13]!
      all.push({ file: b[i]!, first: b[i + 1]!, frames: b[i + 2]!, at: b[i + 3]!, rate: b[i + 4]!, fadesIn: b[i + 5] === 1, fadesOutAt: b[i + 6]!, track: b[i + 7]!, pan: b[i + 8]!, clean: b[i + 9]!, tone: b[i + 10]!, of: OF[b[i + 11]!]!, item: b[i + 12]!, gains: Float32Array.from(b.subarray(i + 14, i + 14 + k)) })
      i += 14 + k
    }
    return all
  }
  /** How the tracks are mixed. */
  desk(): MixingDesk {
    const n = this.wasm.core_desk(this.h), numbers = n ? Float64Array.from(this.list(n)) : new Float64Array()
    return { ...JSON.parse(this.reply(this.wasm.core_said(this.h))) as Omit<MixingDesk, "numbers">, numbers }
  }
  /** The numbers of one strip from its entry in `tracks`, without changing anything: for a hand that's turning it. */
  strip(track: unknown): Float64Array | undefined { const b = encoder.encode(JSON.stringify(track)), [at] = this.put(b), n = this.run(() => this.wasm.core_strip(this.h, at!, b.length)); return n ? Float64Array.from(this.list(n)) : undefined }
  /** Bytes the core holds. */
  get memory() { return this.wasm.memory.buffer.byteLength }
}

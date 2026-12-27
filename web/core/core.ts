// Blotion's timeline in the page: core.wasm with names and types. Nothing here waits for anything. When a timeline names a file that the core doesn't
// have yet, `load` says so in `wants`: hand it over with `file`, `facts` or `levels` and load again.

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
  readonly core_load: (h: bigint, doc: number, n: number) => number
  readonly core_change: (h: bigint, words: number, n: number) => number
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
  readonly core_sounds: (h: bigint) => number
}

/** What a file holds, as `blotion probe` tells it. Sizes are upright and times are seconds. */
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
  readonly gains: Float32Array
}
export interface Place { readonly start: number; readonly end: number; readonly first: number; readonly last: number }

/** What the entries of a draw list are. `web/core/core.blood` has their numbers. */
export const CLEAR = 1, RECT = 2, STAMP = 3, SOURCE = 4, DRAWING = 5, OPEN = 6, CLOSE = 7, BLUR = 8, TONE = 9, LOOK = 10, JOIN = 11, HTML = 12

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
  /** Takes in a timeline, with the checks and the words of `blotion check`. With a mistake in it, the one before stays. */
  load(doc: string): Answer {
    const b = encoder.encode(doc)
    const [at] = this.put(b)
    return this.answered(this.run(() => this.wasm.core_load(this.h, at!, b.length)))
  }
  private change(...words: ReadonlyArray<string>): Answer {
    const b = encoder.encode(JSON.stringify(words))
    const [at] = this.put(b)
    return this.answered(this.run(() => this.wasm.core_change(this.h, at!, b.length)))
  }
  /** `set("hook.out", 4.2)` as the command does it. `null` takes the setting out. */
  set(address: string, value: unknown) { return this.change("set", address, JSON.stringify(value)) }
  add(list: "clips" | "layers" | "audio", item: unknown, near: { before?: string; after?: string } = {}) { return this.change("add", list, JSON.stringify(item), near.before ?? "", near.after ?? "") }
  remove(...addresses: ReadonlyArray<string>) { return this.change("rm", ...addresses) }
  split(seconds: number) { return this.change("split", String(seconds)) }
  /** The timeline as the command would write it. */
  text() { return this.reply(this.wasm.core_text(this.h)) }

  /** The list the core just made. An empty one can have a reason. */
  private list(n: number) {
    if (n === 0) { const why = this.wasm.core_said(this.h); if (why) throw new Error(this.reply(why)) }
    const at = this.scratch(n * 8)
    this.wasm.core_list(this.h, at, n)
    return new Float64Array(this.wasm.memory.buffer, at, n)
  }
  /** Where every clip and every layer is, in the order of the timeline. */
  places(clips: number): { clips: ReadonlyArray<Place>; layers: ReadonlyArray<Place> } {
    const n = this.wasm.core_places(this.h), b = n ? this.list(n) : new Float64Array()
    const all = Array.from({ length: b.length / 4 }, (_, i) => ({ start: b[i * 4]!, end: b[i * 4 + 1]!, first: b[i * 4 + 2]!, last: b[i * 4 + 3]! }))
    return { clips: all.slice(0, clips), layers: all.slice(clips) }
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
  /** Every sound, already mixed down to loudness for each frame. */
  sounds(): ReadonlyArray<Play> {
    const n = this.run(() => this.wasm.core_sounds(this.h))
    const b = this.list(n), all: Array<Play> = []
    for (let i = 0; i < n;) {
      const k = b[i + 7]!
      all.push({ file: b[i]!, first: b[i + 1]!, frames: b[i + 2]!, at: b[i + 3]!, rate: b[i + 4]!, fadesIn: b[i + 5] === 1, fadesOutAt: b[i + 6]!, gains: Float32Array.from(b.subarray(i + 8, i + 8 + k)) })
      i += 8 + k
    }
    return all
  }
  /** Bytes the core holds. */
  get memory() { return this.wasm.memory.buffer.byteLength }
}

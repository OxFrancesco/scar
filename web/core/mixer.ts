// The mixing desk in the page: mixer.wasm with names and types. It's the code that `scar render` mixes with (scar/mixer.blood), so both sound the same.
// It runs in the thread that plays sound too, which has no TextDecoder and no fetch: hand over a compiled module.

interface Exports {
  readonly memory: WebAssembly.Memory
  readonly blood_alloc: (size: number, align: number) => number
  readonly blood_free: (at: number, size: number) => void
  readonly __wasm_call_ctors?: () => void
  readonly mixer_new: (desk: number, n: number, rate: number, listens: number) => bigint
  readonly mixer_end: (h: bigint) => void
  readonly mixer_set: (h: bigint, desk: number, n: number, atOnce: number) => void
  readonly mixer_run: (h: bigint, x: number, n: number, out: number, m: number) => void
  readonly mixer_tap: (h: bigint, strip: number) => void
  readonly mixer_heard: (h: bigint, out: number, n: number) => number
  readonly mixer_looks: (h: bigint, out: number, n: number) => void
  readonly mixer_fresh: (h: bigint) => void
  readonly mixer_run_in: (desk: number, n: number, rate: number) => number
  readonly mixer_flat: (desk: number, n: number) => number
  readonly mixer_curve: (eq: number, n: number, at: number, m: number, rate: number, out: number, k: number) => void
  readonly loud_new: (rate: number) => bigint
  readonly loud_add: (h: bigint, x: number, n: number) => void
  readonly loud_end: (h: bigint, out: number, n: number) => void
  readonly voice_clean: (x: number, n: number, from: number, to: number, amount: number, out: number, m: number) => void
  readonly voice_clean_size: () => number
  readonly voice_clean_room: () => number
  readonly pitch_new: (tone: number, at: number) => bigint
  readonly pitch_next: (h: bigint) => number
  readonly pitch_wants: (h: bigint, count: number) => number
  readonly pitch_give: (h: bigint, x: number, n: number) => void
  readonly pitch_take: (h: bigint, out: number, n: number) => void
  readonly pitch_end: (h: bigint) => void
}

/** How many numbers a strip has, as `scar.STRIP`. The equaliser's 31 begin at `EQ`. */
export const STRIP = 54, EQ = 3, EQ_SIZE = 31
/** How many samples late the desk's main output comes. */
export const LATE = 240
/** How many numbers `looks` has for each strip, and how many for the loudness after them. */
export const LOOKS = 6, LOUD = 6
export interface Loudness { /** Over 400 ms, over 3 s, and of everything, in LUFS. */ readonly now: number; readonly short: number; readonly whole: number; /** In LU. */ readonly range: number; /** The true peak, in dB. */ readonly peak: number; readonly most: number }
export const loudnessIn = (x: ArrayLike<number>, at = 0): Loudness => ({ now: x[at]!, short: x[at + 1]!, whole: x[at + 2]!, range: x[at + 3]!, peak: x[at + 4]!, most: x[at + 5]! })

export class Mixer {
  private readonly wasm: Exports
  private readonly rooms: Array<{ at: number; size: number }> = []
  constructor(module: WebAssembly.Module) { this.wasm = new WebAssembly.Instance(module, {}).exports as unknown as Exports; this.wasm.__wasm_call_ctors?.() }
  /** Room number `i` for `n` bytes, which stays valid until that number is asked for again. */
  private room(i: number, n: number) {
    let r = this.rooms[i]
    if (!r || r.size < n) { if (r) this.wasm.blood_free(r.at, r.size); const size = Math.max(n, 4096); r = this.rooms[i] = { at: this.wasm.blood_alloc(size, 16) >>> 0, size }; if (!r.at) throw new Error("out of memory") }
    return r.at
  }
  private put(i: number, x: Float32Array | Float64Array) { const at = this.room(i, x.byteLength), all = this.wasm.memory.buffer; if (x instanceof Float32Array) new Float32Array(all, at, x.length).set(x); else new Float64Array(all, at, x.length).set(x); return at }
  private f32(at: number, n: number) { return new Float32Array(this.wasm.memory.buffer, at, n) }
  private f64(at: number, n: number) { return new Float64Array(this.wasm.memory.buffer, at, n) }

  /** Whether a desk leaves every sound as it is. */
  flat(desk: Float64Array) { return this.wasm.mixer_flat(this.put(0, desk), desk.length) === 1 }
  /** How many samples earlier the desk has to start for a moment to sound as if it had run from the beginning. */
  runIn(desk: Float64Array, rate: number) { return this.wasm.mixer_run_in(this.put(0, desk), desk.length, rate) }
  /** The curve of an equaliser in dB at each of `at` Hz, from its numbers in a strip. */
  curve(eq: Float64Array, at: Float64Array, rate = 48000) { const e = this.put(0, eq), a = this.put(1, at), o = this.room(2, at.length * 8); this.wasm.mixer_curve(e, eq.length, a, at.length, rate, o, at.length); return Float64Array.from(this.f64(o, at.length)) }

  board(desk: Float64Array, rate: number, listens = false) {
    const w = this.wasm, h = w.mixer_new(this.put(0, desk), desk.length, rate, listens ? 1 : 0), looks = desk.length / STRIP * LOOKS + LOUD
    return {
      /** Other settings for the same tracks, within 21 ms or at once. */
      set: (d: Float64Array, atOnce = false) => w.mixer_set(h, this.put(0, d), d.length, atOnce ? 1 : 0),
      /** `x` has every track for `count` samples, both sides in turn and one track after another. Gives their sum, valid until the next call. */
      run: (x: Float32Array, count: number) => { const a = this.put(1, x), o = this.room(2, count * 8); w.mixer_run(h, a, x.length, o, count * 2); return this.f32(o, count * 2) },
      tap: (strip: number) => w.mixer_tap(h, strip),
      heard: (count: number) => { const o = this.room(3, count * 8); return this.f32(o, w.mixer_heard(h, o, count * 2)) },
      looks: () => { const o = this.room(3, looks * 8); w.mixer_looks(h, o, looks); return this.f64(o, looks).slice() },
      fresh: () => w.mixer_fresh(h),
      end: () => w.mixer_end(h),
    }
  }
  loudness(rate: number) {
    const w = this.wasm, h = w.loud_new(rate)
    return { add: (x: Float32Array) => w.loud_add(h, this.put(1, x), x.length), end: () => { const o = this.room(3, LOUD * 8); w.loud_end(h, o, LOUD); return loudnessIn(this.f64(o, LOUD)) } }
  }
  /** Noise goes stretch by stretch: each has `size` samples and needs `room` more on both sides. */
  get cleaning() { return { size: this.wasm.voice_clean_size(), room: this.wasm.voice_clean_room() } }
  clean(x: Float32Array, from: number, to: number, amount: number) { const n = this.wasm.voice_clean_size() * 2, a = this.put(1, x), o = this.room(2, n * 4); this.wasm.voice_clean(a, x.length, from, to, amount, o, n); return this.f32(o, n).slice() }
  pitch(tone: number, at: number) {
    const w = this.wasm, h = w.pitch_new(tone, at)
    return { next: () => w.pitch_next(h), wants: (count: number) => w.pitch_wants(h, count), give: (x: Float32Array) => w.pitch_give(h, this.put(1, x), x.length), take: (count: number) => { const o = this.room(2, count * 8); w.pitch_take(h, o, count * 2); return this.f32(o, count * 2).slice() }, end: () => w.pitch_end(h) }
  }
}
export type Board = ReturnType<Mixer["board"]>

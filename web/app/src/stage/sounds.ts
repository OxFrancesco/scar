// The finished mix of a timeline. web/media reads the sound of each file, and the mixing desk (web/core/mixer.ts) does the rest, as in `scar render`.
import { Effect, Exit, Scope } from "effect"
import type { Facts, Play } from "../../../core/core.ts"
import { LATE, type Board, type Loudness, Mixer, STRIP } from "../../../core/mixer.ts"
import type { Footage } from "../../../media/src/bytes.ts"
import { type Heard, listen } from "../../../media/src/heard.ts"

export interface Sound extends Pick<Heard, "sound" | "levels"> { readonly facts: Facts; readonly playable: boolean; readonly codec: string; readonly close: () => void }

export const openSound = async (file: Footage): Promise<Sound> => {
  const scope = Effect.runSync(Scope.make()), close = () => void Effect.runPromise(Scope.close(scope, Exit.void))
  const h = await Effect.runPromise(Effect.provideService(listen(file), Scope.Scope, scope)).catch((e: unknown) => { close(); throw e })
  const { codec, channels, rate, length, playable } = h.info
  return { sound: h.sound, levels: h.levels, playable, codec, close, facts: { kind: "sound", seconds: length, codec, sound: { codec, channels, rate, seconds: length } } }
}

let desk: Promise<WebAssembly.Module> | undefined
/** The mixing desk's program, fetched once for each worker. */
export const mixerModule = () => desk ??= WebAssembly.compileStreaming(fetch("mixer.wasm")).catch((e: unknown) => { desk = undefined; throw e })

const SEAM = 0.012
/** Both sides of a balance, as `scar.sides_of`. */
const sidesOf = (pan: number): readonly [number, number] => [pan > 0 ? Math.cos(pan * Math.PI / 2) : 1, pan < 0 ? Math.cos(-pan * Math.PI / 2) : 1]

/** A sound with noise taken out of it or another pitch. Samples count from where it starts to play, so it comes out the same wherever playing begins. */
class Worked {
  private raw = { from: 0, x: new Float32Array(0) }; private readonly clean = new Map<number, Float32Array>(); private tone: ReturnType<Mixer["pitch"]> | undefined; private at = -1
  constructor(private readonly mixer: Mixer, private readonly p: Play, private readonly rate: number, private readonly length: number, private readonly read: (at: number, count: number) => Promise<readonly [Float32Array, Float32Array]>) {}
  /** As it is in the file, silent before its start and after its end. At another speed it has to go on from what came before. */
  private async plain(from: number, count: number): Promise<Float32Array> {
    const a = Math.max(0, from), b = Math.min(this.length, from + count), out = new Float32Array(count * 2); if (b <= a) return out
    let r = this.raw; if (a < r.from || a > r.from + r.x.length / 2) r = { from: a, x: new Float32Array(0) }
    const have = r.from + r.x.length / 2
    if (b > have) { const [left, right] = await this.read(have, b - have), keep = Math.max(0, a - r.from), x = new Float32Array((b - r.from - keep) * 2); x.set(r.x.subarray(keep * 2)); const o = (have - r.from - keep) * 2; for (let i = 0; i < b - have; i++) { x[o + i * 2] = left[i]!; x[o + i * 2 + 1] = right[i]! } r = { from: r.from + keep, x } }
    this.raw = r; out.set(r.x.subarray((a - r.from) * 2, (b - r.from) * 2), (a - from) * 2); return out
  }
  private async cleaned(from: number, count: number): Promise<Float32Array> {
    if (!this.p.clean) return this.plain(from, count)
    const { size, room } = this.mixer.cleaning, out = new Float32Array(count * 2)
    for (let k = Math.floor(from / size); k * size < from + count; k++) {
      let c = this.clean.get(k)
      if (!c) { const at = k * size - room; c = this.mixer.clean(await this.plain(at, size + 2 * room), Math.max(0, -at), Math.min(size + 2 * room, Math.max(0, this.length - at)), this.p.clean); this.clean.set(k, c); if (this.clean.size > 3) this.clean.delete(this.clean.keys().next().value!) }
      const a = Math.max(from, k * size), b = Math.min(from + count, (k + 1) * size); out.set(c.subarray((a - k * size) * 2, (b - k * size) * 2), (a - from) * 2)
    }
    return out
  }
  async take(from: number, count: number): Promise<Float32Array> {
    if (this.p.tone === 1) return this.cleaned(from, count)
    if (!this.tone || this.at !== from) { this.tone?.end(); this.tone = this.mixer.pitch(this.p.tone, from); this.at = from }
    const t = this.tone, n = t.wants(count); if (n) t.give(await this.cleaned(t.next(), n)); this.at += count; return t.take(count)
  }
  close() { this.tone?.end(); this.tone = undefined }
}
/** A name for every file that was opened. Its number in the timeline changes when clips do. */
const marks = new WeakMap<Sound, number>(); let marked = 0
const markOf = (s: Sound | undefined) => { if (!s) return 0; let n = marks.get(s); if (n === undefined) marks.set(s, n = ++marked); return n }
/** What of a sound makes it another one to work on. The same sound that's there twice at once is worked on twice, because each goes on from its own. */
const keyOf = (p: Play, sound: Sound | undefined, twin: number, rate: number) => `${markOf(sound)} ${twin} ${p.first} ${p.at} ${p.rate} ${p.clean} ${p.tone} ${p.gains.length} ${rate}`

/** The mix of one timeline. Ask for one block after the other: at another speed they go on from each other. */
export class Mixdown {
  private readonly worked = new Map<string, Worked>(); private board: Board | undefined; private at = -1; private readonly plain: boolean; private readonly twins = new Map<Play, number>()
  readonly strips: number
  constructor(private readonly mixer: Mixer, private readonly plays: ReadonlyArray<Play>, private readonly numbers: Float64Array, private readonly fps: number, private readonly sound: (file: number) => Sound | undefined, before?: Mixdown) {
    this.strips = Math.max(1, numbers.length / STRIP - 1)
    // As in `Timeline.desk_needed`: what isn't heard changes nothing, and without anything else the sounds are only added up.
    const d = numbers.slice(); for (let s = 0; s < d.length / STRIP; s++) if (d[s * STRIP + 2] === 0 && s < this.strips) { d.fill(0, s * STRIP, (s + 1) * STRIP); d[s * STRIP] = d[s * STRIP + 2] = 1 }
    this.plain = !d.length || mixer.flat(d)
    const met = new Map<string, number>(); for (const p of plays) { const k = keyOf(p, sound(p.file), 0, 0), n = met.get(k) ?? 0; met.set(k, n + 1); this.twins.set(p, n) }
    if (before) { const keys = new Set(plays.flatMap((p) => [44100, 48000].map((r) => this.key(p, r)))); for (const [k, w] of before.worked) if (keys.has(k)) { this.worked.set(k, w); before.worked.delete(k) } before.close() }
  }
  close() { for (const w of this.worked.values()) w.close(); this.worked.clear(); this.board?.end(); this.board = undefined }
  private key(p: Play, rate: number) { return keyOf(p, this.sound(p.file), this.twins.get(p) ?? 0, rate) }
  private heard(p: Play) { return !this.numbers.length || this.numbers[p.track * STRIP + 2] !== 0 }

  /** Adds one sound to `out`, both sides in turn. */
  private async lay(p: Play, out: Float32Array, offset: number, first: number, count: number, rate: number) {
    const start = p.first / this.fps, a = Math.max(first, Math.ceil(start * rate)), b = Math.min(first + count, Math.ceil((start + p.fadesOutAt + SEAM) * rate)), s = b > a ? this.sound(p.file) : undefined
    if (!s) return
    let l: Float32Array, r: Float32Array, step = 1
    if (p.clean || p.tone !== 1) {
      const k = this.key(p, rate), begin = Math.round(start * rate), long = Math.min(Math.round(p.gains.length / this.fps * rate), Math.max(0, Math.round(((s.facts.seconds ?? Infinity) - p.at) / p.rate * rate)))
      let w = this.worked.get(k); if (!w) this.worked.set(k, w = new Worked(this.mixer, p, rate, long, (at, n) => s.sound(p.at + at / rate * p.rate, n, rate, p.rate)))
      const x = await w.take(a - begin, b - a); l = x; r = x.subarray(1); step = 2
    } else [l, r] = await s.sound(p.at + (a / rate - start) * p.rate, b - a, rate, p.rate)
    const [left, right] = sidesOf(p.pan)
    for (let n = a; n < b; n++) {
      const x = n / rate - start, f = x * this.fps, i = Math.min(Math.floor(f), p.gains.length - 1), g0 = p.gains[i]!, g1 = p.gains[Math.min(i + 1, p.gains.length - 1)]!
      const gain = (g0 + (g1 - g0) * Math.min(1, f - i)) * (p.fadesIn ? Math.min(1, x / SEAM) : 1) * Math.min(1, Math.max(0, (p.fadesOutAt + SEAM - x) / SEAM)), o = offset + (n - first) * 2
      out[o]! += l[(n - a) * step]! * gain * left; out[o + 1]! += r[(n - a) * step]! * gain * right
    }
  }
  /** Every track by itself before the desk, one after another, both sides in turn. Muted ones are there too. */
  async dry(first: number, count: number, rate: number): Promise<Float32Array> { const out = new Float32Array(this.strips * count * 2); await Promise.all(this.plays.map((p) => this.lay(p, out, Math.min(p.track, this.strips - 1) * count * 2, first, count, rate))); return out }
  /** What's heard from sample `first` on, both sides, as `scar render` writes it. */
  async block(first: number, count: number, rate: number): Promise<{ left: Float32Array; right: Float32Array }> {
    const left = new Float32Array(count), right = new Float32Array(count), split = (x: Float32Array, from: number) => { for (let i = 0; i < count; i++) { left[i] = x[(from + i) * 2]!; right[i] = x[(from + i) * 2 + 1]! } return { left, right } }
    if (this.plain) { const x = new Float32Array(count * 2); await Promise.all(this.plays.filter((p) => this.heard(p)).map((p) => this.lay(p, x, 0, first, count, rate))); return split(x, 0) }
    let from = first + LATE, skip = 0
    if (!this.board || this.at !== first) { this.board?.end(); this.board = this.mixer.board(this.numbers, rate); const start = Math.max(0, first - this.mixer.runIn(this.numbers, rate)); from = start; skip = first - start + LATE }
    this.at = first + count; const all = first + count + LATE - from; return split(this.board.run(await this.dry(from, all, rate), all).slice(), skip)
  }
  /** How loud some of it is by itself, before the desk: the sounds of a clip, a layer or a piece of audio between two seconds of the video. */
  async loudness(of: Play["of"], item: number, from: number, to: number, rate: number, say: (part: number) => void, signal: AbortSignal): Promise<Loudness> {
    const mine = this.plays.filter((p) => p.of === of && (of === "clips" || p.item === item)), l = this.mixer.loudness(rate), a = Math.round(from * rate), b = Math.round(to * rate)
    for (let at = a; at < b; at += rate) { signal.throwIfAborted(); const n = Math.min(rate, b - at), x = new Float32Array(n * 2); await Promise.all(mine.map((p) => this.lay(p, x, 0, at, n, rate))); l.add(x); say((at + n - a) / (b - a)) }
    return l.end()
  }
  /** How loud the whole video is, as it's written. */
  async whole(seconds: number, rate: number, say: (part: number) => void, signal: AbortSignal): Promise<Loudness> {
    const l = this.mixer.loudness(rate), all = Math.round(seconds * rate)
    for (let at = 0; at < all; at += rate) { signal.throwIfAborted(); const n = Math.min(rate, all - at), { left, right } = await this.block(at, n, rate), x = new Float32Array(n * 2); for (let i = 0; i < n; i++) { x[i * 2] = left[i]!; x[i * 2 + 1] = right[i]! } l.add(x); say((at + n) / all) }
    return l.end()
  }
}

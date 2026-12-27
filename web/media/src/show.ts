// A timeline on a canvas: the core says what each frame shows, the footage has the pictures, and web/draw puts them together. One of these draws the
// preview, another one the frames of the export.

import { type Answer, type Core, type Play, SOURCE } from "../../core/core.ts"
import { Draw, type Picture } from "../../draw/draw.ts"
import { Footage, type Material, type Need } from "./footage.ts"

/** `audible` is the second of the video that's heard at `now` on the clock of performance.timeOrigin + performance.now(). */
export interface Clock { readonly audible: number; readonly now: number }

export interface Tally {
  shown: number
  /** Frames for which a picture wasn't decoded in time, so the one before stayed. */
  late: number
  /** Turns that were left out because the graphics chip was still drawing. */
  busy: number
  /** For each cut, how many milliseconds after its moment its first frame was drawn. */
  cuts: number[]
  /** Milliseconds a frame took from asking the core to handing it to the graphics chip. */
  work: number[]
}

/** Seconds before a cut to start its decoder. */
const READY = 3

export class Show {
  readonly draw: Draw
  answer: Answer | undefined
  readonly footage: Footage
  /** The frame on the canvas, or -1. */
  frame = -1
  tally: Tally = { shown: 0, late: 0, busy: 0, cuts: [], work: [] }
  #starts: number[] = []
  #ready = new Set<number>()
  /** Frames the graphics chip hasn't finished. */
  #pending: WebGLSync[] = []
  #playing: { from: number; clock: Clock | undefined; moving: Footage } | undefined

  constructor(readonly canvas: OffscreenCanvas, readonly core: Core, private readonly material: (file: string) => Material | undefined, ahead: number) {
    this.draw = new Draw(canvas, core)
    this.footage = new Footage(material, ahead)
  }

  /** Takes in a timeline. With a mistake in it, the one before stays. */
  load(doc: string): Answer {
    const a = this.core.load(doc)
    if (!a.ok) return a
    this.answer = a; this.frame = -1; this.#ready.clear(); this.#playing?.moving.settle()
    const p = this.core.places()
    this.#starts = [...new Set([...p.clips, ...p.layers].map((x) => x.first))].sort((x, y) => x - y)
    return a
  }

  get frames() { return this.answer?.frames ?? 0 }
  get fps() { return this.answer?.fps ?? 30 }
  at(seconds: number) { return Math.max(0, Math.min(this.frames - 1, Math.floor(seconds * this.fps + 1e-6))) }

  list(n: number): Float64Array { return Float64Array.from(this.core.frame(n)) }
  needs(list: Float64Array): Need[] { return Draw.sources(list).map((s) => ({ file: this.answer!.files[s.file]!, t: s.t })) }
  /** For tests: gets every picture that's drawn. */
  static seen: ((pictures: ReadonlyMap<Need, Picture>) => void) | undefined
  /** Draws a list with the pictures found for it. */
  paint(list: Float64Array, pictures: ReadonlyMap<Need, Picture>) {
    Show.seen?.(pictures)
    const by = new Map([...pictures].map(([n, p]) => [`${n.file} ${n.t}`, p]))
    this.draw.draw(list, (file, t) => by.get(`${this.answer!.files[file]!} ${t}`))
    const { gl } = this.draw, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    if (sync) this.#pending.push(sync)
  }

  /** Whether the graphics chip is two frames behind. Handing it more would only pile them up in memory. */
  get #behind() {
    const { gl } = this.draw
    while (this.#pending.length && gl.getSyncParameter(this.#pending[0]!, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.#pending.shift()!)
    return this.#pending.length >= 2
  }

  /** Frame `n` with the exact pictures. */
  async exact(n: number, signal?: AbortSignal): Promise<void> {
    const list = this.list(n), pictures = await this.footage.exact(this.needs(list), signal)
    signal?.throwIfAborted()
    this.paint(list, pictures); this.frame = n
  }

  /** Decodes the first pictures from `seconds` on. Sound and `clock` come after this. */
  async start(seconds: number, ahead: number) {
    this.stop()
    const n = this.at(seconds), moving = new Footage(this.material, ahead)
    this.#playing = { from: n / this.fps, clock: undefined, moving }
    this.#ready.clear(); this.tally = { shown: 0, late: 0, busy: 0, cuts: [], work: [] }
    const list = this.list(n), pictures = await moving.exact(this.needs(list))
    if (this.#playing?.moving !== moving) return n / this.fps
    this.paint(list, pictures); this.frame = n
    this.#prepare(n)
    return n / this.fps
  }
  set clock(c: Clock) { if (this.#playing) this.#playing.clock = c }
  get playing() { return this.#playing !== undefined }
  /** The second that's heard now. */
  now() { const p = this.#playing; return p?.clock ? Math.max(p.from, p.clock.audible + (performance.timeOrigin + performance.now() - p.clock.now) / 1000) : p?.from ?? Math.max(0, this.frame) / this.fps }

  /** Decoders for what comes within the next seconds, the nearest first. What simply goes on, as after a split, needs none. */
  #prepare(n: number) {
    const until = n + READY * this.fps
    for (const s of this.#starts) {
      if (s <= n || this.#ready.has(s)) continue
      if (s > until) break
      const before = this.needs(this.list(s - 1)), step = 2 / this.fps
      const fresh = this.needs(this.list(s)).filter((a) => !before.some((b) => b.file === a.file && a.t >= b.t && a.t - b.t <= step))
      if (!fresh.every((a) => this.#playing!.moving.prepare(a, s))) break
      this.#ready.add(s)
    }
  }

  /** Call it for every frame of the screen while playing. False when the video is over. */
  tick(): boolean {
    const p = this.#playing
    if (!p) return false
    if (!p.clock) return true
    const t = this.now(), n = Math.floor(t * this.fps + 1e-6)
    if (n >= this.frames) { this.stop(); return false }
    if (n === this.frame) { this.#prepare(n); return true }
    if (this.#behind) { this.tally.busy++; return true }
    const began = performance.now(), list = this.list(n), needs = this.needs(list), { pictures, late } = p.moving.now(needs, n)
    // While a whole new picture is missing, the last frame is better than a hole.
    if (needs.some((x) => !pictures.has(x))) { this.tally.late++; this.#prepare(n); return true }
    this.paint(list, pictures)
    if (late) this.tally.late++
    for (const s of this.#starts) if (s > this.frame && s <= n && this.frame >= 0) this.tally.cuts.push((t - s / this.fps) * 1000)
    this.frame = n; this.tally.shown++
    this.#prepare(n)
    this.tally.work.push(performance.now() - began)
    return true
  }

  /** Stops playing and answers with the second it stopped at. */
  stop(): number {
    const t = this.now()
    this.#playing?.moving.close(); this.#playing = undefined
    return t
  }
  get wrong() { return this.#playing?.moving.wrong ?? this.footage.wrong }

  sounds(): ReadonlyArray<Play> { return this.core.sounds() }

  /** Whether frame `n` is one whole picture of a file and nothing else, so the file's own could take its place. */
  plain(list: Float64Array, width: number, height: number): { file: string; t: number } | undefined {
    let found: { file: string; t: number } | undefined
    for (let i = 0; i < list.length; i += 2 + list[i + 1]!) {
      if (list[i] === 1 && !found) continue
      if (list[i] !== SOURCE || found) return undefined
      const at = (k: number) => list[i + 2 + k]!, inside = at(10) >= 0
      if (Math.abs(at(2)) > 0.01 || Math.abs(at(3)) > 0.01 || Math.abs(at(4) - width) > 0.01 || Math.abs(at(5) - height) > 0.01) return undefined
      if (inside && (at(8) > 0 || at(9) > 0 || at(8) + at(10) < width || at(9) + at(11) < height)) return undefined
      if (at(6) < 1 || at(7) !== 0 || [1, 0, 0, 0, 1, 0, 0, 0, 1].some((m, k) => at(12 + k) !== m) || at(21) !== 0 || at(23) !== 0 || at(24) !== 0 || at(25) !== 0) return undefined
      found = { file: this.answer!.files[at(0)]!, t: at(1) }
    }
    return found
  }

  close() { this.stop(); this.footage.close(); this.draw.close() }
}

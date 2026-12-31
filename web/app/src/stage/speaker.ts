// Plays the mix, in the thread that hands sound to the computer. It gets every track by itself, half a second at a time, and runs the mixing desk
// (web/core/mixer.ts) over them just before they're heard, so a fader that's pulled is heard at once. Nothing here waits.
import { LATE, type Board, Mixer } from "../../../core/mixer.ts"

/** What it's told. Samples count from the start of the video. */
export type Told =
  /** Plays from sample `from`, after running the desk over the `warm` samples before it. */
  | { readonly play: { readonly run: number; readonly from: number; readonly warm: number; readonly strips: number; readonly numbers: Float64Array } }
  /** Sound from sample `at` on. A block of a later `take` replaces what an earlier one has for the same moment. */
  | { readonly block: { readonly run: number; readonly take: number; readonly at: number; readonly count: number; readonly x: Float32Array } }
  | { readonly numbers: Float64Array } | { readonly tap: number } | { readonly stop: true } | { readonly fresh: true } | { readonly keep: boolean }
/** What it says: that it began, at which second of the context. How loud it is. And, for the tests, what it played. */
export type Said = { readonly began: { readonly run: number; readonly at: number } } | { readonly looks: Float64Array; readonly at: number } | { readonly kept: Float32Array; readonly at: number } | { readonly late: number }

declare const sampleRate: number, currentFrame: number
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare const registerProcessor: (name: string, make: new (o: { processorOptions: { module: WebAssembly.Module } }) => AudioWorkletProcessor) => void

interface Block { readonly take: number; readonly at: number; readonly count: number; readonly x: Float32Array }
/** Samples over which another version of the sound comes in, playing begins in the middle, and it ends. */
const SWAP = 960, EDGE = 240, WARM = 1024, EVERY = 1024

class Speaker extends AudioWorkletProcessor {
  private readonly mixer: Mixer; private board: Board | undefined; private strips = 0; private blocks: Block[] = []; private run = 0
  /** The next sample of the tracks that goes into the desk, the first one that's heard, and how far an ending is. */
  private at = 0; private from = 0; private state: "off" | "warm" | "on" | "ending" = "off"; private left = 0; private up = 0
  private take = 0; private swap = 0; private old = 0; private since = 0; private tapped = -1; private keeps = false; private late = 0
  constructor(o: { processorOptions: { module: WebAssembly.Module } }) {
    super(); this.mixer = new Mixer(o.processorOptions.module)
    this.port.onmessage = ({ data }: MessageEvent<Told>) => {
      if ("play" in data) { const p = data.play; this.board?.end(); this.board = this.mixer.board(p.numbers, sampleRate, true); if (this.tapped >= 0) this.board.tap(this.tapped); this.strips = p.strips; this.blocks = []; this.run = p.run; this.from = p.from; this.at = p.from - p.warm; this.take = this.old = 0; this.swap = SWAP; this.since = 0; this.state = "warm"; this.up = p.from > 0 ? 0 : EDGE }
      else if ("block" in data) { if (data.block.run === this.run) this.blocks.push(data.block) }
      else if ("numbers" in data) this.board?.set(data.numbers)
      else if ("tap" in data) { this.tapped = data.tap; this.board?.tap(data.tap < 0 ? 1e6 : data.tap) }
      else if ("stop" in data) { if (this.state === "on") { this.state = "ending"; this.left = EDGE * 2 } else if (this.state === "warm") this.state = "off" }
      else if ("fresh" in data) this.board?.fresh()
      else if ("keep" in data) this.keeps = data.keep
    }
  }
  private has(take: number, at: number, count: number) { let to = at; for (let more = true; more && to < at + count;) { more = false; for (const b of this.blocks) if (b.take === take && b.at <= to && b.at + b.count > to) { to = b.at + b.count; more = true } } return to >= at + count }
  /** Copies one version of all tracks, from sample `at` of the video on. */
  private fill(x: Float32Array, take: number, at: number, count: number) {
    for (const b of this.blocks) {
      if (b.take !== take) continue; const from = Math.max(at, b.at), to = Math.min(at + count, b.at + b.count); if (to <= from) continue
      for (let s = 0; s < this.strips; s++) x.set(b.x.subarray((s * b.count + from - b.at) * 2, (s * b.count + to - b.at) * 2), (s * count + from - at) * 2)
    }
  }
  /** The next `count` samples through the desk. */
  private next(count: number): Float32Array {
    const x = new Float32Array(this.strips * count * 2), at = this.at
    if (this.swap >= SWAP) { let best = this.take; for (const b of this.blocks) if (b.take > best && this.has(b.take, at, count)) best = b.take; if (best !== this.take) { this.old = this.take; this.take = best; this.swap = 0 } }
    if (!this.has(this.take, at, 1) && this.state === "on") this.late++
    this.fill(x, this.take, at, count)
    if (this.swap < SWAP) {
      const y = new Float32Array(x.length); this.fill(y, this.old, at, count)
      for (let i = 0; i < count; i++) { const k = Math.min(1, (this.swap + i) / SWAP); for (let s = 0; s < this.strips; s++) for (let c = 0; c < 2; c++) { const j = (s * count + i) * 2 + c; x[j] = y[j]! + (x[j]! - y[j]!) * k } }
      this.swap += count
    }
    this.at += count; this.blocks = this.blocks.filter((b) => b.at + b.count > this.at && (b.take >= this.take || this.swap < SWAP && b.take === this.old))
    return this.board!.run(x, count)
  }
  process(_in: Float32Array[][], outs: Float32Array[][]) {
    const [l, r] = outs[0]!, n = l!.length
    if (this.state === "warm") {
      // The desk runs over what came before, and as far ahead as it's late, before anything is heard.
      const to = this.from + LATE, count = Math.min(WARM, to - this.at); if (count > 0 && this.has(0, this.at, count)) { this.next(count); if (this.tapped >= 0) this.board!.heard(count) }
      if (this.at >= to) { this.state = "on"; this.board!.looks(); this.board!.fresh(); this.port.postMessage({ began: { run: this.run, at: (currentFrame + n) / sampleRate } } satisfies Said) }
      return true
    }
    if (this.state !== "on" && this.state !== "ending") return true
    const at = this.at - LATE, x = this.next(n)
    for (let i = 0; i < n; i++) { let k = 1; if (this.up < EDGE) k = this.up++ / EDGE; if (this.state === "ending") k *= Math.max(0, this.left--) / (EDGE * 2); l![i] = x[i * 2]! * k; if (r) r[i] = x[i * 2 + 1]! * k }
    if (this.keeps) this.port.postMessage({ kept: x.slice(), at } satisfies Said)
    if (this.tapped >= 0) { const t = this.board!.heard(n), o = outs[1]?.[0]; if (o) for (let i = 0; i < n; i++) o[i] = ((t[i * 2] ?? 0) + (t[i * 2 + 1] ?? 0)) / 2 }
    if ((this.since += n) >= EVERY) { this.since = 0; this.port.postMessage({ looks: this.board!.looks(), at } satisfies Said); if (this.late) { this.port.postMessage({ late: this.late } satisfies Said); this.late = 0 } }
    if (this.state === "ending" && this.left <= 0) this.state = "off"
    return true
  }
}
registerProcessor("speaker", Speaker)

/** Takes down what a microphone hears, on the same clock. */
class Listener extends AudioWorkletProcessor {
  private x = new Float32Array(2048); private n = 0; private at = 0
  process(ins: Float32Array[][]) {
    const all = ins[0]; if (!all?.length) return true
    for (let i = 0; i < all[0]!.length; i++) { if (!this.n) this.at = currentFrame + i; let v = 0; for (const c of all) v += c[i]!; this.x[this.n++] = v / all.length; if (this.n === this.x.length) { this.port.postMessage({ x: this.x, at: this.at / sampleRate }, [this.x.buffer]); this.x = new Float32Array(2048); this.n = 0 } }
    return true
  }
}
registerProcessor("listener", Listener as never)

// Plays clips one after the other from a worker. The page's sound clock says what time it is, and the next clip's decoder is ready before its cut.

import { type Cuts, clipAt } from "./cuts.ts"
import { drop } from "./reader.ts"
import type { Playing } from "./source.ts"

/** `audible` is the moment of the timeline that's heard at `now` on the clock of performance.timeOrigin + performance.now(). */
export interface Clock { readonly audible: number; readonly now: number }

export interface Tally {
  shown: number
  /** Pictures that weren't decoded in time, so the one before stayed. */
  late: number
  /** For each cut, how many milliseconds after its moment the new clip's first picture was drawn. */
  cuts: number[]
  /** The furthest a drawn picture was from the sound, in milliseconds. A picture that's simply due counts as 0. */
  drift: number
}

/** Seconds before a cut to start the next decoder. A jump to the last picture of a long group takes the longest. */
const READY = 3

interface Lane { readonly clip: number; readonly playing: Playing; shown: VideoFrame | undefined; next: VideoFrame | undefined; started: Promise<void> }

export class Playback {
  readonly tally: Tally = { shown: 0, late: 0, cuts: [], drift: 0 }
  #lanes: Lane[] = []
  #clock: Clock | undefined
  #stopped = false
  #seen = -1

  constructor(readonly cuts: Cuts, readonly from: number, readonly draw: (frame: VideoFrame, clip: number, time: number) => void, readonly ahead?: number) {}

  #lane(i: number, from: number) {
    const c = this.cuts.clips[i]!
    const playing = c.source.play(from, this.ahead)
    const lane: Lane = { clip: i, playing, shown: undefined, next: undefined, started: Promise.resolve() }
    lane.started = playing.first().then((f) => { if (this.#lanes.includes(lane)) lane.shown = f; else drop(f) })
    lane.started.catch(() => {})
    this.#lanes.push(lane)
    return lane
  }

  /** Decodes the first pictures. Sound starts after this. */
  async ready() {
    const i = clipAt(this.cuts, this.from), c = this.cuts.clips[i]!
    const lane = this.#lane(i, c.in + this.from - c.start)
    await lane.started
    lane.next = await lane.playing.next()
  }

  set clock(c: Clock) { this.#clock = c }

  #end(lane: Lane) {
    this.#lanes = this.#lanes.filter((l) => l !== lane)
    drop(lane.shown); drop(lane.next)
    lane.playing.close()
  }

  /** The moment being heard now. */
  now() { return this.#clock ? this.#clock.audible + (performance.timeOrigin + performance.now() - this.#clock.now) / 1000 : this.from }

  /** Call it once for every frame of the screen. False when it's over. */
  tick(): boolean {
    if (this.#stopped || !this.#clock) return !this.#stopped
    const t = Math.max(this.from, this.now())
    if (t >= this.cuts.length) { this.stop(); return false }
    const i = clipAt(this.cuts, t), c = this.cuts.clips[i]!
    for (const l of [...this.#lanes]) if (l.clip < i) this.#end(l)
    const lane = this.#lanes.find((l) => l.clip === i) ?? this.#lane(i, c.in + t - c.start)
    if (i + 1 < this.cuts.clips.length && c.end - t < READY && !this.#lanes.some((l) => l.clip === i + 1)) this.#lane(i + 1, this.cuts.clips[i + 1]!.in)
    const want = (c.in + t - c.start) * 1e6 + 100
    let fresh = false
    while (lane.shown && (lane.next ??= lane.playing.take(want / 1e6)) && lane.next.timestamp <= want) { drop(lane.shown); lane.shown = lane.next; lane.next = undefined; fresh = true }
    if (!lane.shown) { this.tally.late++; return true }
    const first = this.#seen !== i
    if (first && this.#seen >= 0) this.tally.cuts.push((t - c.start) * 1000)
    if (fresh || first) { this.draw(lane.shown, i, t); this.tally.shown++; this.#seen = i }
    const length = lane.shown.duration ?? 1e6 / c.source.facts.fps
    const behind = (want - lane.shown.timestamp - length) / 1000
    if (!lane.playing.ended() && behind > 2) { this.tally.late++; this.tally.drift = Math.max(this.tally.drift, behind) }
    return true
  }

  stop() {
    this.#stopped = true
    for (const l of [...this.#lanes]) this.#end(l)
  }
}

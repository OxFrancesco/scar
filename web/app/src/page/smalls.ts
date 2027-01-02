// Small pictures of the footage for the timeline and the panels: asked for when they come into view, the newest first, and forgotten when many others came since.
import { Effect } from "effect"
import type { Line } from "../services/Stage.ts"
import type { StageCalls } from "../stage/protocol.ts"
import { wake } from "./feel.ts"

const KEEP = matchMedia("(pointer: coarse)").matches ? 140 : 320, AT_ONCE = 3
export class Smalls {
  private readonly have = new Map<string, ImageBitmap>(); private readonly none = new Map<string, number>(); private wanted: Array<{ key: string; file: string; t: number }> = []; private busy = 0
  /** Goes up with every picture that comes. */
  turn = 0
  constructor(private readonly pictures: Line<StageCalls>) {}
  /** The picture close to second `t` of a file, or one a little further off until it's there. */
  get(file: string, t: number): ImageBitmap | undefined {
    const s = Math.max(0, Math.round(t)), key = `${file} ${s}`, got = this.have.get(key)
    if (got) { this.have.delete(key); this.have.set(key, got); return got }
    if ((this.none.get(key) ?? 0) <= performance.now() && !this.wanted.some((w) => w.key === key)) { this.wanted.push({ key, file, t: s }); if (this.wanted.length > 60) this.wanted.shift(); this.next() }
    for (let d = 1; d < 5; d++) { const x = this.have.get(`${file} ${s - d}`) ?? this.have.get(`${file} ${s + d}`); if (x) return x }
    return undefined
  }
  /** A file that has just come has no small pictures yet, and one that takes a while has them late. So it's asked again, less and less often. */
  private readonly tries = new Map<string, number>()
  private later(key: string) { const n = (this.tries.get(key) ?? 0) + 1, ms = Math.min(8000, 250 * 2 ** n); this.tries.set(key, n); this.none.set(key, performance.now() + ms); if (!this.closed) setTimeout(wake, ms + 20) }
  private closed = false
  private next() {
    while (this.busy < AT_ONCE) {
      const w = this.wanted.pop(); if (!w) return
      this.busy++
      Effect.runPromise(this.pictures.ask("small", { file: w.file, t: w.t })).then((x) => { if (!x) { this.later(w.key); return } this.none.delete(w.key); this.have.get(w.key)?.close(); this.have.set(w.key, x.picture); this.turn++; if (this.have.size > KEEP) { const [old, b] = this.have.entries().next().value!; b.close(); this.have.delete(old) } wake() }, () => { this.later(w.key) }).finally(() => { this.busy--; this.next() })
    }
  }
  /** A file came back or changed. */
  forget(file: string) { this.turn++; for (const [k, b] of this.have) if (k.startsWith(`${file} `)) { b.close(); this.have.delete(k) } for (const k of this.none.keys()) if (k.startsWith(`${file} `)) this.none.delete(k) }
  close() { this.closed = true; for (const b of this.have.values()) b.close(); this.have.clear(); this.wanted = [] }
}

/** Loudness for the eye, 0 to 1: a file's own loud parts fill the lane, however quietly it was recorded. */
const top = new WeakMap<Float32Array, number>()
export const loud = (levels: Float32Array | undefined, t: number) => {
  if (!levels) return 0.02
  let most = top.get(levels)
  if (most === undefined) { const some: number[] = []; for (let i = 0; i < levels.length; i += Math.max(1, Math.floor(levels.length / 4000))) some.push(levels[i]!); some.sort((a, b) => a - b); most = Math.max(1e-7, some[Math.floor(some.length * 0.97)] ?? 0); top.set(levels, most) }
  const i = Math.floor(t * 100); return Math.min(1, Math.sqrt(Math.max(levels[i] ?? 0, levels[i + 1] ?? 0) / most))
}

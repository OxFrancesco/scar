// The sound of the finished video, made from the stretches the core gives (`Play`), the way the native engine mixes them.

import type { Play } from "../../core/core.ts"

/** Stereo samples of file `n` from a second of it on. */
export type Listen = (file: number, from: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>

const SEAM = 0.012

export class Mix {
  /** Sound at another speed goes on where the last block ended, so each such stretch keeps its place. */
  readonly #paced = new Map<Play, Paced>()

  constructor(readonly plays: ReadonlyArray<Play>, readonly fps: number, private readonly listen: Listen) {}

  /** `count` samples from sample `first` of the video on. */
  async block(first: number, count: number, rate: number): Promise<[Float32Array, Float32Array]> {
    const out: [Float32Array, Float32Array] = [new Float32Array(count), new Float32Array(count)], per = rate / this.fps
    await Promise.all(this.plays.map(async (p) => {
      const start = Math.round(p.first * per), a = Math.max(first, start), b = Math.min(first + count, start + Math.round(p.gains.length * per))
      if (b <= a || !p.gains.some((g) => g > 0)) return
      let from = this.#paced.get(p)
      if (p.rate !== 1 && !from) { from = new Paced(p.rate, (at, n) => this.listen(p.file, p.at + at / rate, n, rate)); this.#paced.set(p, from) }
      const x = from ? await from.take(a - start, b - a) : await this.listen(p.file, p.at + (a - start) / rate, b - a, rate)
      const last = p.gains.length - 1, seam = SEAM * rate, out0 = p.fadesOutAt * rate
      for (let i = a - start, k = a - first, n = 0; n < b - a; i++, k++, n++) {
        const f = i / per, j = Math.min(Math.floor(f), last), g0 = p.gains[j]!, g1 = p.gains[Math.min(j + 1, last)]!
        let g = g0 + (g1 - g0) * (f - j)
        if (p.fadesIn && i < seam) g *= i / seam
        if (i > out0) g *= Math.max(0, 1 - (i - out0) / seam)
        out[0][k]! += x[0][n]! * g; out[1][k]! += x[1][n]! * g
      }
    }))
    for (const p of this.#paced.keys()) if (first > (p.first + p.gains.length) * per + rate) this.#paced.delete(p)
    return out
  }
}

/** Faster or slower with the same pitch: short pieces are laid over each other where they fit best (WSOLA). */
class Paced {
  readonly #hop = 960
  readonly #seek = 480
  #at = -1
  #made: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)]
  #from = 0
  #tail: [Float32Array, Float32Array] | undefined

  constructor(private readonly rate: number, private readonly read: (at: number, count: number) => Promise<[Float32Array, Float32Array]>) {}

  async take(at: number, count: number): Promise<[Float32Array, Float32Array]> {
    const hop = this.#hop
    // A jump starts two pieces early, so it has something to fit onto.
    if (at < this.#from || at > this.#from + this.#made[0].length + 4 * hop) {
      this.#at = Math.max(0, Math.floor(at / hop) - 2); this.#from = this.#at * hop; this.#tail = undefined
      this.#made = [new Float32Array(0), new Float32Array(0)]
    }
    const pieces = Math.ceil((at + count - this.#from - this.#made[0].length) / hop)
    if (pieces > 0) {
      const grown = [0, 1].map((c) => { const x = new Float32Array(this.#made[c]!.length + pieces * hop); x.set(this.#made[c]!); return x }) as [Float32Array, Float32Array]
      // Everything these pieces can touch, read once. Before the start there's silence.
      const begin = Math.floor(this.#at * hop * this.rate) - this.#seek, size = Math.ceil(pieces * hop * this.rate) + 2 * this.#seek + 3 * hop
      const skip = Math.max(0, -begin), got = await this.read(begin + skip, size - skip)
      const x = got.map((g) => { if (!skip) return g; const y = new Float32Array(size); y.set(g, skip); return y }) as [Float32Array, Float32Array]
      for (let k = 0, o = this.#made[0].length; k < pieces; k++, o += hop) {
        const middle = Math.floor((this.#at + k) * hop * this.rate) - begin, s = this.#tail ? this.#fit(x, middle) : middle
        for (const c of [0, 1] as const) {
          for (let i = 0; i < hop; i++) { const up = 0.5 - 0.5 * Math.cos(Math.PI * i / hop); grown[c][o + i] = this.#tail ? this.#tail[c][i]! * (1 - up) + x[c][s + i]! * up : x[c][s + i]! }
        }
        this.#tail = [x[0].slice(s + hop, s + 2 * hop), x[1].slice(s + hop, s + 2 * hop)]
      }
      this.#at += pieces; this.#made = grown
    }
    const cut = at - this.#from, out: [Float32Array, Float32Array] = [this.#made[0].slice(cut, cut + count), this.#made[1].slice(cut, cut + count)]
    const old = Math.floor(cut / hop) * hop
    if (old > 0) { this.#made = [this.#made[0].slice(old), this.#made[1].slice(old)]; this.#from += old }
    return out
  }

  /** The place near `middle` that goes on most like the piece before. */
  #fit(x: [Float32Array, Float32Array], middle: number) {
    const [l, r] = this.#tail!, score = (s: number, step: number) => {
      let dot = 0, size = 1e-9
      for (let i = 0; i < this.#hop; i += step) { const a = l[i]! + r[i]!, b = x[0][s + i]! + x[1][s + i]!; dot += a * b; size += b * b }
      return dot / Math.sqrt(size)
    }
    let best = middle, most = -Infinity
    for (let s = middle - this.#seek; s <= middle + this.#seek; s += 6) { const v = score(s, 6); if (v > most) { most = v; best = s } }
    const near = best; most = -Infinity
    for (let s = near - 5; s <= near + 5; s++) { const v = score(s, 2); if (v > most) { most = v; best = s } }
    return Math.max(0, best)
  }
}

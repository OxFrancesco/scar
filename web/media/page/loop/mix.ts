// The sound of the finished video, made from the stretches the core gives (`Play`), the way the native engine mixes them.

import type { Play } from "../../../core/core.ts"

/** Stereo samples of file `n` from a second of it on. */
export type Listen = (file: number, from: number, count: number, rate: number, speed: number) => Promise<[Float32Array, Float32Array]>

const SEAM = 0.012

export class Mix {
  constructor(readonly plays: ReadonlyArray<Play>, readonly fps: number, private readonly listen: Listen) {}

  /** `count` samples from sample `first` of the video on. */
  async block(first: number, count: number, rate: number): Promise<[Float32Array, Float32Array]> {
    const out: [Float32Array, Float32Array] = [new Float32Array(count), new Float32Array(count)], per = rate / this.fps
    await Promise.all(this.plays.map(async (p) => {
      const start = Math.round(p.first * per), a = Math.max(first, start), b = Math.min(first + count, start + Math.round(p.gains.length * per))
      if (b <= a || !p.gains.some((g) => g > 0)) return
      const x = await this.listen(p.file, p.at + (a - start) / rate * p.rate, b - a, rate, p.rate)
      const last = p.gains.length - 1, seam = SEAM * rate, out0 = p.fadesOutAt * rate
      for (let i = a - start, k = a - first, n = 0; n < b - a; i++, k++, n++) {
        const f = i / per, j = Math.min(Math.floor(f), last), g0 = p.gains[j]!, g1 = p.gains[Math.min(j + 1, last)]!
        let g = g0 + (g1 - g0) * (f - j)
        if (p.fadesIn && i < seam) g *= i / seam
        if (i > out0) g *= Math.max(0, 1 - (i - out0) / seam)
        out[0][k]! += x[0][n]! * g; out[1][k]! += x[1][n]! * g
      }
    }))
    return out
  }
}

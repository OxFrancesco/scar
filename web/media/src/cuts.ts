// Clips one after the other: which picture, and what it sounds like. The core's timeline replaces this one in the editor.

import type { Source } from "./source.ts"

export interface Clip { readonly source: Source; readonly in: number; readonly out: number }

export interface Cuts { readonly clips: ReadonlyArray<Clip & { readonly start: number; readonly end: number }>; readonly length: number }

export const cuts = (clips: ReadonlyArray<Clip>): Cuts => {
  let at = 0
  const placed = clips.map((c) => ({ ...c, start: at, end: at += c.out - c.in }))
  return { clips: placed, length: at }
}

export const clipAt = (c: Cuts, t: number) => {
  const i = c.clips.findIndex((x) => t < x.end - 1e-6)
  return i < 0 ? c.clips.length - 1 : i
}

const JOIN = 0.012

/** Sound from `from` seconds. Clips overlap by 12 ms where they meet, like in the native engine, so a cut doesn't click. */
export const mix = async (c: Cuts, first: number, count: number, rate: number): Promise<[Float32Array, Float32Array]> => {
  const out: [Float32Array, Float32Array] = [new Float32Array(count), new Float32Array(count)]
  const half = Math.round(JOIN / 2 * rate)
  for (const [i, clip] of c.clips.entries()) {
    const joinedBefore = i > 0, joinedAfter = i < c.clips.length - 1
    const start = Math.round(clip.start * rate), end = Math.round(clip.end * rate)
    const a = Math.max(first, start - (joinedBefore ? half : 0)), b = Math.min(first + count, end + (joinedAfter ? half : 0))
    if (b <= a) continue
    const got = await clip.source.sound(clip.in + (a - start) / rate, b - a, rate)
    for (const ch of [0, 1] as const) {
      for (let n = a; n < b; n++) {
        const up = joinedBefore ? Math.min(1, (n - start + half) / (2 * half)) : 1, down = joinedAfter ? Math.min(1, (end + half - n) / (2 * half)) : 1
        out[ch][n - first]! += got[ch][n - a]! * up * down
      }
    }
  }
  return out
}

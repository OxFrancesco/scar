// Works on 16,000 samples a second of one side: where it's quiet, where a long recording can be cut into parts, and where words really begin and end.

export const RATE = 16000
const STEP = RATE / 100

export interface Quiet { /** Loudness of every 10 ms. */ readonly power: Float32Array; /** Below this nobody speaks. */ readonly floor: number }

/** `floor` lies between the room's own noise and the voice. */
export const quiet = (x: Float32Array): Quiet => {
  const power = new Float32Array(Math.ceil(x.length / STEP))
  for (let i = 0; i < power.length; i++) { let s = 0; const end = Math.min(x.length, (i + 1) * STEP); for (let k = i * STEP; k < end; k++) s += x[k]! ** 2; power[i] = Math.sqrt(s / STEP) }
  const sorted = Float32Array.from(power).sort(), at = (p: number) => sorted[Math.floor((sorted.length - 1) * p)] ?? 0, noise = at(0.05), voice = at(0.95)
  return { power, floor: Math.max(0.0015, Math.min(noise * 3, voice * 0.2), voice * 0.03) }
}

/** The first 10 ms with a voice, or -1. */
export const speaks = (q: Quiet, from = 0) => { for (let i = from; i < q.power.length - 1; i++) if (q.power[i]! > q.floor && q.power[i + 1]! > q.floor) return i; return -1 }

/** Where to end a part that starts at the front: in the middle of the last good pause, or at the quietest moment. In steps of 10 ms. */
export const cut = (q: Quiet, least: number, most: number): number => {
  if (q.power.length <= most) return q.power.length
  for (let end = most, run = 0; end > least; end--) {
    run = q.power[end]! <= q.floor ? run + 1 : 0
    if (run >= 25) return end + 12
  }
  let best = most, low = Infinity
  for (let i = least; i < most - 10; i++) { let s = 0; for (let k = 0; k < 10; k++) s += q.power[i + k]!; if (s < low) { low = s; best = i + 5 } }
  return best
}

export interface Word { readonly text: string; readonly start: number; readonly end: number }

/** Steps of 10 ms without a voice that count as a pause. Shorter ones belong to a letter such as a t. */
const PAUSE = 9

/** Whisper says when words come to within a tenth of a second or so, and often counts the pause before a word as part of it. The sound itself knows
 *  better: where there's a pause between the middles of two words, one ends where it begins and the next starts where it ends. Times are seconds from
 *  the front of the part. Words that lie in silence were made up and go. */
export const settle = (words: ReadonlyArray<Word>, q: Quiet): Word[] => {
  const size = q.power.length, loud = (i: number) => i >= 0 && i < size && q.power[i]! > q.floor
  const placed: { text: string; a: number; b: number; mid: number }[] = []
  for (const w of words) {
    const a = Math.min(size - 1, Math.max(placed.at(-1)?.a ?? 0, Math.round(w.start * 100))), b = Math.min(size, Math.max(a + 1, Math.round(w.end * 100))), half = (a + b) >> 1
    // The word is on the side of its span with more voice, when the middle of it is a pause.
    let mid = -1, left = 0, right = 0
    for (let i = a; i < b; i++) if (loud(i)) i < half ? left++ : right++
    const ahead = () => { for (let i = half; mid < 0 && i < b + 15; i++) if (loud(i)) mid = i }, back = () => { for (let i = half; mid < 0 && i > a - 15; i--) if (loud(i)) mid = i }
    if (right >= left) { ahead(); back() } else { back(); ahead() }
    if (mid >= 0) placed.push({ text: w.text, a, b, mid: Math.max(mid, placed.at(-1)?.mid ?? 0) })
  }
  /** The longest pause between two steps, or the first one from the side of `from` when `nearest`. */
  const pause = (from: number, to: number, nearest = false) => {
    let best: [number, number] | undefined
    const way = from < to ? 1 : -1
    for (let i = from, run = 0; i !== to + way; i += way) {
      if (!loud(i)) { run++; if (i !== to) continue; i += way }
      if (run >= PAUSE && (!best || run > best[1] - best[0])) { best = way > 0 ? [i - run, i] : [i + 1, i + 1 + run]; if (nearest) return best }
      if (i === to + way) break
      run = 0
    }
    return best
  }
  return placed.map((w, n) => {
    const before = placed[n - 1], after = placed[n + 1]
    const left = before ? pause(before.mid, w.mid) : pause(w.mid, 0, true) ?? [0, 0] as [number, number], right = after ? pause(w.mid, after.mid) : pause(w.mid, size - 1, true) ?? [size, size] as [number, number]
    const a = left ? left[1] : Math.max(w.a, before!.mid + 1), b = right ? right[0] : Math.min(w.b, Math.max(after!.a, w.mid + 1))
    return { text: w.text, start: a / 100, end: Math.max(a + 3, b) / 100 }
  })
}

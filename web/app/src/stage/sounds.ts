// The finished mix of a timeline. web/media reads the sound of each file.
import { Effect, Exit, Scope } from "effect"
import type { Facts, Play } from "../../../core/core.ts"
import type { Footage } from "../../../media/src/bytes.ts"
import { type Heard, listen } from "../../../media/src/heard.ts"

export interface Sound extends Pick<Heard, "sound" | "levels"> { readonly facts: Facts; readonly playable: boolean; readonly codec: string; readonly close: () => void }

export const openSound = async (file: Footage): Promise<Sound> => {
  const scope = Effect.runSync(Scope.make()), close = () => void Effect.runPromise(Scope.close(scope, Exit.void))
  const h = await Effect.runPromise(Effect.provideService(listen(file), Scope.Scope, scope)).catch((e: unknown) => { close(); throw e })
  const { codec, channels, rate, length, playable } = h.info
  return { sound: h.sound, levels: h.levels, playable, codec, close, facts: { kind: "sound", seconds: length, codec, sound: { codec, channels, rate, seconds: length } } }
}

const SEAM = 0.012
/** What's heard from sample `first` on, both sides, as `core.sounds()` lays it out. Ask for one block after the other: at another speed they go on from each other. */
export const mix = async (plays: ReadonlyArray<Play>, sound: (file: number) => Sound | undefined, fps: number, first: number, count: number, rate: number): Promise<{ left: Float32Array; right: Float32Array }> => {
  const left = new Float32Array(count), right = new Float32Array(count)
  await Promise.all(plays.map(async (p) => {
    const start = p.first / fps, a = Math.max(first, Math.ceil(start * rate)), b = Math.min(first + count, Math.ceil((start + p.fadesOutAt + SEAM) * rate)), s = b > a ? sound(p.file) : undefined
    if (!s) return
    const [l, r] = await s.sound(p.at + (a / rate - start) * p.rate, b - a, rate, p.rate)
    for (let n = a; n < b; n++) {
      const x = n / rate - start, f = x * fps, i = Math.min(Math.floor(f), p.gains.length - 1), g0 = p.gains[i]!, g1 = p.gains[Math.min(i + 1, p.gains.length - 1)]!
      const gain = (g0 + (g1 - g0) * Math.min(1, f - i)) * (p.fadesIn ? Math.min(1, x / SEAM) : 1) * Math.min(1, Math.max(0, (p.fadesOutAt + SEAM - x) / SEAM))
      left[n - first]! += l[n - a]! * gain; right[n - first]! += r[n - a]! * gain
    }
  }))
  return { left, right }
}

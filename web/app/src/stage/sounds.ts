// Sound out of any file, and the finished mix of a timeline. web/media reads the sound of videos; this also reads files that hold nothing else.
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny"
import type { Facts, Play } from "../../../core/core.ts"
import { fail } from "../../../media/src/errors.ts"

export interface Sound {
  readonly facts: Facts
  readonly playable: boolean
  readonly codec: string
  /** `count` samples for each side from second `from` of the file, `step` seconds apart. */
  readonly read: (from: number, count: number, step: number) => Promise<readonly [Float32Array, Float32Array]>
  readonly levels: (signal: AbortSignal, say: (part: number) => void) => Promise<Float32Array>
  readonly close: () => void
}

export const openSound = async (file: Blob): Promise<Sound | undefined> => {
  const input = new Input({ source: new BlobSource(file, { maxCacheSize: 4 * 2 ** 20 }), formats: ALL_FORMATS })
  const track = await input.getPrimaryAudioTrack().catch(() => { throw fail("unreadable", "This file can't be read as video or sound") })
  if (!track) { input.dispose(); return undefined }
  const rate = await track.getSampleRate(), channels = await track.getNumberOfChannels(), codec = await track.getCodecParameterString() ?? "unknown", playable = await track.canDecode()
  const picture = await input.getPrimaryVideoTrack(), origin = picture ? await picture.getFirstTimestamp() : 0, seconds = await track.computeDuration(), sink = playable ? new AudioSampleSink(track) : undefined
  return {
    playable, codec,
    facts: { kind: "sound", seconds, codec, sound: { codec, channels, rate, seconds } },
    close: () => input.dispose(),
    read: async (from, count, step) => {
      const out = [new Float32Array(count), new Float32Array(count)] as const
      if (!sink) return out
      // Every output sample comes from its own moment in the file, so blocks asked for one by one fit together to the sample.
      const start = (from + origin) * rate, pace = step * rate, first = Math.floor(start) - 1, size = Math.ceil(count * pace) + 4, raw = [new Float32Array(size), new Float32Array(size)] as const
      for await (const s of sink.samples(Math.max(0, first / rate), Math.max(0, (first + size) / rate))) {
        const at = Math.round(s.timestamp * rate) - first, block = new Float32Array(s.numberOfFrames), skip = Math.max(0, -at)
        for (const c of [0, 1] as const) { s.copyTo(block, { planeIndex: Math.min(c, s.numberOfChannels - 1), format: "f32-planar" }); if (at + skip < size && skip < block.length) raw[c].set(block.subarray(skip, Math.min(block.length, size - at)), at + skip) }
        s.close()
      }
      for (const c of [0, 1] as const) for (let n = 0, x = raw[c], o = out[c]; n < count; n++) {
        const p = start - first + n * pace, i = Math.floor(p), f = p - i, b = x[i] ?? 0
        if (f < 1e-9) { o[n] = b; continue }
        const a = x[i - 1] ?? 0, d = x[i + 1] ?? 0, e = x[i + 2] ?? 0
        o[n] = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)))
      }
      return out
    },
    levels: async (signal, say) => {
      // The mean square of both sides for every 10 ms, counted from the first picture as all times of the file are.
      const out = new Float32Array(Math.max(1, Math.ceil((seconds - origin) * 100))), count = new Uint32Array(out.length); let told = 0
      if (!sink) return out
      for await (const s of sink.samples()) {
        signal.throwIfAborted()
        const block = new Float32Array(s.numberOfFrames), sides = Math.min(2, s.numberOfChannels), t0 = (s.timestamp - origin) * 100, each = 100 / rate
        for (let c = 0; c < sides; c++) { s.copyTo(block, { planeIndex: c, format: "f32-planar" }); for (let i = 0; i < block.length; i++) { const k = Math.floor(t0 + i * each); if (k >= 0 && k < out.length) { out[k]! += block[i]! * block[i]!; count[k]!++ } } }
        if (s.timestamp - told > 5) { told = s.timestamp; say(Math.min(1, told / seconds)) }
        s.close()
      }
      for (let i = 0; i < out.length; i++) if (count[i]) out[i]! /= count[i]!
      return out
    },
  }
}

const SEAM = 0.012
/** What's heard from sample `first` on, both sides, as `core.sounds()` lays it out. */
export const mix = async (plays: ReadonlyArray<Play>, sound: (file: number) => Sound | undefined, fps: number, first: number, count: number, rate: number): Promise<{ left: Float32Array; right: Float32Array }> => {
  const left = new Float32Array(count), right = new Float32Array(count)
  await Promise.all(plays.map(async (p) => {
    const start = p.first / fps, a = Math.max(first, Math.ceil(start * rate)), b = Math.min(first + count, Math.ceil((start + p.fadesOutAt + SEAM) * rate)), s = b > a ? sound(p.file) : undefined
    if (!s) return
    const [l, r] = await s.read(p.at + (a / rate - start) * p.rate, b - a, p.rate / rate)
    for (let n = a; n < b; n++) {
      const x = n / rate - start, f = x * fps, i = Math.min(Math.floor(f), p.gains.length - 1), g0 = p.gains[i]!, g1 = p.gains[Math.min(i + 1, p.gains.length - 1)]!
      const gain = (g0 + (g1 - g0) * Math.min(1, f - i)) * (p.fadesIn ? Math.min(1, x / SEAM) : 1) * Math.min(1, Math.max(0, (p.fadesOutAt + SEAM - x) / SEAM))
      left[n - first]! += l[n - a]! * gain; right[n - first]! += r[n - a]! * gain
    }
  }))
  return { left, right }
}

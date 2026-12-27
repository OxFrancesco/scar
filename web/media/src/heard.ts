// The sound of a file: samples for any stretch, and how loud it is all along.

import { Effect, type Scope } from "effect"
import { ALL_FORMATS, type AudioSample, AudioSampleSink, CustomSource, Input, type InputAudioTrack } from "mediabunny"
import { attempt, fail, type MediaError } from "./errors.ts"
import { Paced } from "./paced.ts"

export interface SoundInfo { readonly codec: string; readonly rate: number; readonly channels: number; readonly playable: boolean; readonly length: number }

export interface Heard {
  readonly info: SoundInfo
  /** Stereo samples from second `from` on, silent where the file has none. Seconds count from the first picture, or from where the sound starts in a
   *  file without pictures. At another `speed` a voice keeps its pitch; ask for the blocks in order then, so they fit together. */
  readonly sound: (from: number, count: number, rate: number, speed?: number) => Promise<[Float32Array, Float32Array]>
  /** The mean square of both sides for every 10 ms, counted the same way. `on` gets the whole array again and again while it fills, with the part that's new. */
  readonly levels: (on?: (all: Float32Array, from: number, to: number) => void, signal?: AbortSignal) => Promise<Float32Array>
}

/** How many stretches of a file are listened to at once. Each has a decoder of its own. */
const EARS = 4
/** Seconds in a stretch. */
const STRETCH = 60

/** `origin` is when the first picture starts. */
export const soundOf = async (a: InputAudioTrack, origin?: number): Promise<Heard> => {
  // Sound that starts before 0 is the encoder's run-in, which nobody hears.
  const zero = origin ?? Math.max(0, await a.getFirstTimestamp())
  const end = await a.getDurationFromMetadata() ?? await a.computeDuration(), rate = await a.getSampleRate(), playable = await a.canDecode()
  const info: SoundInfo = { codec: await a.getCodecParameterString() ?? "unknown", rate, channels: await a.getNumberOfChannels(), playable, length: Math.max(0, end - zero) }
  const sink = new AudioSampleSink(a), paced: { speed: number; rate: number; from: number; next: number; is: Paced }[] = []
  const plain = (from: number, count: number, out: number) => playable ? samples(sink, from + zero, count, out, rate) : Promise.resolve<[Float32Array, Float32Array]>([new Float32Array(count), new Float32Array(count)])
  return {
    info,
    sound: (from, count, out, speed = 1) => {
      if (speed === 1) return plain(from, count, out)
      // A block that goes on where an earlier one ended belongs to the same stretch.
      let p = paced.find((x) => x.speed === speed && x.rate === out && Math.abs((from - x.from) / speed * out - x.next) < 2)
      if (!p) { p = { speed, rate: out, from, next: 0, is: new Paced(speed, (at, n) => plain(from + at / out, n, out)) }; paced.push(p); if (paced.length > 6) paced.shift() }
      const at = p.next; p.next += count
      return p.is.take(at, count)
    },
    levels: async (on, signal) => {
      const all = new Float32Array(Math.ceil(info.length * 100)), step = rate / 100
      if (!playable) return all
      let next = 0
      const listen = async () => {
        for (let from; (from = next) < info.length;) {
          next += STRETCH
          const to = Math.min(from + STRETCH, info.length), first = Math.round((zero + from) * rate), last = Math.round((zero + to) * rate)
          for await (const s of sink.samples(zero + from, zero + to)) {
            if (signal?.aborted) { s.close(); signal.throwIfAborted() }
            const [l, r] = stereo(s), at = Math.round(s.timestamp * rate)
            s.close()
            // Each stretch counts only its own samples, because the decoder hands out whole packets.
            const until = Math.min(l.length, last - at)
            for (let i = Math.max(0, first - at); i < until;) {
              const k = Math.floor((at + i - zero * rate) / step + 1e-6), stop = Math.min(until, Math.max(i + 1, Math.round((k + 1) * step + zero * rate) - at))
              let sum = 0
              for (; i < stop; i++) sum += l[i]! * l[i]! + r[i]! * r[i]!
              all[k]! += sum / (2 * step)
            }
          }
          on?.(all, from * 100, Math.min(all.length, Math.round(to * 100)))
        }
      }
      await Promise.all(Array.from({ length: Math.min(EARS, navigator.hardwareConcurrency || 2) }, listen))
      return all
    }
  }
}

/** Opens a file only for its sound, which may be all it has. */
export const listen = (file: Blob): Effect.Effect<Heard & { readonly read: () => number }, MediaError, Scope.Scope> => Effect.gen(function* () {
  let bytes = 0
  // Sound lies in small bits between the pictures. Reading ahead, as for pictures, would read the file twice over, and bit by bit takes 170,000
  // reads for an hour. So it reads blocks: small ones for big files, whose cameras put a second of sound together.
  const block = file.size > 9e9 ? 65536 : 262144, kept = new Map<number, Promise<Uint8Array>>()
  const get = (k: number) => {
    let b = kept.get(k)
    if (b) kept.delete(k)
    else { b = file.slice(k * block, (k + 1) * block).arrayBuffer().then((x) => { bytes += x.byteLength; return new Uint8Array(x) }); if (kept.size >= 24) kept.delete(kept.keys().next().value!) }
    kept.set(k, b)
    return b
  }
  const blob = new CustomSource({
    getSize: () => file.size, maxCacheSize: 2 ** 20, prefetchProfile: "none",
    read: async (start, end) => {
      if (end - start > block) { bytes += end - start; return new Uint8Array(await file.slice(start, end).arrayBuffer()) }
      const a = Math.floor(start / block), b = Math.floor((end - 1) / block), first = await get(a)
      if (a === b) return first.subarray(start - a * block, end - a * block)
      const out = new Uint8Array(end - start), left = first.subarray(start - a * block)
      out.set(left); out.set((await get(b)).subarray(0, end - b * block), left.length)
      return out
    }
  })
  const input = yield* Effect.acquireRelease(Effect.sync(() => new Input({ source: blob, formats: ALL_FORMATS })), (i) => Effect.sync(() => i.dispose()))
  const a = yield* attempt("unreadable", () => input.getPrimaryAudioTrack())
  if (!a) return yield* fail("unreadable", "There's no sound in this file")
  const h = yield* attempt("unreadable", async () => {
    const v = await input.getPrimaryVideoTrack()
    return soundOf(a, v ? await v.getFirstTimestamp() : undefined)
  })
  return { ...h, read: () => bytes }
})

const HALF = Math.SQRT1_2
/** Which side a channel is heard on, and how loud, as ffmpeg mixes it: one channel, two, or surround without its bass channel. */
const SIDES: Readonly<Record<number, ReadonlyArray<readonly [number, number]>>> = {
  1: [[HALF, HALF]], 2: [[1, 0], [0, 1]], 3: [[1, 0], [0, 1], [HALF, HALF]], 4: [[1, 0], [0, 1], [HALF, 0], [0, HALF]],
  5: [[1, 0], [0, 1], [HALF, HALF], [HALF, 0], [0, HALF]], 6: [[1, 0], [0, 1], [HALF, HALF], [0, 0], [HALF, 0], [0, HALF]],
  8: [[1, 0], [0, 1], [HALF, HALF], [0, 0], [HALF, 0], [0, HALF], [HALF, 0], [0, HALF]]
}
export const stereo = (s: AudioSample): [Float32Array, Float32Array] => {
  const n = s.numberOfFrames, plane = (planeIndex: number) => { const x = new Float32Array(n); s.copyTo(x, { planeIndex, format: "f32-planar" }); return x }
  if (s.numberOfChannels === 2) return [plane(0), plane(1)]
  const how = SIDES[s.numberOfChannels] ?? SIDES[2]!, out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  how.forEach((sides, c) => { if (sides[0] || sides[1]) { const x = plane(c); for (const k of [0, 1] as const) if (sides[k]) for (let i = 0; i < n; i++) out[k][i]! += x[i]! * sides[k] } })
  return out
}

/** Every output sample comes from its own moment in the file, so blocks asked for one by one fit together to the sample. */
const samples = async (sink: AudioSampleSink, from: number, count: number, rate: number, own: number): Promise<[Float32Array, Float32Array]> => {
  const start = Math.round(from * rate) * (own / rate), first = Math.floor(start) - 1, size = Math.ceil(count * own / rate) + 4
  const raw = [new Float32Array(size), new Float32Array(size)] as const
  for await (const s of sink.samples(Math.max(0, first / own), Math.max(0, (first + size) / own))) {
    const at = Math.round(s.timestamp * own) - first, skip = Math.max(0, -at), sides = stereo(s)
    if (at + skip < size && skip < sides[0].length) for (const c of [0, 1] as const) raw[c].set(sides[c].subarray(skip, Math.min(sides[c].length, size - at)), at + skip)
    s.close()
  }
  if (own === rate) return [raw[0].slice(1, 1 + count), raw[1].slice(1, 1 + count)]
  return [curve(raw[0], start - first, own / rate, count), curve(raw[1], start - first, own / rate, count)]
}

/** Another sample rate, through four points at a time. */
const curve = (x: Float32Array, start: number, step: number, count: number) => {
  const out = new Float32Array(count)
  for (let n = 0; n < count; n++) {
    const p = start + n * step, i = Math.floor(p), f = p - i
    const a = x[i - 1] ?? 0, b = x[i] ?? 0, c = x[i + 1] ?? 0, d = x[i + 2] ?? 0
    out[n] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
  }
  return out
}


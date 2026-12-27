// A file on the device, opened without reading it whole.

import { Effect, type Scope } from "effect"
import { ALL_FORMATS, AudioSampleSink, BlobSource, EncodedPacketSink, Input, type InputAudioTrack, type InputVideoTrack } from "mediabunny"
import { attempt, fail, MediaError } from "./errors.ts"
import { drop, Reader } from "./reader.ts"

export interface Facts {
  readonly name: string
  readonly bytes: number
  readonly container: string
  /** Seconds the last picture ends at. */
  readonly length: number
  /** Size on screen, after turning. */
  readonly width: number
  readonly height: number
  /** Degrees clockwise the pictures have to be turned. VideoFrames arrive without it. */
  readonly rotation: number
  readonly fps: number
  readonly codec: string
  readonly hdr: boolean
  /** Whether this browser says it can decode the pictures. */
  readonly playable: boolean
  /** Seconds between the first keyframes. Long gaps make jumps slow. */
  readonly keyframes: number
  readonly sound: { readonly codec: string; readonly rate: number; readonly channels: number; readonly playable: boolean } | null
}

export interface Source {
  readonly facts: Facts
  /** The picture on screen at `t`. Close it with `drop`. A newer request can stop an older one through interruption. */
  readonly picture: (t: number) => Effect.Effect<VideoFrame, MediaError>
  /** Pictures in order from `from`. */
  readonly play: (from: number, ahead?: number) => Playing
  /** Stereo samples for [from, from + count / rate), silent where the file has none. Rests don't show at the joints between calls. */
  readonly sound: (from: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>
  /** A decoder of its own on the same file. */
  readonly reader: (ahead: number) => Reader
  readonly packets: EncodedPacketSink
  readonly config: VideoDecoderConfig
  readonly codec: string | null
  /** Bytes read from the file so far. */
  readonly read: () => number
}

export interface Playing {
  /** Decodes the first picture and starts to work ahead. */
  readonly first: () => Promise<VideoFrame>
  /** The next picture if it's ready, without waiting. */
  readonly take: () => VideoFrame | undefined
  readonly next: (signal?: AbortSignal) => Promise<VideoFrame | undefined>
  readonly ended: () => boolean
  readonly close: () => void
}

/** How many decoded 4K pictures to keep ready while playing. Phones have fewer buffers and less memory. */
export const AHEAD = typeof navigator !== "undefined" && /Android|iPhone|iPad/.test(navigator.userAgent) ? 4 : 8

const facts = async (file: File | Blob, input: Input, v: InputVideoTrack, a: InputAudioTrack | null): Promise<{ facts: Facts; config: VideoDecoderConfig }> => {
  const config = await v.getDecoderConfig()
  if (!config) throw fail("codec", "This browser doesn't know how the pictures are compressed")
  const sink = new EncodedPacketSink(v)
  const stats = await v.computePacketStats(120)
  const first = await sink.getFirstPacket({ metadataOnly: true })
  const second = first && await sink.getNextKeyPacket(first, { metadataOnly: true })
  const last = await sink.getPacket(Infinity, { metadataOnly: true })
  return {
    config,
    facts: {
      name: file instanceof File ? file.name : "video", bytes: file.size,
      container: (await input.getFormat()).name,
      length: last ? last.timestamp + last.duration : 0,
      width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), rotation: await v.getRotation(),
      fps: stats.averagePacketRate, codec: config.codec, hdr: await v.hasHighDynamicRange(),
      playable: await v.canDecode(),
      keyframes: first && second ? second.timestamp - first.timestamp : Infinity,
      sound: a && { codec: await a.getCodecParameterString() ?? "unknown", rate: await a.getSampleRate(), channels: await a.getNumberOfChannels(), playable: await a.canDecode() }
    }
  }
}

/** Reads the index and nothing else. The scope closes the file and its decoder. */
export const open = (file: File | Blob): Effect.Effect<Source, MediaError, Scope.Scope> => Effect.gen(function* () {
  let bytes = 0
  const blob = new BlobSource(file, { maxCacheSize: 8 * 2 ** 20 })
  blob.on("read", ({ start, end }) => { bytes += end - start })
  const input = yield* Effect.acquireRelease(
    Effect.sync(() => new Input({ source: blob, formats: ALL_FORMATS })),
    (i) => Effect.sync(() => i.dispose())
  )
  const v = yield* attempt("unreadable", () => input.getPrimaryVideoTrack())
  if (!v) return yield* fail("no picture track", "There's no video in this file")
  const a = yield* attempt("unreadable", () => input.getPrimaryAudioTrack())
  const known = yield* attempt("unreadable", () => facts(file, input, v, a))
  const codec = yield* attempt("unreadable", () => v.getCodec())
  const reader = (ahead: number) => new Reader(v, codec, known.config, ahead)
  const still = yield* Effect.acquireRelease(Effect.sync(() => reader(1)), (r) => Effect.sync(() => r.close()))
  const pcm = a && known.facts.sound?.playable ? new AudioSampleSink(a) : undefined
  return {
    read: () => bytes, facts: known.facts, config: known.config, codec, reader, packets: new EncodedPacketSink(v),
    picture: (t) => attempt("decoder", (signal) => still.at(t, signal)),
    play: (from, ahead = AHEAD) => {
      const r = reader(ahead)
      return { first: () => r.at(from), take: () => r.take(), next: (signal) => r.next(signal), ended: () => r.ended, close: () => r.close() }
    },
    sound: (from, count, rate) => pcm ? samples(pcm, from, count, rate, known.facts.sound!.rate) : Promise.resolve([new Float32Array(count), new Float32Array(count)])
  }
})

/** Every output sample comes from its own moment in the file, so blocks asked for one by one fit together to the sample. */
const samples = async (sink: AudioSampleSink, from: number, count: number, rate: number, own: number): Promise<[Float32Array, Float32Array]> => {
  const start = Math.round(from * rate) * (own / rate), first = Math.floor(start) - 1, size = Math.ceil(count * own / rate) + 4
  const raw = [new Float32Array(size), new Float32Array(size)] as const
  for await (const s of sink.samples(Math.max(0, first / own), Math.max(0, (first + size) / own))) {
    const at = Math.round(s.timestamp * own) - first
    const block = new Float32Array(s.numberOfFrames)
    for (const c of [0, 1] as const) {
      s.copyTo(block, { planeIndex: Math.min(c, s.numberOfChannels - 1), format: "f32-planar" })
      const skip = Math.max(0, -at)
      if (at + skip < size && skip < block.length) raw[c].set(block.subarray(skip, Math.min(block.length, size - at)), at + skip)
    }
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

export { drop }

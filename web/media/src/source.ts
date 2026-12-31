// A file on the device, opened without reading it whole.

import { Effect, type Scope } from "effect"
import { ALL_FORMATS, type EncodedPacket, EncodedPacketSink, Input, type InputVideoTrack } from "mediabunny"
import { type Footage, nameOf, stream } from "./bytes.ts"
import { colours } from "./colour.ts"
import { attempt, fail, MediaError } from "./errors.ts"
import { type SoundInfo, type Heard, soundOf } from "./heard.ts"
import { Original, settings } from "./copy.ts"
import { Jumper } from "./jumper.ts"
import { drop, Reader } from "./reader.ts"

export interface Facts {
  readonly name: string
  readonly bytes: number
  readonly container: string
  /** Seconds the last picture ends at. */
  readonly length: number
  /** Seconds it starts at. */
  readonly last: number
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
  /** Whether decoding can start at those keyframes. Chrome can't start at H.264 keyframes that others lean over ("open GOP"). Such a file still
   *  gives the right pictures, but a jump decodes everything from the last full keyframe, which can be far back. */
  readonly startable: boolean
  readonly sound: SoundInfo | null
}

export interface Source {
  readonly facts: Facts
  /** The picture on screen at `t` seconds after the first one, as in the native engine. Frames carry the same times. Close it with `drop`. A newer request can stop an older one through interruption. */
  readonly picture: (t: number) => Effect.Effect<VideoFrame, MediaError>
  /** Pictures in order from `from`, by a decoder of its own. */
  readonly play: (from: number, ahead?: number) => Playing
  /** Stereo samples from second `from` on, silent where the file has none. The joints between calls can't be heard. See `Heard.sound`. */
  readonly sound: (from: number, count: number, rate: number, speed?: number) => Promise<[Float32Array, Float32Array]>
  /** A decoder of its own on the same file. */
  readonly reader: (ahead: number) => Reader
  /** The same for single pictures, wherever they are. */
  readonly single: () => Reader | Jumper
  /** The last keyframe at or before `t`, with its time counted like all others. "marked" is what the file calls one, "time" the same without
   *  its data, and "real" one this browser's decoder can start at. */
  readonly key: (t: number, which: "marked" | "time" | "real") => Promise<EncodedPacket | null>
  readonly config: VideoDecoderConfig
  readonly codec: string | null
  /** What the decoder for single pictures went through. */
  readonly trouble: () => { readonly jumps: number; readonly refused: number; readonly lost: number }
  /** Its groups of pictures for an export that takes them over as they are. Only for upright H.264 in the usual colours. */
  readonly original: Original | undefined
  /** Bytes read from the file so far. */
  readonly read: () => number
}

export interface Playing {
  /** Decodes the first picture and starts to work ahead. */
  readonly first: () => Promise<VideoFrame>
  /** The next picture if it's ready, without waiting. `hurry` is the moment it should be at. */
  readonly take: (hurry?: number) => VideoFrame | undefined
  readonly next: (signal?: AbortSignal) => Promise<VideoFrame | undefined>
  readonly ended: () => boolean
  /** Whether it gave up, as when the file is gone. */
  readonly failed: () => boolean
  readonly close: () => void
}

/** How many decoded 4K pictures to keep ready while playing. Phones have fewer buffers and less memory. */
export const AHEAD = typeof navigator !== "undefined" && /Android|iPhone|iPad/.test(navigator.userAgent) ? 4 : 8

const facts = async (file: Footage, input: Input, v: InputVideoTrack, h: Heard | undefined): Promise<{ facts: Facts; config: VideoDecoderConfig; origin: number }> => {
  const said = await v.getDecoderConfig()
  if (!said) throw fail("codec", "This browser doesn't know how the pictures are compressed")
  const colorSpace = colours(await v.getCodec(), said, await v.getCodedHeight()), config = colorSpace ? { ...said, colorSpace } : said
  const sink = new EncodedPacketSink(v)
  const stats = await v.computePacketStats(120)
  const first = await sink.getFirstPacket({ metadataOnly: true })
  const second = first && await sink.getNextKeyPacket(first, { metadataOnly: true })
  const origin = await v.getFirstTimestamp()
  const last = await sink.getPacket(Infinity, { metadataOnly: true })
  let startable = true
  for (const part of [0.2, 0.4, 0.6, 0.8]) {
    const marked = last && await sink.getKeyPacket(last.timestamp * part)
    if (marked && await v.determinePacketType(marked) === "delta") startable = false
  }
  return {
    config, origin,
    facts: {
      name: nameOf(file), bytes: file.size,
      container: (await input.getFormat()).name,
      length: last ? last.timestamp + last.duration - origin : 0, last: last ? last.timestamp - origin : 0,
      width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), rotation: await v.getRotation(),
      fps: stats.averagePacketRate, codec: config.codec, startable, hdr: await v.hasHighDynamicRange(),
      playable: await v.canDecode(),
      keyframes: first && second ? second.timestamp - first.timestamp : Infinity,
      sound: h?.info ?? null
    }
  }
}

/** Reads the index and nothing else. The scope closes the file and its decoder. `small` is for a small copy, whose pictures can be had one by one. */
export const open = (file: Footage, small = false): Effect.Effect<Source, MediaError, Scope.Scope> => Effect.gen(function* () {
  let bytes = 0
  const blob = stream(file)
  blob.on("read", ({ start, end }) => { bytes += end - start })
  const input = yield* Effect.acquireRelease(
    Effect.sync(() => new Input({ source: blob, formats: ALL_FORMATS })),
    (i) => Effect.sync(() => i.dispose())
  )
  const v = yield* attempt("unreadable", () => input.getPrimaryVideoTrack())
  if (!v) return yield* fail("no picture track", "There's no video in this file")
  const a = yield* attempt("unreadable", () => input.getPrimaryAudioTrack())
  const h = a ? yield* attempt("unreadable", async () => soundOf(a, await v.getFirstTimestamp())) : undefined
  const known = yield* attempt("unreadable", () => facts(file, input, v, h))
  const codec = yield* attempt("unreadable", () => v.getCodec())
  const { origin } = known, reader = (ahead: number) => new Reader(v, codec, known.config, origin, ahead)
  const packets = new EncodedPacketSink(v)
  const single = () => small ? new Jumper(v, known.config, origin) : reader(1)
  const still = yield* Effect.acquireRelease(Effect.sync(single), (r) => Effect.sync(() => r.close()))
  const { facts: f, config } = known, d = config.description, avcc = d && (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer))
  const sets = codec === "avc" && avcc && f.rotation === 0 && !f.hdr ? settings(avcc) : undefined, c = config.colorSpace
  // High profile at most, so 8 bits and colours at half size. A file with several settings changes them on the way.
  const usual = sets?.sets.length === 1 && [66, 77, 88, 100].includes(sets.profile) && !c?.fullRange && c?.matrix === "bt709" && (!c.primaries || c.primaries === "bt709") && (!c.transfer || c.transfer === "bt709")
  const original = usual && avcc ? new Original(packets, origin, sets, avcc, f.width, f.height) : undefined
  return {
    original, read: () => bytes, trouble: () => still instanceof Reader ? { jumps: still.jumps, refused: still.refused, lost: still.lost } : { jumps: 0, refused: 0, lost: 0 }, facts: known.facts, config: known.config, codec, reader, single,
    key: async (t, which) => {
      const p = await packets.getKeyPacket(t + origin + 1e-4, which === "time" ? { metadataOnly: true } : { verifyKeyPackets: which === "real" })
      return p && p.clone({ timestamp: p.timestamp - origin })
    },
    play: (from, ahead = AHEAD) => {
      const r = reader(ahead)
      return { first: () => r.at(from), take: (hurry) => r.take(hurry), next: (signal) => r.next(signal), ended: () => r.ended, failed: () => r.failed, close: () => r.close() }
    },
    picture: (t) => attempt("decoder", (signal) => still.at(t, signal)),
    sound: (from, count, rate, speed) => h ? h.sound(from, count, rate, speed) : Promise.resolve([new Float32Array(count), new Float32Array(count)])
  }
})

export { drop }

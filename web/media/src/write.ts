// The export: pictures and sound in, a finished MP4 on disk out. It can stop at any moment and carry on later, also after the page was closed.

import { registerAacEncoder } from "@mediabunny/aac-encoder"
import { Effect } from "effect"
import { AudioSample, AudioSampleSource, canEncodeAudio, Mp4OutputFormat, NullTarget, Output } from "mediabunny"
import { attempt, fail, type MediaError } from "./errors.ts"
import { type Disk, Mp4 } from "./mp4.ts"
import { drop } from "./reader.ts"

export interface Film {
  /** Names the edit and its settings. Only the same one is carried on. */
  readonly print: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly frames: number
  /** Picture `n` of the finished video. The export closes it. */
  readonly picture: (n: number, signal: AbortSignal) => Promise<VideoFrame>
  /** Stereo samples from sample `first` on. */
  readonly sound?: (first: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>
}

export interface Options {
  readonly codec?: "avc" | "hevc" | "av1"
  readonly bitrate?: number
  /** Take over whole groups of untouched H.264 pictures as they were filmed. */
  readonly copy?: boolean
  readonly onProgress?: (p: Progress) => void
}

export interface Progress {
  readonly frame: number
  readonly bytes: number
  /** Milliseconds spent waiting for the picture and for the encoder. */
  readonly picture: number
  readonly encoder: number
}

export interface Written extends Progress { readonly resumedAt: number; readonly copied: number; readonly hardware: string }

const RATE = 48000
/** Seconds between keyframes, which is what a stop can lose. */
const PIECE = 2
/** Pictures the encoder may hold at once. In 4K each takes 12 to 33 MB. */
const WAITING = 6

const strings = { avc: ["avc1.640034", "avc1.640033", "avc1.4d0033", "avc1.42e033"], hevc: ["hvc1.1.6.L153.B0", "hvc1.1.6.L156.B0"], av1: ["av01.0.13M.08"] } as const

/** The first setting this browser takes, with the video chip when it can. */
export const pictureSettings = async (codec: "avc" | "hevc" | "av1", width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig | undefined> => {
  for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
    for (const c of strings[codec]) {
      const config: VideoEncoderConfig = {
        codec: c, width, height, framerate: fps, bitrate, hardwareAcceleration, latencyMode: "quality",
        ...(codec === "avc" ? { avc: { format: "avc" as const } } : codec === "hevc" ? { hevc: { format: "hevc" } } : {})
      }
      const said = await VideoEncoder.isConfigSupported(config).catch(() => undefined)
      if (said?.supported) return config
    }
  }
  return undefined
}

/** AAC through the browser, or through a small WebAssembly encoder where the browser has none (Linux and Firefox). */
let registered = false
const soundEncoder = async (onPacket: (data: Uint8Array, description: Uint8Array | undefined) => void) => {
  if (!registered && !await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 })) registerAacEncoder()
  registered = true
  const source = new AudioSampleSource({
    codec: "aac", bitrate: 192000,
    onEncodedPacket: (p, meta) => { const d = meta?.decoderConfig?.description; onPacket(p.data, d && (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer))) }
  })
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new NullTarget() })
  output.addAudioTrack(source)
  await output.start()
  let at = 0
  return {
    add: async (l: Float32Array, r: Float32Array) => {
      const data = new Float32Array(l.length * 2); data.set(l); data.set(r, l.length)
      const s = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: RATE, timestamp: at / RATE })
      at += l.length
      await source.add(s); s.close()
    },
    flush: () => output.finalize(),
    stop: () => output.cancel()
  }
}

/** How many samples late sound comes out after encoding and decoding, which differs from browser to browser. Found with a click. */
let measured: Promise<{ skip: number; description: number[] }> | undefined
const delay = () => measured ??= (async () => {
  const packets: Uint8Array[] = []
  let description: Uint8Array | undefined
  const e = await soundEncoder((p, d) => { packets.push(p.slice()); description ??= d?.slice() })
  const click = new Float32Array(16384); click[8192] = 0.9
  await e.add(click, click); await e.flush()
  if (!description) throw fail("encoder", "The sound encoder said nothing about its settings")
  let at = 0, best = 0, where = 8192
  const d = new AudioDecoder({
    output: (a) => {
      const x = new Float32Array(a.numberOfFrames); a.copyTo(x, { planeIndex: 0, format: "f32-planar" }); a.close()
      x.forEach((v, i) => { if (Math.abs(v) > best) { best = Math.abs(v); where = at + i } }); at += x.length
    }, error: () => {}
  })
  d.configure({ codec: "mp4a.40.2", sampleRate: RATE, numberOfChannels: 2, description })
  packets.forEach((data, i) => d.decode(new EncodedAudioChunk({ type: "key", timestamp: i * 21333, data })))
  await d.flush(); d.close()
  return { skip: Math.max(0, where - 8192), description: Array.from(description) }
})()

const EACH = 1024
/** How many packets an encoder needs before what it writes fits onto what another one wrote before a stop. */
const RUN_IN = 4

const run = async (film: Film, data: Disk, log: Disk, options: Options, signal: AbortSignal): Promise<Written> => {
  const codec = options.codec ?? "avc"
  const bitrate = options.bitrate ?? Math.round(film.width * film.height * film.fps * 0.08)
  const config = await pictureSettings(codec, film.width, film.height, film.fps, bitrate)
  if (!config) throw fail("encoder", `This browser can't write ${codec} at ${film.width} by ${film.height}`)
  const print = `${film.print} ${codec} ${bitrate}`
  const mp4 = Mp4.resume(data, log, print) ?? Mp4.start(data, log, { print, width: film.width, height: film.height, fps: film.fps, codec })
  const from = mp4.pictures
  let broken: unknown, picture = 0, waited = 0, stir = Promise.withResolvers<void>()
  const wake = () => { const s = stir; stir = Promise.withResolvers<void>(); s.resolve() }
  const guard = () => { signal.throwIfAborted(); if (broken !== undefined) throw broken }

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (broken !== undefined || signal.aborted) return
      try {
        const d = meta?.decoderConfig?.description
        if (d) {
          const now = Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer))
          if (!mp4.heads.picture) mp4.describe({ picture: now })
          else if (mp4.heads.picture.join() !== now.join()) throw fail("encoder", "The encoder works differently now, so this export has to start again")
        }
        const key = chunk.type === "key"
        if (key && mp4.pictures > from) mp4.save()
        const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes)
        mp4.picture(bytes, key, Math.round(chunk.timestamp / 1e6 * film.fps))
      } catch (e) { broken = e }
      wake()
    },
    error: (e) => { broken = e; wake() }
  })
  encoder.ondequeue = wake
  encoder.configure(config)

  // Sound is cut into packets of 1024 samples, counted from the start of the video. After a stop the encoder starts a few packets early.
  let sound: Awaited<ReturnType<typeof soundEncoder>> | undefined
  let fed = 0, ignore = 0, wanted = 0
  if (film.sound) {
    const { skip, description } = await delay()
    if (!mp4.heads.sound) mp4.describe({ sound: { rate: RATE, each: EACH, skip, description } })
    ignore = Math.min(mp4.sounds, RUN_IN)
    fed = (mp4.sounds - ignore) * EACH
    wanted = Math.ceil((film.frames / film.fps * RATE + skip) / EACH) * EACH
    sound = await soundEncoder((p) => {
      if (ignore > 0) { ignore--; return }
      if (broken !== undefined || mp4.sounds * EACH >= wanted) return
      try { mp4.sound(p) } catch (e) { broken = e }
    })
  }
  const feed = async (until: number) => {
    while (sound && fed < Math.min(wanted, until * RATE)) {
      const count = Math.min(RATE, wanted - fed)
      const [l, r] = await film.sound!(fed, count, RATE)
      await sound.add(l, r); fed += count
    }
  }

  const told = (frame: number): Progress => ({ frame, bytes: mp4.bytes, picture, encoder: waited })
  try {
    for (let n = from; n < film.frames; n++) {
      guard()
      if (n % film.fps === 0) await feed(n / film.fps + 1)
      let t = performance.now()
      const f = await film.picture(n, signal)
      picture += performance.now() - t
      try { guard(); encoder.encode(f, { keyFrame: n % (film.fps * PIECE) === 0 }) } finally { drop(f) }
      t = performance.now()
      // Chrome counts a picture as gone from the queue once its encoder has it, however many wait there: 5 GB of them in one test. So this
      // counts what came out. An encoder that wants to see more before it answers gets one more every half second.
      while (encoder.encodeQueueSize > 3 || n + 1 - mp4.pictures > WAITING) {
        const before = mp4.pictures
        await Promise.race([stir.promise, new Promise((r) => setTimeout(r, 500))]); guard()
        if (encoder.encodeQueueSize <= 3 && mp4.pictures === before && performance.now() - t > 500) break
      }
      waited += performance.now() - t
      if (n % film.fps === 0) options.onProgress?.(told(n))
    }
    await encoder.flush(); guard()
    await feed(Infinity); await sound?.flush(); guard()
    if (mp4.pictures !== film.frames) throw fail("encoder", `The encoder gave back ${mp4.pictures} of ${film.frames} pictures`)
    mp4.finish()
    return { ...told(film.frames), resumedAt: from, copied: 0, hardware: config.hardwareAcceleration ?? "" }
  } catch (e) {
    // What's complete stays on disk for the next time.
    try { mp4.save() } catch { /* the disk is full; the last save still counts */ }
    data.close(); log.close()
    await Promise.race([sound?.stop().catch(() => {}), new Promise((r) => setTimeout(r, 2000))])
    throw e
  } finally {
    if (encoder.state !== "closed") encoder.close()
  }
}

/** `data` and `log` are sync access handles of two files in the page's own storage. Both are closed at the end. */
export const write = (film: Film, data: Disk, log: Disk, options: Options = {}): Effect.Effect<Written, MediaError> =>
  attempt("encoder", (signal) => run(film, data, log, options, signal))

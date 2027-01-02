// The export: pictures and sound in, a finished MP4 on disk out. It can stop at any moment and carry on later, also after the page was closed.

import { registerAacEncoder } from "@mediabunny/aac-encoder"
import { Effect } from "effect"
import { AudioSample, AudioSampleSource, canEncodeAudio, Mp4OutputFormat, NullTarget, Output } from "mediabunny"
import { fail, type MediaError, told } from "./errors.ts"
import { type Disk, Mp4 } from "./mp4.ts"
import { type Piece, together } from "./copy.ts"
import { adopt, drop, type Reader } from "./reader.ts"
import type { Source } from "./source.ts"

/** What an encoder says of its pictures holds their colours too. One that gets a picture of the footage and then a drawn one says it again with another curve for
 *  the brightness, Rec. 709 as 1 and then sRGB as 13, and nothing else differs. Both go into one file, which is Rec. 709. This gives back the settings that say so,
 *  or nothing when it's really another encoder. */
export const sameEncoder = (a: Uint8Array, b: Uint8Array): Uint8Array | undefined => {
  if (a.length !== b.length) return undefined
  const at = a.findIndex((x, i) => x !== b[i]); if (at < 0) return a
  // The number has 8 bits that can begin anywhere, so it's looked for in the four bytes around the first one that differs.
  const near = (x: Uint8Array) => ((x[at - 1] ?? 0) << 24 | x[at]! << 16 | (x[at + 1] ?? 0) << 8 | (x[at + 2] ?? 0)) >>> 0, apart = (near(a) ^ near(b)) >>> 0, low = 31 - Math.clz32(apart & -apart) - 2
  if (low < 0 || apart !== 12 * 2 ** low || a.some((x, i) => i > at + 2 && x !== b[i])) return undefined
  const curve = (x: Uint8Array) => near(x) >>> low & 255, [p, q] = [curve(a), curve(b)]; return p === 1 && q === 13 ? a : p === 13 && q === 1 ? b : undefined
}

export interface Film {
  /** Names the edit and its settings. Only the same one is carried on. */
  readonly print: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly frames: number
  /** Picture `n` of the finished video. The export closes it. */
  readonly picture: (n: number, signal: AbortSignal) => Promise<VideoFrame>
  /** The file and second that frame `n` shows, when it's that whole picture and nothing else. With it, untouched stretches are copied as they were
   *  filmed, which takes hardly any time and loses nothing. What can't be copied goes to the encoder straight from the decoder. */
  readonly original?: (n: number) => { readonly source: Source; readonly t: number } | undefined
  /** Stereo samples from sample `first` on. */
  readonly sound?: (first: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>
}

export interface Options {
  readonly codec?: "avc" | "hevc" | "av1"
  readonly bitrate?: number
  readonly onProgress?: (p: Progress) => void
}

export interface Progress {
  readonly frame: number
  readonly bytes: number
  /** Milliseconds spent waiting for the picture and for the encoder. */
  readonly picture: number
  readonly encoder: number
}

export interface Written extends Progress { readonly resumedAt: number; readonly copied: number; /** The colours the encoder says it wrote. */ readonly colours: VideoColorSpaceInit | undefined; readonly hardware: string }

export const RATE = 48000
/** Seconds between keyframes, which is what a stop can lose. */
export const PIECE = 2
/** Pictures the encoder may hold at once. In 4K each takes 12 to 33 MB. */
export const WAITING = 6

export type Codec = "avc" | "hevc" | "av1" | "vp9" | "vp8"
const strings = { avc: ["avc1.640034", "avc1.640033", "avc1.4d0033", "avc1.42e033"], hevc: ["hvc1.1.6.L153.B0", "hvc1.1.6.L156.B0"], av1: ["av01.0.13M.08"], vp9: ["vp09.00.51.08", "vp09.00.41.08"], vp8: ["vp8"] } as const

/** The first setting this browser takes, with the video chip when it can. */
export const pictureSettings = async (codec: Codec, width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig | undefined> => {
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
let registered: Promise<void> | undefined
/** Has to be over before Mediabunny is asked for AAC, wherever that is. */
export const readyForAac = () => registered ??= canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }).then((can) => { if (!can) registerAacEncoder() })
export const soundEncoder = async (onPacket: (data: Uint8Array, description: Uint8Array | undefined) => void, bitrate = 192000) => {
  await readyForAac()
  const source = new AudioSampleSource({
    codec: "aac", bitrate,
    onEncodedPacket: (p, meta) => { const d = meta?.decoderConfig?.description; onPacket(p.data, d && (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer))) }
  })
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new NullTarget() })
  output.addAudioTrack(source)
  await output.start()
  let at = 0
  return {
    add: async (l: Float32Array, r: Float32Array) => {
      const data = new Float32Array(l.length * 2)
      // Tiny or non-finite samples can stall libavcodec's WASM AAC encoder.
      for (let i = 0; i < l.length; i++) {
        const a = l[i]!, b = r[i]!
        data[i] = Number.isFinite(a) && Math.abs(a) >= 1e-6 ? Math.max(-1, Math.min(1, a)) : 0
        data[l.length + i] = Number.isFinite(b) && Math.abs(b) >= 1e-6 ? Math.max(-1, Math.min(1, b)) : 0
      }
      const s = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: RATE, timestamp: at / RATE })
      at += l.length
      await source.add(s); s.close()
    },
    flush: () => output.finalize(),
    stop: () => output.cancel()
  }
}

/** How many kinds of footage one video can hold as they were filmed. H.264 has numbers for 32 settings, and the encoder's own take some. */
export const KINDS = 16
/** How many samples late sound comes out after encoding and decoding, which differs from browser to browser. Found with a click. */
const measured = new Map<number, Promise<{ skip: number; description: number[] }>>()
export const delay = (bitrate = 192000) => { let m = measured.get(bitrate); if (!m) measured.set(bitrate, m = measure(bitrate)); return m }
const measure = async (bitrate: number) => {
  const packets: Uint8Array[] = []
  let description: Uint8Array | undefined
  const e = await soundEncoder((p, d) => { packets.push(p.slice()); description ??= d?.slice() }, bitrate)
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
}

export const EACH = 1024
/** How many packets an encoder needs before what it writes fits onto what another one wrote before a stop. */
export const RUN_IN = 4

const run = async (film: Film, data: Disk, log: Disk, options: Options, signal: AbortSignal): Promise<Written> => {
  let mp4: Mp4 | undefined, encoder: VideoEncoder | undefined, sound: Awaited<ReturnType<typeof soundEncoder>> | undefined
  let direct: { source: Source; reader: Reader } | undefined, finished = false
  let broken: unknown, picture = 0, waited = 0, stir = Promise.withResolvers<void>()
  const wake = () => { const s = stir; stir = Promise.withResolvers<void>(); s.resolve() }
  const guard = () => { signal.throwIfAborted(); if (broken !== undefined) throw broken }
  signal.addEventListener("abort", wake, { once: true })
  try {
    guard()
    const codec = options.codec ?? "avc"
    const bitrate = options.bitrate ?? Math.round(film.width * film.height * film.fps * 0.08)
    const config = await pictureSettings(codec, film.width, film.height, film.fps, bitrate)
    guard()
    if (!config) throw fail("size", `This browser can't write ${codec} at ${film.width} by ${film.height}`)
    const print = `${film.print} ${codec} ${bitrate}`
    const out = mp4 = Mp4.resume(data, log, print) ?? Mp4.start(data, log, { print, width: film.width, height: film.height, fps: film.fps, codec })
    const from = out.pictures
    let said: VideoColorSpaceInit | undefined

    let own = out.heads.own && Uint8Array.from(out.heads.own), copied = 0
    const kinds: Uint8Array[] = (out.heads.kinds ?? []).map((k) => Uint8Array.from(k))
    const settle = () => out.describe({ ...(own ? { own: Array.from(own) } : {}), kinds: kinds.map((k) => Array.from(k)), picture: Array.from(together(own, kinds)) })
    /** Which footage a stretch is of, as a number for its settings. Undefined when there are too many. */
    const kindOf = (avcc: Uint8Array) => {
      let k = kinds.findIndex((x) => x.length === avcc.length && x.every((b, i) => b === avcc[i]))
      if (k < 0 && kinds.length < KINDS) { k = kinds.push(avcc) - 1; settle() }
      return k < 0 ? undefined : k
    }
    const pieces = new Map<number, Piece>()
    let looked = from
    /** Looks some twenty seconds ahead for stretches that can be copied. */
    const pieceAt = async (n: number): Promise<Piece | undefined> => {
      const at = codec === "avc" ? film.original?.(n) : undefined
      if (at && n >= looked) {
        const o = at.source.original, t: number[] = [], most = Math.min(film.frames, n + film.fps * 20)
        looked = n
        for (; looked < most; looked++) { const x = film.original!(looked); if (!x || x.source !== at.source || looked > n && x.t < t.at(-1)!) break; t.push(x.t) }
        if (o && o.width === film.width && o.height === film.height) for (const p of await o.pieces(t, n, signal)) pieces.set(p.first, p)
        // The last group may only be cut off by the end of the look, so the next one starts there.
        if (looked === most && most < film.frames) { const end = Math.max(n + 1, ...[...pieces.values()].map((p) => p.first + p.count)); looked = Math.min(looked, Math.max(end, looked - film.fps * 10)) }
      }
      const p = pieces.get(n); pieces.delete(n)
      return p
    }
    /** An untouched picture that has to be encoded, without drawing it first. */
    const straight = async (n: number): Promise<VideoFrame | undefined> => {
      const x = film.original?.(n)
      if (!x || x.source.facts.width !== film.width || x.source.facts.height !== film.height || x.source.facts.rotation || !x.source.original) return undefined
      if (direct?.source !== x.source) { direct?.reader.close(); direct = { source: x.source, reader: x.source.reader(4) } }
      const f = await direct.reader.at(x.t, signal)
      try { return adopt(new VideoFrame(f, { timestamp: Math.round(n / film.fps * 1e6), duration: Math.round(1e6 / film.fps) })) } finally { drop(f) }
    }

    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (broken !== undefined || signal.aborted) return
        try {
          const d = meta?.decoderConfig?.description
          if (d) said = meta?.decoderConfig?.colorSpace
          if (d) {
            const now = Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer))
            const had = out.heads.own && Uint8Array.from(out.heads.own), fits = had ? sameEncoder(had, Uint8Array.from(now)) : Uint8Array.from(now)
            if (!fits) throw fail("encoder", "The encoder works differently now, so this export has to start again")
            if (fits !== had) { own = Uint8Array.from(fits); settle() }
          }
          const key = chunk.type === "key"
          if (key && out.pictures > from) out.save()
          const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes)
          out.picture(bytes, key, Math.round(chunk.timestamp / 1e6 * film.fps))
        } catch (e) { broken = e }
        wake()
      },
      error: (e) => { broken = e; wake() }
    })
    encoder.ondequeue = wake
    encoder.configure(config)

    // Sound is cut into packets of 1024 samples, counted from the start of the video. After a stop the encoder starts a few packets early.
    let fed = 0, ignore = 0, wanted = 0
    if (film.sound) {
      const { skip, description } = await delay()
      guard()
      if (!out.heads.sound) out.describe({ sound: { rate: RATE, each: EACH, skip, description } })
      ignore = Math.min(out.sounds, RUN_IN)
      fed = (out.sounds - ignore) * EACH
      wanted = Math.ceil((film.frames / film.fps * RATE + skip) / EACH) * EACH
      sound = await soundEncoder((p) => {
        if (ignore > 0) { ignore--; return }
        if (broken !== undefined || signal.aborted || out.sounds * EACH >= wanted) return
        try { out.sound(p) } catch (e) { broken = e }
      })
    }
    const feed = async (until: number) => {
      while (sound && fed < Math.min(wanted, until * RATE)) {
        guard()
        const count = Math.min(RATE, wanted - fed)
        const [l, r] = await film.sound!(fed, count, RATE)
        guard()
        await sound.add(l, r); fed += count
      }
    }

    const told = (frame: number): Progress => ({ frame, bytes: out.bytes, picture, encoder: waited })
    for (let n = from, fresh = true, tell = 0; n < film.frames; n++) {
      guard()
      const piece = await pieceAt(n), kind = piece && kindOf(piece.from.avcc)
      if (piece && kind !== undefined) {
        // Everything before has to be in the file first.
        if (!fresh) { await encoder.flush(); guard() }
        for await (const p of piece.from.packets(piece, kind)) {
          guard()
          if (p.key && out.pictures > from) out.save()
          out.picture(p.data, p.key, p.shown); copied++
          if (copied % film.fps === 0) { await feed(out.pictures / film.fps + 1); options.onProgress?.(told(out.pictures)) }
        }
        n += piece.count - 1; fresh = true
        continue
      }
      if (n >= tell) { await feed(n / film.fps + 1); tell = n + film.fps }
      let t = performance.now()
      const f = await straight(n) ?? await film.picture(n, signal)
      picture += performance.now() - t
      try { guard(); encoder.encode(f, { keyFrame: fresh || n % (film.fps * PIECE) === 0 }) } finally { drop(f) }
      fresh = false
      t = performance.now()
      // Chrome counts a picture as gone from the queue once its encoder has it, however many wait there: 5 GB of them in one test. So this
      // counts what came out. An encoder that wants to see more before it answers gets one more every half second.
      while (encoder.encodeQueueSize > 3 || n + 1 - out.pictures > WAITING) {
        const before = out.pictures
        await Promise.race([stir.promise, new Promise((r) => setTimeout(r, 500))]); guard()
        if (encoder.encodeQueueSize <= 3 && out.pictures === before && performance.now() - t > 500) break
      }
      waited += performance.now() - t
      if (n % film.fps === 0) options.onProgress?.(told(n))
    }
    await encoder.flush(); guard()
    await feed(Infinity); await sound?.flush(); guard()
    if (out.pictures !== film.frames) throw fail("encoder", `The encoder gave back ${out.pictures} of ${film.frames} pictures`)
    out.finish()
    finished = true
    return { ...told(film.frames), resumedAt: from, copied, colours: said, hardware: config.hardwareAcceleration ?? "" }
  } catch (e) {
    // What's complete stays on disk for the next time.
    if (mp4 && !finished) { try { mp4.save() } catch { /* the disk is full; the last save still counts */ } }
    if (!finished) { try { data.close() } catch {} try { log.close() } catch {} }
    await Promise.race([sound?.stop().catch(() => {}), new Promise((r) => setTimeout(r, 2000))])
    throw e
  } finally {
    signal.removeEventListener("abort", wake)
    if (encoder && encoder.state !== "closed") encoder.close()
    direct?.reader.close()
  }
}

/** `data` and `log` are sync access handles of two files in the page's own storage. Both are closed before this finishes, also when interrupted. */
export const write = (film: Film, data: Disk, log: Disk, options: Options = {}): Effect.Effect<Written, MediaError> =>
  Effect.callback((resume, signal) => {
    const done = run(film, data, log, options, signal).then(
      (value) => resume(Effect.succeed(value)),
      (error) => resume(Effect.fail(told(error, "encoder")))
    )
    return Effect.promise(() => done)
  })

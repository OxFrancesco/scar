// The export by several hands. The film is cut into stretches, and each lane decodes, draws and encodes one of them by itself, in a worker of its own, while
// this joins what comes back in the right order and lays the sound beside it. What can be copied is copied, as in `write.ts`. An MP4 can stop at any moment and
// go on later. WebM and Matroska are written in one go.

import { Effect } from "effect"
import { AudioSample, AudioSampleSource, canEncodeAudio, EncodedPacket, EncodedVideoPacketSource, FlacOutputFormat, MkvOutputFormat, MovOutputFormat, Mp4OutputFormat, OggOutputFormat, Output, type OutputFormat, StreamTarget, type StreamTargetChunk, WavOutputFormat, WebMOutputFormat } from "mediabunny"
import { type Piece, together } from "./copy.ts"
import { fail, type MediaError, told } from "./errors.ts"
import { type Disk, Mp4, put } from "./mp4.ts"
import { drop } from "./reader.ts"
import type { Source } from "./source.ts"
import { type Codec, delay, EACH, KINDS, PIECE, RATE, readyForAac, RUN_IN, sameEncoder, soundEncoder, WAITING } from "./write.ts"

/** What a browser throws here comes from its encoders and decoders. Anything else is a mistake of ours. */
const known = (e: unknown) => told(e, e instanceof DOMException ? "encoder" : "broken")

/** One compressed picture. `shown` is its frame in the finished video. */
export interface Packet { readonly data: Uint8Array; readonly key: boolean; readonly shown: number }
/** What a lane gives back, a couple of seconds at a time. `about` is what the encoder says of its pictures, with the first ones. */
export interface Made { readonly packets: ReadonlyArray<Packet>; readonly about?: VideoDecoderConfig | undefined }
export type Container = "mp4" | "mov" | "webm" | "mkv"
export interface Reel {
  /** Names the edit and its settings. Only the same one is carried on. */
  readonly print: string
  readonly container: Container
  readonly codec: Codec
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly frames: number
  /** How many can work at once, and how many pictures a stretch has at most. */
  readonly lanes: number
  readonly make: (lane: number, first: number, count: number, on: (m: Made) => void, signal: AbortSignal) => Promise<void>
  readonly original?: ((n: number) => { readonly source: Source; readonly t: number } | undefined) | undefined
  readonly sound?: ((first: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>) | undefined
  readonly soundBits: number
}
export interface Reeled { readonly bytes: number; readonly copied: number; readonly resumedAt: number }

/** Encodes pictures `first` to `first + count` in order. An encoder is kept from one stretch to the next. */
export class Hand {
  #encoder: VideoEncoder | undefined; #wake = Promise.withResolvers<void>(); #broken: unknown; #out: Packet[] = []; #about: VideoDecoderConfig | undefined; #came = 0; #fps = 30; #on: (m: Made) => void = () => {}
  constructor(private readonly config: VideoEncoderConfig) {}
  #stir() { const w = this.#wake; this.#wake = Promise.withResolvers<void>(); w.resolve() }
  #send() { if (this.#out.length) this.#on({ packets: this.#out, about: this.#about }); this.#out = [] }
  #open(): VideoEncoder {
    if (this.#encoder?.state === "configured") return this.#encoder
    const e = new VideoEncoder({
      output: (c, meta) => { if (meta?.decoderConfig) this.#about = meta.decoderConfig; if (c.type === "key") this.#send(); const data = new Uint8Array(c.byteLength); c.copyTo(data); this.#out.push({ data, key: c.type === "key", shown: Math.round(c.timestamp / 1e6 * this.#fps) }); this.#came++; this.#stir() },
      error: (x) => { this.#broken = x; this.#stir() },
    }); e.ondequeue = () => this.#stir(); e.configure(this.config); return this.#encoder = e
  }
  async run(first: number, count: number, fps: number, picture: (n: number, signal: AbortSignal) => Promise<VideoFrame>, on: (m: Made) => void, signal: AbortSignal) {
    this.#broken = undefined; this.#came = 0; this.#out = []; this.#fps = fps; this.#on = on; const stop = () => this.#stir(), guard = () => { signal.throwIfAborted(); if (this.#broken !== undefined) throw this.#broken }; signal.addEventListener("abort", stop, { once: true })
    try {
      const e = this.#open()
      // The next picture is decoded and drawn while the encoder still has the ones before.
      let next = picture(first, signal); next.catch(() => {})
      for (let i = 0; i < count; i++) {
        const f = await next; if (i + 1 < count) { next = picture(first + i + 1, signal); next.catch(() => {}) }
        try { guard(); e.encode(f, { keyFrame: i % (fps * PIECE) === 0 }) } catch (x) { if (i + 1 < count) void next.then(drop, () => {}); throw x } finally { drop(f) }
        const t = performance.now()
        while (e.encodeQueueSize > 3 || i + 1 - this.#came > WAITING) { const before = this.#came; await Promise.race([this.#wake.promise, new Promise((r) => setTimeout(r, 500))]); if (signal.aborted || this.#broken !== undefined) { if (i + 1 < count) void next.then(drop, () => {}); guard() } if (e.encodeQueueSize <= 3 && this.#came === before && performance.now() - t > 500) break }
      }
      await e.flush(); guard(); this.#send(); if (this.#came !== count) throw fail("encoder", `The encoder gave back ${this.#came} of ${count} pictures`)
    } catch (x) { this.close(); throw known(x) } finally { signal.removeEventListener("abort", stop) }
  }
  close() { if (this.#encoder && this.#encoder.state !== "closed") this.#encoder.close(); this.#encoder = undefined }
}

type Task = { readonly copy: Piece } | { readonly first: number; readonly count: number; readonly parts: Made[]; over: boolean; error: unknown }
/** Goes through the film from picture `from`, several stretches at once, and hands everything to `write` in order. `takes` says whether a kind of footage can
 *  still be copied, by its settings. What can't is encoded. */
const reel = async (film: Reel, from: number, takes: (avcc: Uint8Array) => boolean, write: (p: ReadonlyArray<Packet>, about: VideoDecoderConfig | undefined, copied: Piece | undefined) => Promise<void> | void, on: (made: number) => void, signal: AbortSignal) => {
  const over = new AbortController(), stop = () => over.abort(signal.reason), free = Array.from({ length: Math.max(1, film.lanes) }, (_, i) => i), all: Task[] = []; let wake = Promise.withResolvers<void>(), done = from, ahead = 0
  const stir = () => { const w = wake; wake = Promise.withResolvers<void>(); w.resolve() }; signal.addEventListener("abort", stop, { once: true }); if (signal.aborted) stop()
  // Long stretches spare a lane from looking for its place in the footage again and again, and short films are still shared by all.
  const most = film.fps * PIECE * Math.min(5, Math.max(1, Math.ceil((film.frames - from) / (film.fps * PIECE) / (film.lanes * 2))))
  const pieces = new Map<number, Piece>(); let looked = from, n = from
  /** Looks some twenty seconds ahead for groups that can be copied. */
  const pieceAt = async (n: number): Promise<Piece | undefined> => {
    const at = film.original?.(n)
    if (at && n >= looked) {
      const o = at.source.original, t: number[] = [], end = Math.min(film.frames, n + film.fps * 20); looked = n
      for (; looked < end; looked++) { const x = film.original!(looked); if (!x || x.source !== at.source || looked > n && x.t < t.at(-1)!) break; t.push(x.t) }
      if (o && o.width === film.width && o.height === film.height) { const all = await o.pieces(t, n, over.signal); if (all.length && takes(o.avcc)) for (const p of all) pieces.set(p.first, p) }
      if (looked === end && end < film.frames) { const e = Math.max(n + 1, ...[...pieces.values()].map((p) => p.first + p.count)); looked = Math.min(looked, Math.max(e, looked - film.fps * 10)) }
    }
    const p = pieces.get(n); if (p) pieces.delete(n); return p
  }
  const plan = async (): Promise<Task | undefined> => {
    if (n >= film.frames) return undefined
    const p = await pieceAt(n); if (p) { n += p.count; return { copy: p } }
    const first = n; n++; while (n < film.frames && n - first < most) { const q = await pieceAt(n); if (q) { pieces.set(n, q); break } n++ }
    return { first, count: n - first, parts: [], over: false, error: undefined }
  }
  const start = (t: Extract<Task, { first: number }>) => { const lane = free.shift()!; film.make(lane, t.first, t.count, (m) => { t.parts.push(m); ahead += m.packets.length; on(done + ahead); stir() }, over.signal).catch((e) => { t.error = e ?? new Error("stopped") }).finally(() => { t.over = true; free.push(lane); stir() }) }
  const waiting: Array<Extract<Task, { first: number }>> = []; let last = false
  try {
    for (;;) {
      signal.throwIfAborted()
      while (!last && all.length < film.lanes * 2) { const t = await plan(); if (!t) { last = true; break } all.push(t); if (!("copy" in t)) waiting.push(t); while (free.length && waiting.length) start(waiting.shift()!) }
      while (free.length && waiting.length) start(waiting.shift()!)
      const t = all[0]; if (!t) return
      if ("copy" in t) { all.shift(); await write([], undefined, t.copy); done += t.copy.count; on(done + ahead); continue }
      const m = t.parts.shift(); if (m) { ahead -= m.packets.length; done += m.packets.length; await write(m.packets, m.about, undefined); on(done + ahead); continue }
      if (t.error !== undefined) throw t.error; if (t.over) { all.shift(); continue }
      await wake.promise
    }
  } finally { over.abort(new DOMException("Stopped", "AbortError")); signal.removeEventListener("abort", stop); for (let i = 0; i < 100 && free.length < film.lanes; i++) await Promise.race([wake.promise, new Promise((r) => setTimeout(r, 50))]) }
}

/** Says how far it is: from 0 to 1, and the bytes written. */
type Tell = (part: number, bytes: number) => void
const bytesOf = (d: AllowSharedBufferSource) => ArrayBuffer.isView(d) ? new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer)

/** What was written by another encoder doesn't fit, as when the browser was updated between a stop and going on. */
class Changed extends Error {}
/** Goes on with what's there. When that came from another encoder, it starts over once, by itself. */
const toMp4 = async (film: Reel, data: Disk, log: Disk, tell: Tell, signal: AbortSignal): Promise<Reeled> => {
  try { return await mp4Of(film, data, log, tell, signal) } catch (e) { if (!(e instanceof Changed)) throw e }
  try { return await mp4Of(film, data, log, tell, signal) } catch (e) {
    if (!(e instanceof Changed)) throw e
    try { data.close() } catch {} try { log.close() } catch {} throw fail("encoder", e.message)
  }
}
const mp4Of = async (film: Reel, data: Disk, log: Disk, tell: Tell, signal: AbortSignal): Promise<Reeled> => {
  let changed = false; const other = () => { changed = true; return new Changed("The encoder works differently now, so this export has to start again") }
  let mp4: Mp4 | undefined, sound: Awaited<ReturnType<typeof soundEncoder>> | undefined, finished = false
  const codec = film.codec as "avc" | "hevc" | "av1"
  try {
    const out = mp4 = Mp4.resume(data, log, film.print) ?? Mp4.start(data, log, { print: film.print, width: film.width, height: film.height, fps: film.fps, codec }), from = out.pictures
    let own: Uint8Array | undefined = out.heads.own && Uint8Array.from(out.heads.own), copied = 0; const kinds: Uint8Array[] = (out.heads.kinds ?? []).map((k) => Uint8Array.from(k)), settle = () => out.describe({ ...(own ? { own: Array.from(own) } : {}), kinds: kinds.map((k) => Array.from(k)), picture: Array.from(codec === "avc" ? together(own, kinds) : own ?? []) })
    let fed = 0, ignore = 0, wanted = 0, broken: unknown
    if (film.sound) {
      const { skip, description } = await delay(film.soundBits); const had = out.heads.sound; if (!had) out.describe({ sound: { rate: RATE, each: EACH, skip, description } }); else if (had.skip !== skip || had.description.join() !== description.join()) throw other()
      ignore = Math.min(out.sounds, RUN_IN); fed = (out.sounds - ignore) * EACH; wanted = Math.ceil((film.frames / film.fps * RATE + skip) / EACH) * EACH
      sound = await soundEncoder((p) => { if (ignore > 0) { ignore--; return } if (broken !== undefined || signal.aborted || out.sounds * EACH >= wanted) return; try { out.sound(p) } catch (e) { broken = e } }, film.soundBits)
    }
    /** Lays the sound beside the pictures, a second ahead of them. */
    const feed = async (until: number) => { while (sound && fed < Math.min(wanted, until * RATE)) { signal.throwIfAborted(); if (broken !== undefined) throw broken; const count = Math.min(RATE, wanted - fed), [l, r] = await film.sound!(fed, count, RATE); signal.throwIfAborted(); await sound.add(l, r); fed += count } }
    const kindOf = (avcc: Uint8Array) => kinds.findIndex((x) => x.length === avcc.length && x.every((b, i) => b === avcc[i]))
    await reel(film, from, (avcc) => { if (kindOf(avcc) >= 0) return true; if (kinds.length >= KINDS) return false; kinds.push(avcc); settle(); return true }, async (packets, about, piece) => {
      if (piece) {
        const k = kindOf(piece.from.avcc)
        for await (const p of piece.from.packets(piece, k)) { signal.throwIfAborted(); if (p.key && out.pictures > from) out.save(); out.picture(p.data, p.key, p.shown); copied++; if (copied % film.fps === 0) await feed(out.pictures / film.fps + 1) }
        return
      }
      const d = about?.description && bytesOf(about.description)
      if (d) { const fits = own ? sameEncoder(own, d) : Uint8Array.from(d); if (!fits) throw other(); if (fits !== own) { own = Uint8Array.from(fits); settle() } }
      for (const p of packets) { if (p.key && out.pictures > from) out.save(); out.picture(p.data, p.key, p.shown) }
      await feed(out.pictures / film.fps + 1)
    }, (n) => tell(n / film.frames, out.bytes), signal)
    await feed(Infinity); await sound?.flush(); signal.throwIfAborted(); if (broken !== undefined) throw broken
    if (out.pictures !== film.frames) throw fail("encoder", `There are ${out.pictures} of ${film.frames} pictures`)
    out.finish(); finished = true; return { bytes: out.bytes, copied, resumedAt: from }
  } finally {
    // What's complete stays on disk for the next time.
    if (mp4 && !finished && !changed) { try { mp4.save() } catch { /* the disk is full; the last save still counts */ } }
    // Without its log a file is begun anew, now and also the next time.
    if (changed) { log.truncate(0); log.flush() } else if (!finished) { try { data.close() } catch {} try { log.close() } catch {} }
    if (!finished) { await Promise.race([sound?.stop().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]) }
  }
}

/** A finished file as Mediabunny writes it, straight into the page's own storage. */
const onto = (data: Disk) => { let bytes = 0; data.truncate(0); return { get bytes() { return bytes }, target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write(c) { put(data, c.data, c.position); bytes = Math.max(bytes, c.position + c.data.byteLength) } }), { chunked: true }) } }
const NAMES = { avc: "avc", hevc: "hevc", av1: "av1", vp9: "vp9", vp8: "vp8" } as const
const toOther = async (film: Reel, data: Disk, tell: Tell, signal: AbortSignal): Promise<Reeled> => {
  const to = onto(data), format: OutputFormat = film.container === "webm" ? new WebMOutputFormat() : film.container === "mov" ? new MovOutputFormat({ fastStart: false }) : new MkvOutputFormat(), output = new Output({ format, target: to.target }), pictures = new EncodedVideoPacketSource(NAMES[film.codec])
  if (film.sound && film.container === "mov") await readyForAac()
  const voice = film.sound && new AudioSampleSource({ codec: film.container === "mov" ? "aac" : "opus", bitrate: film.soundBits }); let copied = 0, at = 0, fed = 0, about: VideoDecoderConfig | undefined
  output.addVideoTrack(pictures, { frameRate: film.fps }); if (voice) output.addAudioTrack(voice); await output.start()
  const total = Math.round(film.frames / film.fps * RATE), feed = async (until: number) => { while (voice && fed < Math.min(total, until * RATE)) { signal.throwIfAborted(); const count = Math.min(RATE, total - fed), [l, r] = await film.sound!(fed, count, RATE), s = sampleOf(l, r, fed); await voice.add(s); s.close(); fed += count } }
  try {
    await reel({ ...film, original: undefined }, 0, () => false, async (packets, a) => {
      for (const p of packets) { await pictures.add(new EncodedPacket(p.data, p.key ? "key" : "delta", p.shown / film.fps, 1 / film.fps), about || !a ? undefined : { decoderConfig: about = { ...a, codedWidth: film.width, codedHeight: film.height } }); at++ }
      await feed(at / film.fps + 1)
    }, (n) => tell(n / film.frames, to.bytes), signal)
    await feed(Infinity); signal.throwIfAborted(); await output.finalize(); data.flush(); return { bytes: data.getSize(), copied, resumedAt: 0 }
  } catch (e) { await ended(output); throw e } finally { try { data.close() } catch {} }
}
/** What Mediabunny still waits for when something went wrong may never come. */
const ended = (o: Output) => Promise.race([o.cancel().catch(() => {}), new Promise((r) => setTimeout(r, 1000))])
const sampleOf = (l: Float32Array, r: Float32Array, at: number) => { const d = new Float32Array(l.length * 2); for (let i = 0; i < l.length; i++) { const a = l[i]!, b = r[i]!; d[i] = Math.abs(a) >= 1e-6 ? Math.max(-1, Math.min(1, a)) : 0; d[l.length + i] = Math.abs(b) >= 1e-6 ? Math.max(-1, Math.min(1, b)) : 0 } return new AudioSample({ data: d, format: "f32-planar", numberOfChannels: 2, sampleRate: RATE, timestamp: at / RATE }) }

export type SoundKind = "wav" | "m4a" | "ogg" | "flac"
const SOUNDS = { wav: "pcm-s16", m4a: "aac", ogg: "opus", flac: "flac" } as const
/** Which of these this browser can write. AAC has an encoder that comes along. */
export const soundKinds = async (): Promise<ReadonlyArray<SoundKind>> => { const all: SoundKind[] = ["wav", "m4a"]; for (const k of ["ogg", "flac"] as const) if (await canEncodeAudio(SOUNDS[k], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }).catch(() => false)) all.push(k); return all }
const toSound = async (kind: SoundKind, seconds: number, bits: number, sound: NonNullable<Reel["sound"]>, data: Disk, tell: Tell, signal: AbortSignal): Promise<Reeled> => {
  if (kind === "m4a") await delay(bits)
  const to = onto(data), format = kind === "wav" ? new WavOutputFormat() : kind === "m4a" ? new Mp4OutputFormat({ fastStart: false }) : kind === "ogg" ? new OggOutputFormat() : new FlacOutputFormat(), output = new Output({ format, target: to.target }), source = new AudioSampleSource({ codec: SOUNDS[kind], ...(kind === "m4a" || kind === "ogg" ? { bitrate: bits } : {}) }), total = Math.round(seconds * RATE)
  output.addAudioTrack(source); await output.start()
  try {
    for (let at = 0; at < total; at += RATE) { signal.throwIfAborted(); const count = Math.min(RATE, total - at), [l, r] = await sound(at, count, RATE), s = sampleOf(l, r, at); await source.add(s); s.close(); tell((at + count) / total, to.bytes) }
    signal.throwIfAborted(); await output.finalize(); data.flush(); return { bytes: data.getSize(), copied: 0, resumedAt: 0 }
  } catch (e) { await ended(output); throw e } finally { try { data.close() } catch {} }
}

const asked = (run: (signal: AbortSignal) => Promise<Reeled>): Effect.Effect<Reeled, MediaError> => Effect.callback((resume, signal) => { const done = run(signal).then((v) => resume(Effect.succeed(v)), (e) => resume(Effect.fail(known(e)))); return Effect.promise(() => done) })
/** `data` and `log` are files in the page's own storage, which only a worker can write like this. They're closed when it's over, also when it was stopped. */
export const deliver = (film: Reel, data: Disk, log: Disk | undefined, tell: Tell) => asked((signal) => film.container === "mp4" && log ? toMp4(film, data, log, tell, signal) : toOther(film, data, tell, signal))
export const deliverSound = (kind: SoundKind, seconds: number, bits: number, sound: NonNullable<Reel["sound"]>, data: Disk, tell: Tell) => asked((signal) => toSound(kind, seconds, bits, sound, data, tell, signal))

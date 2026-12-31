// One decoder on one video track. It finds the exact picture for a moment, or hands out pictures in order.
//
// The rules are those of the native engine (scar/native.c): the picture at `t` is the last one that starts at or before it. After a jump,
// only pictures from the keyframe on count. When a keyframe turns out to be none, the decoder starts at an earlier one.

import { EncodedPacket, EncodedPacketSink, type InputVideoTrack } from "mediabunny"
import { fail } from "./errors.ts"
import { bits, type Bits } from "./nal.ts"

const SLACK = 1e-4
/** How many later pictures may come out before one that's missing counts as lost. */
const PATIENCE = 24
/** Compressed pictures waiting in the decoder. They are small, and a decoder that runs dry falls behind. */
const QUEUE = 8
/** Pictures a reader for single moments keeps from beyond the last one. */
const SPARE = typeof navigator !== "undefined" && /Android|iPhone|iPad/.test(navigator.userAgent) ? 2 : 4
const us = (seconds: number) => Math.round(seconds * 1e6)

/** Every VideoFrame this module made and nobody closed yet. A frame left open can stop a decoder for good. */
export const open = { now: 0, most: 0 }
const count = (f: VideoFrame) => { open.now++; open.most = Math.max(open.most, open.now); return f }
export const drop = (f: VideoFrame | undefined) => { if (f) { f.close(); open.now-- } }
export const share = (f: VideoFrame) => count(f.clone())
/** For a frame made elsewhere that `drop` will close. */
export const adopt = count

// Chrome on Android shows frames straight from the decoder's few buffers, and they go stale when it's reset (Mediabunny found this out).
// A copy on the graphics chip frees the buffer at once.
const ANDROID = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent)
let easel: OffscreenCanvasRenderingContext2D | undefined
const copied = (f: VideoFrame) => {
  const { width, height } = f.visibleRect!
  easel ??= new OffscreenCanvas(width, height).getContext("2d", { alpha: false })!
  if (easel.canvas.width !== width || easel.canvas.height !== height) { easel.canvas.width = width; easel.canvas.height = height }
  easel.drawImage(f, 0, 0, width, height)
  const copy = new VideoFrame(easel.canvas, { timestamp: f.timestamp, ...(f.duration === null ? {} : { duration: f.duration }) })
  f.close()
  return copy
}

export class Reader {
  /** How often the decoder was taken away or broke, and how often it started at another keyframe. */
  lost = 0
  jumps = 0
  /** How often the decoder wouldn't start at a keyframe the file marks. */
  refused = 0
  readonly #sink: EncodedPacketSink
  readonly #config: VideoDecoderConfig
  readonly #bits: Bits
  readonly #ahead: number
  #decoder: VideoDecoder | undefined
  #broken: unknown
  #out: VideoFrame[] = []
  #due: number[] = []
  #last: EncodedPacket | undefined
  #key: EncodedPacket | undefined
  #floor = -Infinity
  #before = Infinity
  #start = -Infinity
  #tries = 0
  /** Whether a picture came out since the last jump, and how many keyframes in a row gave none. */
  #began = false
  #given = 0
  /** Keyframes this decoder didn't start at. */
  readonly #bad = new Set<number>()
  #hurry = -Infinity
  #dead: unknown
  /** The first picture thrown away to save memory. From there on it has to jump. */
  #hole = Infinity
  #filling = false
  #wanted = -Infinity
  #ended = false
  #settled = false
  #closed = false
  #held: VideoFrame | undefined
  #wake = Promise.withResolvers<void>()
  #turn: Promise<unknown> = Promise.resolve()

  /** `origin` is when the file's first picture starts, which not every file has at 0. Moments count from there. `ahead` is how many decoded pictures it may keep ready. A 4K picture takes 12 MB, or 24 MB with 10 bits. */
  constructor(track: InputVideoTrack, codec: string | null, config: VideoDecoderConfig, private readonly origin: number, ahead: number) {
    this.#sink = new EncodedPacketSink(track)
    this.#config = config
    this.#bits = bits(codec, config.description)
    this.#ahead = ahead
  }

  /** The picture on screen at `t` seconds. The caller closes it with `drop`. */
  at(t: number, signal?: AbortSignal): Promise<VideoFrame> {
    return this.#queued(() => this.#at(t, signal))
  }

  /** The picture after the last one handed out if it's decoded already. Only for a reader that works ahead, after `at`. `hurry` is the moment
   *  it should have reached by now: until there it leaves out what the decoder can do without. */
  take(hurry = -Infinity): VideoFrame | undefined {
    this.#hurry = us(hurry)
    const f = this.#ready()
    if (f) { this.#out.shift(); this.#wanted = f.timestamp + 1 }
    void this.#fill()
    return f
  }

  /** The same, but it waits. Undefined at the end. */
  async next(signal?: AbortSignal): Promise<VideoFrame | undefined> {
    for (;;) {
      signal?.throwIfAborted()
      const f = this.take()
      if (f || this.ended) return f
      if (this.#dead !== undefined) throw this.#dead
      await this.#wake.promise
    }
  }

  /** Whether it can't go on. */
  get failed() { return this.#dead !== undefined }
  /** Whether the last picture was handed out. */
  get ended() { return this.#closed || this.#settled && !this.#out.length }

  /** Keeps up to `ahead` pictures ready, and starts again when the decoder is taken away. */
  async #fill() {
    if (this.#filling || this.#ahead <= 1 || !this.#key || this.#dead !== undefined) return
    this.#filling = true
    await this.#queued(async () => {
      while (!this.#closed && !this.#ended && this.#decoder) {
        if (this.#broken !== undefined) {
          if (!this.#refused() && ++this.#tries > 2) { this.#dead = this.#broken; break }
          await this.#jump(this.#wanted / 1e6)
        } else if (this.#roomy(this.#decoder)) await this.#feed(this.#hurry)
        else break
      }
    }).catch((e) => { this.#dead = e })
    this.#filling = false
    if (this.#dead !== undefined) this.#stir()
  }

  /** Whether it may decode one more ahead. Some decoders need a dozen pictures before the first comes out, others hand out all they get. */
  #roomy(d: VideoDecoder) {
    if (!this.#out.length) return d.decodeQueueSize < Math.min(QUEUE, this.#ahead) && this.#due.length < PATIENCE
    return this.#out.length + d.decodeQueueSize < this.#ahead && this.#out.length + this.#due.length < this.#ahead * 2
  }

  close() {
    this.#closed = true
    this.#clear()
    drop(this.#held); this.#held = undefined
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close()
    this.#decoder = undefined
    this.#stir()
  }

  /** Gives the decoder back, as a browser does to a page nobody looks at. The next request starts another. */
  letGo() {
    this.#queued(async () => {
      if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close()
      this.#clear()
      this.#broken = new DOMException("The decoder was given back", "QuotaExceededError")
    })
  }

  #queued<A>(run: () => Promise<A>): Promise<A> {
    const mine = this.#turn.then(run, run)
    this.#turn = mine.catch(() => {})
    return mine
  }

  #stir() {
    const w = this.#wake; this.#wake = Promise.withResolvers<void>(); w.resolve()
    if (this.#ahead > 1) void this.#fill()
  }

  #clear() {
    for (const f of this.#out) drop(f)
    this.#out = []; this.#due = []; this.#last = undefined; this.#ended = false; this.#settled = false; this.#hole = Infinity
  }

  async #at(t: number, signal?: AbortSignal): Promise<VideoFrame> {
    this.#dead = undefined
    const target = await this.#sink.getPacket(t + this.origin + SLACK, { metadataOnly: true }) ?? await this.#first()
    const ts = this.#when(target)
    if (this.#held?.timestamp === ts) return share(this.#held)
    this.#wanted = ts
    while (this.#out.length && this.#out[0]!.timestamp < ts) drop(this.#out.shift())
    if (this.#broken !== undefined || !await this.#reaches(target, ts)) await this.#jump(ts / 1e6)
    for (let tries = 0;;) {
      signal?.throwIfAborted()
      if (this.#closed) throw new DOMException("Closed", "AbortError")
      const i = this.#out.findIndex((f) => f.timestamp === ts)
      if (i >= 0) {
        for (const f of this.#out.splice(0, i)) drop(f)
        const f = this.#out.shift()!
        drop(this.#held); this.#held = f; this.#wanted = ts + 1
        void this.#fill()
        return share(f)
      }
      const missed = !this.#due.includes(ts) && ((this.#last && this.#last.sequenceNumber >= target.sequenceNumber) || this.#settled)
      if (this.#broken !== undefined || missed) {
        if (!this.#refused() && ++tries > 2) throw fail("decoder", `The picture at ${t.toFixed(3)} s can't be decoded: ${this.#broken instanceof Error ? this.#broken.message : "it never came out"}`)
        if (missed && this.#key) this.#before = this.#when(this.#key) / 1e6
        await this.#jump(ts / 1e6)
        continue
      }
      await this.#step(ts)
    }
  }

  #when(p: EncodedPacket) { return us(p.timestamp - this.origin) }

  async #first() {
    const p = await this.#sink.getFirstPacket({ metadataOnly: true })
    if (!p) throw fail("unreadable", "The file has no pictures")
    return p
  }

  /** Whether decoding on from here gets to the picture sooner than starting at its keyframe. */
  async #reaches(target: EncodedPacket, ts: number) {
    if (!this.#decoder || !this.#last) return false
    if (this.#due.includes(ts) || this.#out.some((f) => f.timestamp === ts)) return true
    if (this.#ended || ts >= this.#hole || target.sequenceNumber <= this.#last.sequenceNumber) return false
    const key = await this.#sink.getKeyPacket(target.timestamp, { metadataOnly: true })
    return !key || key.sequenceNumber <= this.#last.sequenceNumber || key.timestamp - this.#last.timestamp < 0.5
  }

  /** Whether the decoder broke before anything came out since the last keyframe. Not every decoder can start at every keyframe, so the one
   *  before has to do. A file that can't be decoded at all ends this after 40 tries. */
  #refused() {
    return this.#broken instanceof DOMException && this.#broken.name !== "QuotaExceededError" && !this.#began && !!this.#key && this.#when(this.#key) / 1e6 > this.#start && this.#given < 40
  }

  async #jump(t: number) {
    this.jumps++
    if (this.#refused()) { this.refused++; this.#given++; this.#bad.add(this.#when(this.#key!)); this.#before = this.#when(this.#key!) / 1e6 }
    this.#clear()
    if (this.#broken !== undefined) { this.lost++; this.#broken = undefined }
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.reset()
    else {
      const d: VideoDecoder = this.#decoder = new VideoDecoder({
        output: (f) => { count(f); if (d === this.#decoder && !this.#closed) this.#got(f); else drop(f) },
        error: (e) => { if (d === this.#decoder) { this.#broken = e; this.#stir() } }
      })
      d.ondequeue = () => this.#stir()
    }
    this.#decoder.configure(this.#config)
    const real = { verifyKeyPackets: true }
    let key = await this.#sink.getKeyPacket(Math.min(t + SLACK, this.#before - 1e-3) + this.origin, real)
    while (key && this.#bad.has(this.#when(key))) key = await this.#sink.getKeyPacket(key.timestamp - 1e-3, real)
    // Pictures shown before the first keyframe exist too, in files cut without care. Then it starts at the beginning.
    if (!key) { key = await this.#sink.getFirstKeyPacket(real); if (key) this.#start = this.#when(key) / 1e6 }
    if (!key) throw fail("unreadable", "The file has no keyframe")
    this.#key = key
    this.#floor = this.#when(key)
    this.#began = false
    this.#hand(key)
  }

  #hand(p: EncodedPacket) {
    this.#last = p
    const ts = this.#when(p)
    let i = this.#due.length
    while (i > 0 && this.#due[i - 1]! > ts) i--
    this.#due.splice(i, 0, ts)
    try {
      this.#decoder!.decode(new EncodedVideoChunk({ type: p.type, timestamp: ts, duration: us(p.duration), data: p.data }))
    } catch (e) { this.#broken = e }
  }

  #got(f: VideoFrame) {
    if (ANDROID) f = copied(f)
    const i = this.#due.indexOf(f.timestamp)
    if (i >= 0) this.#due.splice(i, 1)
    this.#before = Infinity; this.#tries = 0; this.#began = true; this.#given = 0
    if (f.timestamp < this.#floor || f.timestamp < this.#wanted) drop(f)
    else if (this.#ahead <= 1 && f.timestamp > this.#wanted && this.#out.length >= SPARE) { this.#hole = Math.min(this.#hole, f.timestamp); drop(f) }
    else {
      let k = this.#out.length
      while (k > 0 && this.#out[k - 1]!.timestamp > f.timestamp) k--
      this.#out.splice(k, 0, f)
    }
    this.#stir()
  }

  /** The next picture in order. Safari doesn't always hand them out in order, so it waits for earlier ones that are still in the decoder. */
  #ready() {
    const f = this.#out[0]
    if (!f) return undefined
    if (this.#due.length && this.#due[0]! < f.timestamp) {
      if (this.#due[0]! >= this.#floor && this.#out.length < PATIENCE) return undefined
      this.#due = this.#due.filter((d) => d > f.timestamp)
    }
    return f
  }

  /** Hands the decoder one more picture when it has room, or waits until something happens. */
  async #step(target: number) {
    const d = this.#decoder
    if (this.#broken !== undefined || !d) return
    if (this.#ended || d.decodeQueueSize >= QUEUE) return void await this.#wake.promise
    await this.#feed(target)
  }

  async #feed(target: number) {
    const woke = this.#wake.promise
    const p = await this.#sink.getNextPacket(this.#last!, { verifyKeyPackets: true })
    if (this.#closed || this.#broken !== undefined || !this.#decoder) return
    if (!p) {
      this.#ended = true
      this.#decoder.flush().then(() => { this.#settled = true; this.#due = []; this.#stir() }, () => {})
      return
    }
    const ts = this.#when(p)
    if (ts < this.#floor && this.#bits.leaning(p.data) || ts < target && this.#bits.unneeded(p.data)) { this.#last = p; return }
    this.#hand(p)
    // Lets the decoder's answers in between two pictures, which matters when everything is in memory already.
    if (this.#decoder.decodeQueueSize >= QUEUE) await woke
  }
}

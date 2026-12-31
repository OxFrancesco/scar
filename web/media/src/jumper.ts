// Single pictures of a small copy, which has a whole picture every few. It decodes from there to the one that's wanted and empties the decoder at once.
// `Reader` can't do that: a decoder works on many pictures side by side and holds each back until more come, so there a jump waits for a dozen others.

import { type EncodedPacket, EncodedPacketSink, type InputVideoTrack } from "mediabunny"
import { fail } from "./errors.ts"
import { adopt, drop, share } from "./reader.ts"

const us = (seconds: number) => Math.round(seconds * 1e6)
/** Pictures that stay ready. Who drags slowly goes to a neighbour next. In Full HD each takes 3 MB. */
const KEPT = 12
/** Groups longer than this aren't a small copy's. */
const LONG = 64

export class Jumper {
  readonly #sink: EncodedPacketSink
  #decoder: VideoDecoder | undefined
  #broken: unknown
  /** By their time, the one used last at the end. */
  readonly #kept = new Map<number, VideoFrame>()
  #turn: Promise<unknown> = Promise.resolve()
  #closed = false

  /** `origin` is when the file's first picture starts. Moments count from there. */
  constructor(track: InputVideoTrack, private readonly config: VideoDecoderConfig, private readonly origin: number) { this.#sink = new EncodedPacketSink(track) }

  /** The picture on screen at `t` seconds. The caller closes it with `drop`. */
  at(t: number, signal?: AbortSignal): Promise<VideoFrame> {
    const run = () => this.#at(t, signal), mine = this.#turn.then(run, run)
    this.#turn = mine.catch(() => {})
    return mine
  }

  async #at(t: number, signal?: AbortSignal): Promise<VideoFrame> {
    const target = await this.#sink.getPacket(t + this.origin + 1e-4, { metadataOnly: true }) ?? await this.#sink.getFirstPacket({ metadataOnly: true })
    if (!target) throw fail("unreadable", "The file has no pictures")
    const ts = us(target.timestamp - this.origin)
    for (let tries = 0; ; tries++) {
      signal?.throwIfAborted()
      if (this.#closed) throw new DOMException("Closed", "AbortError")
      const f = this.#kept.get(ts)
      if (f) { this.#kept.delete(ts); this.#kept.set(ts, f); return share(f) }
      if (tries > 1) throw fail("decoder", `The picture at ${t.toFixed(3)} s can't be decoded: ${this.#broken instanceof Error ? this.#broken.message : "it never came out"}`)
      await this.#group(target)
    }
  }

  /** Decodes what the picture is built on, and the picture. */
  async #group(target: EncodedPacket) {
    const all: EncodedPacket[] = []
    for (let p = await this.#sink.getKeyPacket(target.timestamp); p && p.sequenceNumber <= target.sequenceNumber; p = await this.#sink.getNextPacket(p)) if (all.push(p) > LONG) throw fail("decoder", "This copy has too few whole pictures")
    if (this.#closed) return
    // A browser takes decoders away from pages it finds idle. Then there's another.
    if (!this.#decoder || this.#decoder.state === "closed") {
      this.#broken = undefined
      const d: VideoDecoder = this.#decoder = new VideoDecoder({ output: (f) => { adopt(f); if (d === this.#decoder && !this.#closed) this.#keep(f); else drop(f) }, error: (e) => { if (d === this.#decoder) this.#broken = e } })
      d.configure(this.config)
    }
    try {
      for (const p of all) this.#decoder.decode(new EncodedVideoChunk({ type: p.type, timestamp: us(p.timestamp - this.origin), duration: us(p.duration), data: p.data }))
      await this.#decoder.flush()
    } catch (e) { this.#broken ??= e }
  }

  #keep(f: VideoFrame) {
    drop(this.#kept.get(f.timestamp)); this.#kept.delete(f.timestamp); this.#kept.set(f.timestamp, f)
    for (const [k, old] of this.#kept) { if (this.#kept.size <= KEPT) break; this.#kept.delete(k); drop(old) }
  }

  close() {
    this.#closed = true
    for (const f of this.#kept.values()) drop(f)
    this.#kept.clear()
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close()
  }
}

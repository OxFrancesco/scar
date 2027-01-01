// Writes an MP4 straight to disk, so that stopping loses at most the last two seconds.
//
// Pictures and sound go to the file as they come, one after the other, and a small log next to it keeps the size and time of each. To carry on,
// both are cut back to the last whole piece. The index is made from the log at the end. Mediabunny writes MP4 too, but can't pick up a file it
// left half done.

import { fail } from "./errors.ts"

/** What FileSystemSyncAccessHandle has and this needs. */
export interface Disk {
  write(data: AllowSharedBufferSource, options?: { at?: number }): number
  read(data: AllowSharedBufferSource, options?: { at?: number }): number
  truncate(size: number): void
  getSize(): number
  flush(): void
  close(): void
}

export interface Heads {
  /** Names what's being written. A log for anything else isn't carried on. */
  readonly print: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly codec: "avc" | "hevc" | "av1"
  readonly picture?: number[]
  /** What the encoder said about its own pictures, and what each kind of copied footage says. `picture` is made from both. */
  readonly own?: number[]
  readonly kinds?: number[][]
  /** AAC. `each` is the samples in a packet, `skip` the ones the encoder puts in front. */
  readonly sound?: { readonly rate: number; readonly each: number; readonly skip: number; readonly description: number[] }
}

/** Writes all of it. A write can stop early, and the disk is only full when nothing goes any more. */
export const put = (to: Disk, data: Uint8Array, at: number) => {
  for (let n = 0; n < data.byteLength;) {
    let k = 0
    try { k = to.write((n ? data.subarray(n) : data) as Uint8Array<ArrayBuffer>, { at: at + n }) } catch (e) { if ((e as Error).name !== "QuotaExceededError") throw e }
    if (k <= 0) throw fail("disk full", "This device has no space left for the video")
    n += k
  }
}

const HEAD = 65536, RECORD = 16, START = 52
const PICTURE = 0, SOUND = 1

export class Mp4 {
  heads: Heads
  /** One record for each packet: what it is, whether it's a keyframe, its size, and which picture it shows. */
  #log = new DataView(new ArrayBuffer(RECORD * 4096))
  #count = 0
  #saved = 0
  #end = START
  pictures = 0
  sounds = 0

  private constructor(readonly data: Disk, readonly log: Disk, heads: Heads) { this.heads = heads }

  static start(data: Disk, log: Disk, heads: Heads): Mp4 {
    data.truncate(0); log.truncate(0)
    const m = new Mp4(data, log, heads)
    put(data, join(box("ftyp", text("isom"), u32(512), text("isomiso2mp41")), u32(8), text("free"), u32(1), text("mdat"), u64(0)), 0)
    m.#saveHeads()
    return m
  }

  /** The half-written file cut back to its last keyframe, or undefined when there's nothing to carry on. */
  static resume(data: Disk, log: Disk, print: string): Mp4 | undefined {
    if (log.getSize() <= HEAD) return undefined
    const raw = new Uint8Array(HEAD); log.read(raw, { at: 0 })
    let heads: Heads
    try { heads = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + new DataView(raw.buffer).getUint32(0)))) as Heads } catch { return undefined }
    if (heads.print !== print || !heads.picture) return undefined
    const m = new Mp4(data, log, heads)
    const count = Math.floor((log.getSize() - HEAD) / RECORD)
    const all = new Uint8Array(Math.max(RECORD * 4096, count * RECORD * 2)); log.read(all.subarray(0, count * RECORD), { at: HEAD })
    m.#log = new DataView(all.buffer)
    const size = data.getSize()
    let kept = 0, end = START, at = START
    for (let i = 0; i < count && at <= size; i++) {
      if (m.#kind(i) === PICTURE && m.#key(i)) { kept = i; end = at }
      at += m.#size(i)
    }
    if (!kept) return undefined
    m.#count = m.#saved = kept; m.#end = end
    for (let i = 0; i < kept; i++) m.#kind(i) === PICTURE ? m.pictures++ : m.sounds++
    data.truncate(end); log.truncate(HEAD + kept * RECORD)
    return m
  }

  #kind(i: number) { return this.#log.getUint8(i * RECORD) }
  #key(i: number) { return this.#log.getUint8(i * RECORD + 1) === 1 }
  #size(i: number) { return this.#log.getUint32(i * RECORD + 4) }
  #shown(i: number) { return this.#log.getFloat64(i * RECORD + 8) }

  get bytes() { return this.#end }

  #saveHeads() {
    const json = new TextEncoder().encode(JSON.stringify(this.heads))
    if (json.length > HEAD - 4) throw fail("encoder", "The encoder's description is too long")
    const raw = new Uint8Array(HEAD); new DataView(raw.buffer).setUint32(0, json.length); raw.set(json, 4)
    put(this.log, raw, 0)
  }

  describe(more: Partial<Heads>) { this.heads = { ...this.heads, ...more }; this.#saveHeads() }

  picture(data: Uint8Array, key: boolean, shown: number) { this.#add(PICTURE, data, key, shown); this.pictures++ }
  sound(data: Uint8Array) { this.#add(SOUND, data, true, this.sounds); this.sounds++ }

  #add(kind: number, data: Uint8Array, key: boolean, shown: number) {
    put(this.data, data, this.#end)
    if ((this.#count + 1) * RECORD > this.#log.byteLength) {
      const more = new Uint8Array(this.#log.byteLength * 2); more.set(new Uint8Array(this.#log.buffer)); this.#log = new DataView(more.buffer)
    }
    const at = this.#count++ * RECORD
    this.#log.setUint8(at, kind); this.#log.setUint8(at + 1, key ? 1 : 0); this.#log.setUint32(at + 4, data.byteLength); this.#log.setFloat64(at + 8, shown)
    this.#end += data.byteLength
  }

  /** From here on, a stop loses nothing written before. The pictures reach the disk before the log says so. */
  save() {
    this.data.flush()
    put(this.log, new Uint8Array(this.#log.buffer, this.#saved * RECORD, (this.#count - this.#saved) * RECORD), HEAD + this.#saved * RECORD)
    this.log.flush()
    this.#saved = this.#count
  }

  /** Adds the index and closes. The log isn't needed any more after this. */
  finish() {
    const { fps, sound } = this.heads
    const clock = sound?.rate ?? 48000, length = Math.round(this.pictures / fps * clock)
    const size = new Uint8Array(8); new DataView(size.buffer).setBigUint64(0, BigInt(this.#end - START + 16)); this.data.write(size, { at: START - 8 })
    const moov = box("moov",
      full("mvhd", 0, 0, u32(0), u32(0), u32(clock), u32(length), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(3)),
      this.#track(PICTURE, 1, clock, length),
      ...(sound && this.sounds ? [this.#track(SOUND, 2, clock, length)] : []))
    put(this.data, moov, this.#end)
    this.#end += moov.byteLength
    this.data.truncate(this.#end); this.data.flush(); this.data.close(); this.log.close()
  }

  #track(kind: number, id: number, clock: number, length: number) {
    const { width, height, fps, sound } = this.heads
    const isPicture = kind === PICTURE, scale = isPicture ? fps * 512 : sound!.rate, each = isPicture ? 512 : sound!.each
    const sizes: number[] = [], keys: number[] = [], shown: number[] = [], offsets: number[] = [], runs: number[] = []
    let at = START, before = -1
    for (let i = 0; i < this.#count; i++) {
      const k = this.#kind(i), n = this.#size(i)
      if (k === kind) {
        if (before !== kind) { offsets.push(at); runs.push(0) }
        runs[runs.length - 1]!++
        sizes.push(n); shown.push(this.#shown(i)); if (this.#key(i)) keys.push(sizes.length)
      }
      before = k; at += n
    }
    // Pictures can be stored in another order than they're shown in. The shift keeps every difference positive.
    let shift = 0
    for (let i = 0; i < shown.length; i++) shift = Math.max(shift, i - shown[i]!)
    const ordered = shown.every((s, i) => s === i)
    const chunks: number[] = []
    runs.forEach((n, i) => { if (n !== runs[i - 1]) chunks.push(i + 1, n, 1) })
    const stbl = box("stbl",
      full("stsd", 0, 0, u32(1), isPicture ? this.#pictureEntry() : this.#soundEntry()),
      full("stts", 0, 0, u32(1), u32(sizes.length), u32(each)),
      ...(isPicture && !ordered ? [full("ctts", 0, 0, u32(shown.length), list(shown.flatMap((s, i) => [1, (s - i + shift) * 512])))] : []),
      ...(isPicture ? [full("stss", 0, 0, u32(keys.length), list(keys))] : []),
      full("stsc", 0, 0, u32(chunks.length / 3), list(chunks)),
      full("stsz", 0, 0, u32(0), u32(sizes.length), list(sizes)),
      full("co64", 0, 0, u32(offsets.length), list(offsets.flatMap((n) => [Math.floor(n / 2 ** 32), n % 2 ** 32]))))
    const skip = isPicture ? shift * 512 : sound!.skip
    return box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(id), u32(0), u32(length), zeros(8), u16(0), u16(0), u16(isPicture ? 0 : 0x100), u16(0), MATRIX, u32(isPicture ? width * 65536 : 0), u32(isPicture ? height * 65536 : 0)),
      // The encoder's run-in and the shift above aren't part of the video.
      box("edts", full("elst", 0, 0, u32(1), u32(length), u32(skip), u32(0x10000))),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(scale), u32(sizes.length * each), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), text(isPicture ? "vide" : "soun"), zeros(13)),
        box("minf",
          isPicture ? full("vmhd", 0, 1, zeros(8)) : full("smhd", 0, 0, zeros(4)),
          box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
          stbl)))
  }

  #pictureEntry() {
    const { codec, width, height, picture } = this.heads
    const [name, config] = ({ avc: ["avc1", "avcC"], hevc: ["hvc1", "hvcC"], av1: ["av01", "av1C"] } as const)[codec]
    return box(name, zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), u16(0xffff),
      box(config, Uint8Array.from(picture ?? [])), box("colr", text("nclx"), u16(1), u16(1), u16(1), new Uint8Array([0])))
  }

  #soundEntry() {
    const s = this.heads.sound!, d = Uint8Array.from(s.description)
    const tag = (n: number, ...parts: Uint8Array[]) => { const body = join(...parts); return join(new Uint8Array([n, body.length]), body) }
    return box("mp4a", zeros(6), u16(1), zeros(8), u16(2), u16(16), u32(0), u32(s.rate * 65536), full("esds", 0, 0, tag(3, u16(2), new Uint8Array([0]),
      tag(4, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(0), u32(0), tag(5, d)), tag(6, new Uint8Array([2])))))
  }
}

const text = (s: string) => new TextEncoder().encode(s)
const zeros = (n: number) => new Uint8Array(n)
const u16 = (n: number) => new Uint8Array([n >> 8, n])
const u32 = (n: number) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n])
const u64 = (n: number) => join(u32(Math.floor(n / 2 ** 32)), u32(n % 2 ** 32))
const list = (ns: number[]) => { const v = new DataView(new ArrayBuffer(ns.length * 4)); ns.forEach((n, i) => v.setUint32(i * 4, n)); return new Uint8Array(v.buffer) }
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
const box = (name: string, ...parts: Uint8Array[]) => { const body = join(...parts); return join(u32(body.length + 8), text(name), body) }
const full = (name: string, version: number, flags: number, ...parts: Uint8Array[]) => box(name, u32(version * 2 ** 24 + flags), ...parts)
const MATRIX = join(u32(0x10000), zeros(12), u32(0x10000), zeros(12), u32(0x40000000))

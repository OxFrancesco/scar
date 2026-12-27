// Footage that goes into the export as it was filmed. H.264 is made of groups of pictures that need nothing from outside, so whole groups can be
// taken over without decoding them. Every file calls its settings number 0, so each kind of footage gets numbers of its own here: then one video
// holds them all, and players find the right ones. The same as `scar/copy.c`, for a page.

import { EncodedPacket, type EncodedPacketSink } from "mediabunny"

// ---------------------------------------------------------------- bits

class Reads {
  at = 0
  constructor(readonly b: Uint8Array, readonly end: number) {}
  bit() { if (this.at >= this.end) { this.at++; return 0 } const v = this.b[this.at >> 3]! >> (7 - (this.at & 7)) & 1; this.at++; return v }
  number() { let z = 0; while (z < 32 && this.at < this.end && !this.bit()) z++; let v = 1; for (let i = 0; i < z; i++) v = v * 2 + this.bit(); return v - 1 }
}
class Writes {
  n = 0
  constructor(readonly b: Uint8Array) {}
  bit(v: number) { if (!(this.n & 7)) this.b[this.n >> 3] = 0; this.b[this.n >> 3]! |= v << (7 - (this.n & 7)); this.n++ }
  number(v: number) { const x = v + 1, k = Math.floor(Math.log2(x)); for (let i = 0; i < k; i++) this.bit(0); for (let i = k; i >= 0; i--) this.bit(Math.floor(x / 2 ** i) & 1) }
}
/** Takes out, and puts back, the 3 that H.264 puts after two zeros. */
const bare = (s: Uint8Array) => { const d = new Uint8Array(s.length); let k = 0, z = 0; for (const x of s) { if (z >= 2 && x === 3) { z = 0; continue } d[k++] = x; z = x ? 0 : z + 1 } return d.subarray(0, k) }
const dress = (s: Uint8Array) => {
  const d = new Uint8Array(s.length + (s.length >> 1) + 4); let k = 0, z = 0
  for (const x of s) { if (z >= 2 && x <= 3) { d[k++] = 3; z = 0 } d[k++] = x; z = x ? 0 : z + 1 }
  if (s.length && !s[s.length - 1]) d[k++] = 3
  return d.slice(0, k)
}

const setNumber = (kind: number) => 15 + kind
const pictureNumber = (old: number, kind: number) => old === 0 ? 15 + kind : old <= 2 ? 31 + kind * 2 + (old - 1) : -1

/** Writes a part of the video with new numbers for its settings. Pictures say their number near the front, coded in 1 or 3 bits. The new ones take
 *  exactly eight more, so everything behind moves by one byte and stays as it was. Undefined when that can't be done. */
export const renumber = (u: Uint8Array, kind: number): Uint8Array | undefined => {
  const type = u[0]! & 31
  if (type === 7 || type === 8) {
    let raw = bare(u); while (raw.length && !raw[raw.length - 1]) raw = raw.subarray(0, raw.length - 1)
    const head = type === 7 ? 4 : 1
    if (raw.length <= head) return undefined
    let end = raw.length * 8; while (!(raw[(end - 1) >> 3]! >> (7 - ((end - 1) & 7)) & 1)) end--
    const made = new Uint8Array(raw.length + 16), r = new Reads(raw, end), o = new Writes(made)
    made.set(raw.subarray(0, head)); r.at = o.n = head * 8
    const old = r.number()
    if (type === 7) o.number(setNumber(kind))
    else { const v = pictureNumber(old, kind); if (v < 0) return undefined; r.number(); o.number(v); o.number(setNumber(kind)) }
    while (r.at < r.end) o.bit(r.bit())
    return dress(made.subarray(0, (o.n + 7) >> 3))
  }
  const raw = bare(u), made = new Uint8Array(raw.length + 16), r = new Reads(raw, raw.length * 8), o = new Writes(made)
  made[0] = raw[0]!; r.at = o.n = 8
  o.number(r.number()); o.number(r.number())
  const v = pictureNumber(r.number(), kind)
  if (v < 0 || r.at >= r.end) return undefined
  o.number(v)
  if (o.n !== r.at + 8) return undefined
  while (r.at & 7) o.bit(r.bit())
  made.set(raw.subarray(r.at >> 3), o.n >> 3)
  return dress(made.subarray(0, raw.length + 1))
}

// ---------------------------------------------------------------- settings

export interface Settings { readonly profile: number; readonly level: number; readonly sets: Uint8Array[]; readonly pictures: Uint8Array[]; readonly size: number }
/** Takes an avcC apart. */
export const settings = (d: Uint8Array): Settings | undefined => {
  if (d[0] !== 1 || d.length < 7) return undefined
  const take = (at: number, count: number): [Uint8Array[], number] => { const o: Uint8Array[] = []; for (let i = 0; i < count; i++) { const n = d[at]! << 8 | d[at + 1]!; o.push(d.slice(at + 2, at + 2 + n)); at += 2 + n } return [o, at] }
  const [sets, next] = take(6, d[5]! & 31), [pictures] = take(next + 1, d[next]!)
  return { profile: d[1]!, level: d[3]!, sets, pictures, size: (d[4]! & 3) + 1 }
}
/** One avcC for the encoder's own pictures, when there are any, and every kind of footage. */
export const together = (own: Uint8Array | undefined, footage: ReadonlyArray<Uint8Array>): Uint8Array => {
  if (own && !footage.length) return own
  const kinds = footage.map((f) => settings(f)!), mine = own ? settings(own)! : { sets: [], pictures: [], profile: 0, level: 0 }, all = kinds.map((k, i) => ({ sets: k.sets.map((u) => renumber(u, i)!), pictures: k.pictures.map((u) => renumber(u, i)!) }))
  const sets = [...mine.sets, ...all.flatMap((a) => a.sets)], pictures = [...mine.pictures, ...all.flatMap((a) => a.pictures)]
  const profile = Math.max(mine.profile, ...kinds.map((k) => k.profile)), parts: number[] = [1, profile, 0, Math.max(mine.level, ...kinds.map((k) => k.level)), 0xff, 0xe0 | sets.length]
  for (const u of sets) parts.push(u.length >> 8, u.length & 255, ...u)
  parts.push(pictures.length)
  for (const u of pictures) parts.push(u.length >> 8, u.length & 255, ...u)
  if (profile >= 100) parts.push(0xfd, 0xf8, 0xf8, 0)
  return Uint8Array.from(parts)
}

// ---------------------------------------------------------------- which pictures

const units = (data: Uint8Array, size: number): Uint8Array[] | undefined => {
  const o: Uint8Array[] = []
  for (let i = 0; i + size <= data.length;) { let n = 0; for (let k = 0; k < size; k++) n = n * 256 + data[i++]!; if (n > data.length - i) return undefined; if (n) o.push(data.subarray(i, i + n)); i += n }
  return o
}

/** A stretch of the video that's taken over: `count` frames from frame `first` on, starting with this packet. */
export interface Piece { readonly first: number; readonly count: number; readonly start: EncodedPacket; readonly from: Original }

/** One H.264 file whose groups can be copied. */
export class Original {
  constructor(private readonly sink: EncodedPacketSink, private readonly origin: number, readonly settings: Settings, /** Its settings as they stand in the file. */ readonly avcc: Uint8Array, readonly width: number, readonly height: number) {}

  async #starts(p: EncodedPacket) { const full = p.isMetadataOnly ? await this.sink.getPacket(p.timestamp) : p; return !!full && !!units(full.data, this.settings.size)?.some((u) => (u[0]! & 31) === 5) }

  /** Whole groups among frames that show the seconds `t`, one frame after the other. `first` is the number of the first. */
  async pieces(t: ReadonlyArray<number>, first: number, signal?: AbortSignal): Promise<Piece[]> {
    const o: Piece[] = [], only = { metadataOnly: true }
    if (!t.length) return o
    const slack = 1e-4, last = t[t.length - 1]!
    let start = await this.sink.getKeyPacket(t[0]! + this.origin + slack, only) ?? await this.sink.getFirstKeyPacket(only), i = 0
    while (start && start.timestamp - this.origin <= last + slack) {
      signal?.throwIfAborted()
      // A group runs from one keyframe to the next. Its pictures have to stand together on screen too, behind their start.
      const shots: number[] = []
      let p: EncodedPacket | null = start
      do { shots.push(p.timestamp - this.origin); p = await this.sink.getNextPacket(p, only) } while (p && p.type !== "key")
      const begins = start.timestamp - this.origin, next: EncodedPacket | null = p, after = next ? await this.sink.getNextPacket(next, only) : null
      const sorted = [...shots].sort((a, b) => a - b), ends = next ? next.timestamp - this.origin : Infinity
      // A group that later pictures lean over ends somewhere else on screen than in the file.
      const whole = sorted[0] === begins && sorted[sorted.length - 1]! < ends && !(after && next && after.timestamp < next.timestamp) && sorted.every((x, k) => !k || x > sorted[k - 1]!)
      while (i < t.length && t[i]! + slack < begins) i++
      let n = 0
      if (whole) while (n < sorted.length && i + n < t.length && t[i + n]! + slack >= sorted[n]! && t[i + n]! + slack < (sorted[n + 1] ?? ends)) n++
      if (n === sorted.length && await this.#starts(start)) {
        const before = o[o.length - 1]
        if (before && before.first + before.count === first + i) o[o.length - 1] = { ...before, count: before.count + n }
        else o.push({ first: first + i, count: n, start, from: this })
        i += n
      }
      start = next
    }
    return o
  }

  /** The packets of a piece with the settings' new numbers, in the order of the file. `shown` is each one's frame. */
  async *packets(piece: Piece, kind: number): AsyncGenerator<{ data: Uint8Array; key: boolean; shown: number }> {
    const only = { metadataOnly: true }, times: number[] = []
    for (let p: EncodedPacket | null = piece.start; p && times.length < piece.count; p = await this.sink.getNextPacket(p, only)) times.push(p.timestamp)
    const place = new Map([...times].sort((a, b) => a - b).map((t, i) => [t, i]))
    let p = await this.sink.getKeyPacket(piece.start.timestamp + 1e-5)
    for (let k = 0; p && k < piece.count; k++, p = await this.sink.getNextPacket(p)) {
      const parts: Uint8Array[] = []
      for (const u of units(p.data, this.settings.size) ?? []) {
        const type = u[0]! & 31
        // Settings said again are the ones from the front, and notes for the decoder can go.
        if (type !== 1 && type !== 5) { if (type >= 6 && type <= 12) continue; throw new Error("The footage has parts that can't be copied") }
        const made = renumber(u, kind)
        if (!made) throw new Error("The footage has parts that can't be copied")
        parts.push(new Uint8Array([made.length >>> 24, made.length >>> 16, made.length >>> 8, made.length]), made)
      }
      const data = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let at = 0
      for (const x of parts) { data.set(x, at); at += x.length }
      yield { data, key: k === 0 || p.type === "key", shown: piece.first + place.get(p.timestamp)! }
    }
  }
}

// A project as one file: a zip that any computer can open, with nothing pressed, so footage lies in it as it is and can be read in place. Inside are
// a timeline for each video, which `scar render` takes once it's unpacked, the footage in `media/`, small files such as transcripts in `files/`, and
// `project.json`, which says what's what. `scar unpack` takes it apart.
import { Schema } from "effect"
import type { Facts } from "../../../core/core.ts"
import type { Footage as MediaFile } from "../../../media/src/bytes.ts"
import type { Ref } from "./Footage.ts"
import type { Version } from "./Projects.ts"

/** A name for a file that every computer takes, at most `room` bytes long, with its ending kept. */
export const fileName = (n: string, room = 180) => {
  const neat = n.toWellFormed().replace(/[\\/:*?"<>|\x00-\x1f\x7f\ufffd]/g, "-").replace(/^[.\s]+|[.\s]+$/g, "") || "video", end = /\.\w{1,12}$/.exec(neat)?.[0] ?? "", long = new TextEncoder(); let head = neat.slice(0, neat.length - end.length)
  if (long.encode(head).length > room) { let m = "", k = 0; for (const c of head) { k += long.encode(c).length; if (k > room) break; m += c } head = m.trimEnd() } return head + end
}
/** One video of the project: the name of its timeline in the zip, and its own name. */
export interface Packed { readonly file: string; readonly name: string; readonly seconds: number; readonly versions: ReadonlyArray<Version> }
export interface About { readonly scar: 2; readonly name: string; readonly videos: ReadonlyArray<Packed>; readonly files: Readonly<Record<string, { readonly ref: Ref; readonly facts: Facts; /** Whether the footage came along. */ readonly here: boolean }>>; readonly texts: ReadonlyArray<string> }
export interface Entry { readonly name: string; readonly body: Blob | MediaFile; readonly size: number }

const Amount = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 2 ** 53 })), Size = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 65536 })), Text = Schema.String, { optionalKey } = Schema
const Said = Schema.Struct({
  scar: Schema.Literal(2), name: Text, texts: Schema.Array(Text),
  files: Schema.Record(Text, Schema.Struct({
    here: Schema.Boolean, ref: Schema.Struct({ sum: Text.check(Schema.isPattern(/^([0-9a-f]{32})?$/)), size: Amount, name: Text }),
    facts: Schema.Struct({ kind: Schema.Literals(["video", "picture", "sound"]), width: optionalKey(Size), height: optionalKey(Size), rotation: optionalKey(Schema.Finite), codec: optionalKey(Text), alpha: optionalKey(Schema.Boolean), hdr: optionalKey(Schema.Boolean), seconds: optionalKey(Amount), fps: optionalKey(Size), offset: optionalKey(Schema.Finite), sound: optionalKey(Schema.NullOr(Schema.Struct({ codec: Text, channels: Size, rate: Amount, seconds: Amount }))) }),
  })),
  videos: Schema.NonEmptyArray(Schema.Struct({ file: Text, name: Text, seconds: Amount, versions: Schema.Array(Schema.Struct({ at: Amount, name: Text, text: Text, seconds: Amount })) })),
})
/** What `project.json` says, when it's what one of ours would. Anybody can write such a file. The first ones had a single video. */
export const aboutOf = (said: unknown): About | undefined => { try { const s = said as { scar?: unknown; name?: unknown; versions?: unknown }; return Schema.decodeUnknownSync(Said)(s.scar === 1 ? { ...s, scar: 2, videos: [{ file: "timeline.json", name: s.name, seconds: 0, versions: s.versions ?? [] }] } : said) as About } catch { return undefined } }

const TABLE = (() => { const all = Array.from({ length: 8 }, () => new Uint32Array(256)); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; all[0]![i] = c } for (let i = 0; i < 256; i++) for (let k = 1; k < 8; k++) all[k]![i] = all[0]![all[k - 1]![i]! & 255]! ^ all[k - 1]![i]! >>> 8; return all })()
/** The sum that a zip has for each file, eight bytes at a time. */
const crc = (c: number, b: Uint8Array) => {
  const [a0, a1, a2, a3, a4, a5, a6, a7] = TABLE as [Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array], n = b.length - 7; let i = 0
  for (; i < n; i += 8) { c ^= b[i]! | b[i + 1]! << 8 | b[i + 2]! << 16 | b[i + 3]! << 24; c = a7[c & 255]! ^ a6[c >>> 8 & 255]! ^ a5[c >>> 16 & 255]! ^ a4[c >>> 24]! ^ a3[b[i + 4]!]! ^ a2[b[i + 5]!]! ^ a1[b[i + 6]!]! ^ a0[b[i + 7]!]! }
  for (; i < b.length; i++) c = a0[(c ^ b[i]!) & 255]! ^ c >>> 8; return c
}
const PART = 4 << 20, utf = new TextEncoder()
const read = async (f: Blob | MediaFile, at: number, end: number): Promise<Uint8Array> => {
  if (f instanceof Blob) return new Uint8Array(await f.slice(at, end).arrayBuffer())
  const r = await fetch(f.url, { headers: { ...f.headers, range: `bytes=${at}-${end - 1}` } }); if (!r.ok) throw new Error("The footage can't be read"); return new Uint8Array(await r.arrayBuffer())
}
const bytes = (size: number, f: (v: DataView) => void) => { const v = new DataView(new ArrayBuffer(size)); f(v); return new Uint8Array(v.buffer) }

/** Writes the zip piece by piece. Sizes may go past 4 GB. */
export const pack = async (all: ReadonlyArray<Entry>, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void, signal?: AbortSignal) => {
  const total = all.reduce((n, e) => n + e.size, 1), index: Uint8Array[] = []; let at = 0, done = 0; const put = async (b: Uint8Array) => { await write(b as Uint8Array<ArrayBuffer>); at += b.length }
  for (const e of all) {
    const name = utf.encode(e.name), start = at, extra = bytes(20, (v) => { v.setUint16(0, 1, true); v.setUint16(2, 16, true) })
    // The sum is only known at the end, so it stands behind the file, with the sizes in 8 bytes each.
    await put(bytes(30, (v) => { v.setUint32(0, 0x04034b50, true); v.setUint16(4, 45, true); v.setUint16(6, 0x0808, true); v.setUint16(12, 0x21, true); v.setUint32(18, 0xffffffff, true); v.setUint32(22, 0xffffffff, true); v.setUint16(26, name.length, true); v.setUint16(28, 20, true) })); await put(name); await put(extra)
    let c = -1; for (let k = 0; k < e.size; k += PART) { signal?.throwIfAborted(); const b = await read(e.body, k, Math.min(e.size, k + PART)); if (b.length !== Math.min(e.size, k + PART) - k) throw new Error("The file changed while saving"); c = crc(c, b); await put(b); done += b.length; on(done / total) } const sum = ~c >>> 0
    await put(bytes(24, (v) => { v.setUint32(0, 0x08074b50, true); v.setUint32(4, sum, true); v.setBigUint64(8, BigInt(e.size), true); v.setBigUint64(16, BigInt(e.size), true) }))
    index.push(bytes(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 45, true); v.setUint16(6, 45, true); v.setUint16(8, 0x0808, true); v.setUint16(14, 0x21, true); v.setUint32(16, sum, true); v.setUint32(20, 0xffffffff, true); v.setUint32(24, 0xffffffff, true); v.setUint16(28, name.length, true); v.setUint16(30, 28, true); v.setUint32(42, 0xffffffff, true) }), name, bytes(28, (v) => { v.setUint16(0, 1, true); v.setUint16(2, 24, true); v.setBigUint64(4, BigInt(e.size), true); v.setBigUint64(12, BigInt(e.size), true); v.setBigUint64(20, BigInt(start), true) }))
  }
  const begins = at; for (const b of index) await put(b); const long = at - begins, tail = at, n = BigInt(all.length)
  await put(bytes(76, (v) => { v.setUint32(0, 0x06064b50, true); v.setBigUint64(4, 44n, true); v.setUint16(12, 45, true); v.setUint16(14, 45, true); v.setBigUint64(24, n, true); v.setBigUint64(32, n, true); v.setBigUint64(40, BigInt(long), true); v.setBigUint64(48, BigInt(begins), true); v.setUint32(56, 0x07064b50, true); v.setBigUint64(64, BigInt(tail), true); v.setUint32(72, 1, true) }))
  await put(bytes(22, (v) => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, Math.min(65535, all.length), true); v.setUint16(10, Math.min(65535, all.length), true); v.setUint32(12, 0xffffffff, true); v.setUint32(16, 0xffffffff, true) })); on(1)
}

/** What's in a zip, by name, as parts of the file that aren't read until somebody does. Only for files that lie in it as they are. */
export const unpack = async (f: Blob): Promise<ReadonlyMap<string, Blob>> => {
  const bad = () => new Error("Not a valid Scar project file, or the file is damaged."), tail = await read(f, Math.max(0, f.size - 65600), f.size), v = new DataView(tail.buffer, tail.byteOffset, tail.length); let e = tail.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad()
  let count = v.getUint16(e + 10, true), long = v.getUint32(e + 12, true), at = v.getUint32(e + 16, true)
  if (e >= 20 && v.getUint32(e - 20, true) === 0x07064b50) { const where = Number(v.getBigUint64(e - 12, true)); if (where + 56 > f.size) throw bad(); const b = await read(f, where, where + 56), w = new DataView(b.buffer, b.byteOffset, b.length); if (w.getUint32(0, true) !== 0x06064b50) throw bad(); count = Number(w.getBigUint64(32, true)); long = Number(w.getBigUint64(40, true)); at = Number(w.getBigUint64(48, true)) }
  if (at + long > f.size || long > 64 << 20 || count > 20000) throw bad(); const list = await read(f, at, at + long), l = new DataView(list.buffer, list.byteOffset, list.length), all = new Map<string, Blob>(); let k = 0, sum = 0
  for (let i = 0; i < count; i++) {
    if (k + 46 > list.length || l.getUint32(k, true) !== 0x02014b50) throw bad(); const how = l.getUint16(k + 10, true), n = l.getUint16(k + 28, true), x = l.getUint16(k + 30, true), c = l.getUint16(k + 32, true), name = new TextDecoder().decode(list.subarray(k + 46, k + 46 + n)); let size = l.getUint32(k + 24, true), pressed = l.getUint32(k + 20, true), start = l.getUint32(k + 42, true)
    for (let q = k + 46 + n, end = q + x; q + 4 <= end;) { const id = l.getUint16(q, true), m = l.getUint16(q + 2, true); if (id === 1) { let r = q + 4; const big = () => { const b = Number(l.getBigUint64(r, true)); r += 8; return b }; if (size === 0xffffffff) size = big(); if (pressed === 0xffffffff) pressed = big(); if (start === 0xffffffff) start = big() } q += 4 + m }
    k += 46 + n + x + c; if (name.endsWith("/")) continue; if (how !== 0 || size !== pressed) throw new Error("This bundle was recompressed by another program. Extract it and open the timeline with its files.")
    const head = await read(f, start, start + 30), h = new DataView(head.buffer, head.byteOffset, head.length); if (head.length < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad(); const from = start + 30 + h.getUint16(26, true) + h.getUint16(28, true); if (from + size > f.size) throw bad()
    // Files that lie on top of each other could be far more than there is.
    if ((sum += size) > f.size) throw bad(); all.set(name, f.slice(from, from + size))
  }
  return all
}

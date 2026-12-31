// Every sound of the video as something to look at and to pull: which track it's on, its wave, the line of its volume and its fades. The Sound page draws with
// this, and any timeline can. Numbers follow `edit/mixer.blood`; what's heard comes from there and never from here.
import { type MixingDesk, type Step, step } from "../../../core/core.ts"
import type { Desk } from "./desk.ts"
import { clamp } from "./feel.ts"
import { type Clip, type Json, gain } from "./view.ts"

const num = (v: unknown, other: number) => typeof v === "number" ? v : other
const round = (x: number, by = 1000) => Math.round(x * by) / by
/** The quietest that's written as a number. Below it is silence. */
export const HUSH = -60
export const toDb = (g: number) => g <= 0.001 ? -Infinity : 20 * Math.log10(g)
export const toGain = (db: number) => db <= HUSH ? 0 : 10 ** (db / 20)
/** A volume as the timeline writes it. */
export const written = (db: number): string | number => db <= HUSH ? 0 : `${round(db, 10)}dB`

/** The mixing desk of the open timeline. Worked out once for every change. */
const tables = new WeakMap<Desk, { revision: number; core: unknown; table: MixingDesk }>()
export const tableOf = (d: Desk): MixingDesk => { const had = tables.get(d); if (had && had.revision === d.revision && had.core === d.view) return had.table; const table = d.core.desk(); tables.set(d, { revision: d.revision, core: d.view, table }); return table }

export interface Level { readonly t: number; readonly db: number }
/** One stretch of sound on a track. A clip with struck words has one for each piece, all of the same clip. */
export interface Item {
  readonly key: string; readonly kind: "clip" | "layer" | "audio"; readonly index: number; readonly strip: number; readonly track: string; readonly address: string; readonly json: Json; readonly src: string; readonly name: string
  /** Seconds of the video, and of its file at the start. `rate` is seconds of the file for each of the video. */
  readonly start: number; readonly end: number; readonly from: number; readonly rate: number
  /** Where second 0 of its fades and levels is, and how long the whole of it plays. */
  readonly zero: number; readonly long: number; readonly db: number; readonly levels: ReadonlyArray<Level>; readonly up: number; readonly down: number; readonly loops: number
}
const levelsOf = (j: Json): ReadonlyArray<Level> => Array.isArray(j.levels) ? (j.levels as Array<Json>).map((k) => ({ t: num(k.t, 0), db: Math.max(HUSH, toDb(gain(k.volume, 1))) })) : []
const nameOf = (src: string) => src.replace(/^.*\//, "").replace(/\.\w+$/, "")
const lists = new WeakMap<Desk, { table: MixingDesk; files: number; items: ReadonlyArray<Item> }>()
export const itemsOf = (d: Desk): ReadonlyArray<Item> => {
  const table = tableOf(d), had = lists.get(d); if (had?.table === table && had.files === d.facts.size) return had.items
  const v = d.view, all: Item[] = [], strip = (id: string) => Math.max(0, table.strips.indexOf(id))
  const heads = new Map<Clip, number>()
  for (const p of v.pieces) {
    const j = p.clip.json, src = typeof j.sound === "string" ? j.sound : p.clip.src, f = d.facts.get(src); if (!heads.has(p.clip)) heads.set(p.clip, p.start - (p.from - p.clip.in) / p.rate)
    if (!(f?.sound || f?.kind === "sound") || j.color && !p.clip.src || j.freeze) continue
    all.push({ key: p.key, kind: "clip", index: p.clip.index, strip: 0, track: "clips", address: p.clip.address, json: j, src, name: nameOf(src), start: p.start, end: p.end, from: p.from, rate: p.rate, zero: p.start - (p.from - p.clip.in) / p.rate, long: p.end - p.start, db: toDb(gain(j.volume, 1)), levels: levelsOf(j), up: p.head ? num(j.fadeIn, 0) : 0, down: p.tail ? num(j.fadeOut, 0) : 0, loops: 0 })
  }
  v.layers.forEach((l, i) => {
    const j = l.json, src = String(j.src ?? ""); if (j.type !== "video" || j.freeze || !d.facts.get(src)?.sound) return
    const motion = (m: unknown) => typeof m === "string" ? m === "none" ? 0 : 0.3 : m ? num((m as Json).duration, 0.3) : 0, track = table.layers[i] ?? "V2"
    all.push({ key: `layer ${i}`, kind: "layer", index: i, strip: strip(track), track, address: l.address, json: j, src, name: nameOf(src), start: l.start, end: l.end, from: num(j.in, 0), rate: num(j.speed, 1), zero: l.start, long: l.end - l.start, db: toDb(gain(j.volume, 0)), levels: levelsOf(j), up: num(j.fadeIn, motion(j.enter)), down: num(j.fadeOut, motion(j.exit)), loops: 0 })
  });
  (v.doc.audio ?? []).forEach((j, i) => {
    const at = table.audio[i], src = String(j.src ?? ""); if (!at) return; const from = num(j.in, 0), long = d.facts.get(src)?.seconds ?? 0
    all.push({ key: `audio ${i}`, kind: "audio", index: i, strip: strip(at.on), track: at.on, address: typeof j.id === "string" ? j.id : `audio[${i}]`, json: j, src, name: nameOf(src), start: at.start, end: at.end, from, rate: num(j.speed, 1), zero: at.start, long: at.end - at.start, db: toDb(gain(j.volume, 1)), levels: levelsOf(j), up: num(j.fadeIn, 0), down: num(j.fadeOut, 0), loops: j.loop && long > from ? (long - from) / num(j.speed, 1) : 0 })
  })
  lists.set(d, { table, files: d.facts.size, items: all }); return all
}
/** What's chosen, as a sound. For a clip with several pieces the one under the playhead. */
export const chosenItem = (d: Desk): Item | undefined => {
  const s = d.sel; if (!s) return undefined; const all = itemsOf(d)
  if (s.kind === "clip") { const mine = all.filter((i) => i.kind === "clip" && d.view.clips[i.index]?.id === s.id), t = d.time; return mine.find((i) => t >= i.start && t < i.end) ?? mine[0] }
  if (s.kind === "layer") return all.find((i) => i.kind === "layer" && d.view.layers[i.index]?.id === s.id)
  if (s.kind === "music") return all.find((i) => i.kind === "audio" && (s.id ? i.address === s.id : i.address === d.view.music?.address))
  return undefined
}
export const choose = (d: Desk, i: Item) => d.select(i.kind === "clip" ? { kind: "clip", id: d.view.clips[i.index]!.id } : i.kind === "layer" ? { kind: "layer", id: d.view.layers[i.index]!.id } : { kind: "music", id: i.address })

/** Which sound that is, for `Desk.begin`. */
export const onlyOf = (i: Item | undefined) => i && ({ of: i.kind === "clip" ? "clips" : i.kind === "layer" ? "layers" : "audio", item: i.index } as const)
/** What the keys give at a second of the video, in dB. */
export const levelAt = (i: Item, t: number) => {
  const k = i.levels, s = t - i.zero; if (!k.length) return 0; if (s <= k[0]!.t) return k[0]!.db
  for (let n = 1; n < k.length; n++) if (s < k[n]!.t) { const a = k[n - 1]!, b = k[n]!; return a.db + (b.db - a.db) * (s - a.t) / (b.t - a.t) }
  return k[k.length - 1]!.db
}
const bent = (x: number, bend: number) => x <= 0 ? 0 : x >= 1 ? 1 : bend ? x ** (4 ** -bend) : x
/** How far its fades let it through at a second of the video, 0 to 1. */
export const fadeAt = (i: Item, t: number) => (i.up > 0 ? bent((t - i.start) / i.up, num(i.json.fadeInCurve, 0)) : 1) * (i.down > 0 ? bent((i.end - t) / i.down, num(i.json.fadeOutCurve, 0)) : 1)

/** The volume line lies between these, from the bottom of a wave to its top. */
const LOW = -42, HIGH = 12
export const heightOf = (db: number) => clamp((db - LOW) / (HIGH - LOW), 0, 1)
export const dbAt = (height: number) => { const db = LOW + clamp(height, 0, 1) * (HIGH - LOW); return db < LOW + 1 ? HUSH : db }

/** The steps for a pull on the volume line. Without keys the whole sound goes up or down, and with keys the two around the hand do. */
export const pull = (i: Item, t: number, by: number): ReadonlyArray<Step> => {
  if (!i.levels.length) return [step.set(`${i.address}.volume`, plain(written(clamp((i.db === -Infinity ? HUSH : i.db) + by, HUSH, 20)), i.kind))]
  const s = t - i.zero, k = i.levels, b = k.findIndex((x) => x.t > s), near = b < 0 ? [k.length - 1] : b === 0 ? [0] : [b - 1, b]
  return [levels(i, k.map((x, n) => near.includes(n) ? { ...x, db: clamp(x.db + by, HUSH, 20) } : x))]
}
/** 0 dB is what a clip and audio have without a setting. A layer is silent then. */
const plain = (v: string | number, kind: Item["kind"]) => v === "0dB" && kind !== "layer" ? null : v
export const levels = (i: Item, k: ReadonlyArray<Level>): Step => step.set(`${i.address}.levels`, k.length ? k.map((x) => ({ t: round(x.t), volume: written(x.db) })) : null)
/** A key at a second of the video, where the line is now. */
export const addKey = (i: Item, t: number): ReadonlyArray<Step> => { const at = round(t - i.zero); return i.levels.some((k) => Math.abs(k.t - at) < 0.01) ? [] : [levels(i, [...i.levels, { t: at, db: levelAt(i, t) }].sort((a, b) => a.t - b.t))] }
/** Moves key `n` to a second of the video, as far as its neighbours let it, and to another volume. */
export const moveKey = (i: Item, n: number, t: number, db: number): ReadonlyArray<Step> => { const k = i.levels, lo = k[n - 1] ? k[n - 1]!.t + 0.01 : i.start - i.zero, hi = k[n + 1] ? k[n + 1]!.t - 0.01 : i.end - i.zero; return [levels(i, k.map((x, m) => m === n ? { t: clamp(t - i.zero, lo, Math.max(lo, hi)), db: clamp(db, HUSH, 20) } : x))] }
export const dropKey = (i: Item, n: number): ReadonlyArray<Step> => [levels(i, i.levels.filter((_, m) => m !== n))]
export const volume = (i: Item, db: number): ReadonlyArray<Step> => [step.set(`${i.address}.volume`, plain(written(db), i.kind))]

/** How loud a file is at most over 1, 8, 64 and 512 steps of 10 ms, so a wave takes as long to draw however far away it is. */
const heaps = new WeakMap<Float32Array, { readonly top: number; readonly by: ReadonlyArray<Float32Array> }>()
const heapOf = (l: Float32Array) => {
  let h = heaps.get(l); if (h) return h
  const by = [l]; for (let n = 0; n < 3; n++) { const a = by[n]!, b = new Float32Array(Math.ceil(a.length / 8)); for (let i = 0; i < a.length; i++) if (a[i]! > b[i >> 3]!) b[i >> 3] = a[i]!; by.push(b) }
  let top = 1e-7; for (const x of by[3]!) if (x > top) top = x
  heaps.set(l, h = { top: Math.sqrt(top), by }); return h
}
/** Draws the wave of a sound as loud as it's heard: with its volume, its keys and its fades. `x` is where second `t0` of the video is, and a second is `z` wide. */
export const drawWave = (g: CanvasRenderingContext2D, i: Item, l: Float32Array | undefined, x: (t: number) => number, z: number, top: number, tall: number, width: number) => {
  if (!l?.length) return
  const a = Math.max(0, Math.floor(x(i.start))), b = Math.min(width, Math.ceil(x(i.end))), mid = top + tall / 2, heap = heapOf(l), max = heap.top, wide = i.rate / z * 100, deep = wide > 1024 ? 3 : wide > 128 ? 2 : wide > 16 ? 1 : 0, own = heap.by[deep]!, each = 100 / 8 ** deep, t0 = i.start - x(i.start) / z, base = i.db === -Infinity ? 0 : 10 ** (i.db / 20), up: number[] = []
  if (b <= a) return
  for (let p = a; p <= b; p++) {
    const t = t0 + p / z, one = (i.loops ? (t - i.start) % i.loops : t - i.start) * i.rate + i.from, k = Math.max(0, Math.floor(one * each)), n = Math.min(own.length - 1, Math.max(k, Math.floor((one + i.rate / z) * each))); let m = 0
    for (let q = k; q <= n; q++) if (own[q]! > m) m = own[q]!
    // The root of the root brings soft parts out, as tracks of sound are usually drawn.
    up.push(Math.max(0.5, Math.min(1, (Math.sqrt(m) / max * base * 10 ** (levelAt(i, t) / 20) * fadeAt(i, t)) ** 0.7) * tall / 2))
  }
  g.beginPath(); g.moveTo(a, mid - up[0]!); up.forEach((h, n) => g.lineTo(a + n, mid - h)); for (let n = up.length - 1; n >= 0; n--) g.lineTo(a + n, mid + up[n]!); g.closePath(); g.fill()
}
/** Draws the volume line, with its keys as points when `keys` says so. */
export const drawLine = (g: CanvasRenderingContext2D, i: Item, x: (t: number) => number, top: number, tall: number, width: number, colour: string, back: string, keys: boolean) => {
  const y = (t: number) => top + tall * (1 - heightOf((i.db === -Infinity ? HUSH : i.db) + levelAt(i, t))), stops = [Math.max(i.start, i.start - x(i.start) / 1e9), ...i.levels.map((k) => k.t + i.zero).filter((t) => t > i.start && t < i.end), i.end]
  g.strokeStyle = colour; g.lineWidth = 1.5; g.beginPath(); stops.forEach((t, n) => n ? g.lineTo(clamp(x(t), -1e4, width + 1e4), y(t)) : g.moveTo(clamp(x(t), -1e4, width + 1e4), y(t))); g.stroke()
  if (keys) for (const k of i.levels) { const t = k.t + i.zero; if (t < i.start - 0.001 || t > i.end + 0.001) continue; g.beginPath(); g.arc(x(t), y(t), 4, 0, 7); g.fillStyle = back; g.fill(); g.stroke() }
}
export const lineY = (i: Item, t: number, top: number, tall: number) => top + tall * (1 - heightOf((i.db === -Infinity ? HUSH : i.db) + levelAt(i, t)))

/** Seconds of a transition for sound, when there's room for it. */
const CROSS = 1
/** Resolve's own transition for sound on the end or the start of a piece of audio that's nearest to a second of the video: of `only` when that's one, or of any.
 *  Where two pieces meet, each goes on under the other as far as its file has more, and they cross equally loud. Without more of the file, one goes out before the
 *  other comes in, and so does an end by itself. */
export const crossfade = (d: Desk, t: number, only?: Item): ReadonlyArray<Step> => {
  const all = itemsOf(d).filter((i) => i.kind === "audio"), mine = only?.kind === "audio" ? all.filter((i) => i.key === only.key) : all, frame = 1 / d.view.fps, set = (i: Item, k: string, v: unknown) => step.set(`${i.address}.${k}`, v)
  let at: { item: Item; end: boolean; off: number } | undefined; for (const item of mine) for (const end of [false, true]) { const off = Math.abs((end ? item.end : item.start) - t); if (!at || off < at.off) at = { item, end, off } } if (!at) return []
  const { item, end } = at, other = all.find((i) => i !== item && i.track === item.track && Math.abs(end ? i.start - item.end : i.end - item.start) < frame), into = (i: Item, long: number) => [set(i, "fadeIn", round(Math.min(long, i.long - i.down))), set(i, "fadeInCurve", 0.5)], out = (i: Item, long: number) => [set(i, "fadeOut", round(Math.min(long, i.long - i.up))), set(i, "fadeOutCurve", 0.5)]
  if (!other) return end ? out(item, Math.min(CROSS, item.long / 2)) : into(item, Math.min(CROSS, item.long / 2))
  const [a, b] = end ? [item, other] : [other, item], more = a.loops ? CROSS : ((d.facts.get(a.src)?.seconds ?? 0) - a.from) / a.rate - a.long, half = Math.floor(Math.min(CROSS / 2, more, b.from / b.rate, a.long / 2, b.long / 2) * d.view.fps + 1e-6) / d.view.fps
  if (half < frame) return [...out(a, Math.min(CROSS / 2, a.long / 2)), ...into(b, Math.min(CROSS / 2, b.long / 2))]
  // Both stay on their track, or the one that begins earlier now would go to another with room.
  const start = (i: Item) => num(i.json.start, 0), until = round(start(a) + a.long + half), from = round(start(b) - half)
  return [set(a, "track", a.track), set(b, "track", b.track), set(a, "end", until), ...out(a, half * 2), set(b, "start", from), set(b, "in", round(b.from - half * b.rate)), ...(typeof b.json.end === "number" ? [] : [set(b, "end", round(start(b) + b.long))]), ...into(b, half * 2), ...(b.levels.length ? [levels(b, b.levels.map((k) => ({ ...k, t: k.t + half })))] : [])]
}

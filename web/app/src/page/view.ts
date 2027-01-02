// The open timeline as the page needs it: worked out again from the core after every change, never changed by hand.
import type { Core, Place, Recording, Word } from "../../../core/core.ts"

export type Json = Record<string, unknown>
export interface Document { readonly size?: readonly [number, number]; readonly clips: ReadonlyArray<Json>; readonly layers?: ReadonlyArray<Json>; readonly audio?: ReadonlyArray<Json>; readonly words?: Record<string, string>; readonly tracks?: ReadonlyArray<Json>; readonly markers?: ReadonlyArray<Json> }

export interface Clip { readonly index: number; readonly id: string; readonly address: string; readonly src: string; readonly in: number; readonly out: number; readonly zoom: number; readonly struck: ReadonlyArray<readonly [number, number]>; readonly json: Json }
/** What's left of a clip between two struck parts. `from` and `to` are seconds of its file. */
export interface Piece { readonly key: string; readonly clip: Clip; readonly part: number; readonly head: boolean; readonly tail: boolean; readonly start: number; readonly end: number; readonly from: number; readonly to: number; readonly rate: number }
export type Spot = "top" | "center" | "bottom"
export interface Layer { readonly index: number; readonly id: string; readonly address: string; readonly kind: "title" | "picture" | "captions" | "other"; readonly text: string; readonly at: Spot; readonly start: number; readonly end: number; readonly json: Json }

export interface Sound { readonly index: number; readonly id: string; readonly address: string; readonly start: number; readonly end: number; readonly json: Json }

export interface View {
  readonly doc: Document
  readonly clips: ReadonlyArray<Clip>
  readonly pieces: ReadonlyArray<Piece>
  readonly layers: ReadonlyArray<Layer>
  /** What's in `audio`. */
  readonly sounds: ReadonlyArray<Sound>
  readonly music: { readonly address: string; readonly volume: number; readonly duck: boolean; readonly json: Json } | undefined
  readonly voice: number
  readonly seconds: number
  readonly fps: number
  /** The text of the video, struck words and all, and the recordings they were said in. */
  readonly words: ReadonlyArray<Word>
  readonly recordings: ReadonlyArray<Recording>
  /** A name for every row of the text that stays its own when rows come and go around it. */
  readonly keys: ReadonlyArray<string>
  readonly rows: ReadonlyMap<string, number>
}

/** Loudness as a number: 0.5, or decibels such as "-17dB". */
export const gain = (v: unknown, other: number) => typeof v === "number" ? v : typeof v === "string" && /dB$/i.test(v) ? 10 ** (parseFloat(v) / 20) : other
const num = (v: unknown, other: number) => typeof v === "number" ? v : other
const str = (v: unknown, other = "") => typeof v === "string" ? v : other
/** What a title says first, for its name on the timeline. */
const pageName = (html: string) => { const m = /data-name="[^"]*"[^>]*?(?:data-text="([^"]*)"[^>]*)?>([^<]*)/.exec(html); return (m?.[1] || m?.[2] || html.replace(/<style[\s\S]*?<\/style>|<[^>]*>/gi, " ").trim().split(/\s+/).join(" ").slice(0, 60) || "Title").replace(/&amp;/g, "&").replace(/&(lt|gt|quot);/g, (_, x: string) => ({ lt: "<", gt: ">", quot: '"' })[x]!) }
const address = (list: string, i: number, item: Json) => str(item.id) || `${list}[${i}]`
const KINDS: Record<string, Layer["kind"]> = { text: "title", image: "picture", captions: "captions" }

/** Nothing is in it yet, other than the moment of black that stands in for a first clip. */
export const isEmpty = (v: View) => !v.layers.length && !v.doc.audio?.length && v.doc.clips.every((c) => !c.src && !c.color)

/** `before` is the view it takes the place of: what stays the same is taken over from it. */
export const viewOf = (core: Core, seconds: (src: string) => number, before?: View): View => {
  const doc = JSON.parse(core.text()) as Document, places = core.places(), answer = core.answer!
  const clips = doc.clips.map((json, index): Clip => ({ index, json, id: str(json.id, `clips[${index}]`), address: address("clips", index, json), src: str(json.src), in: num(json.in, 0), out: num(json.out, num(json.duration, seconds(str(json.src)))), zoom: num(json.zoom, 1), struck: (json.struck as Clip["struck"] | undefined) ?? [] }))
  const pieces = places.clips.map((p, i): Piece => {
    const clip = clips[p.item]!, head = places.clips[i - 1]?.item !== p.item, tail = places.clips[i + 1]?.item !== p.item
    let part = 0; for (let k = i - 1; places.clips[k]?.item === p.item; k--) part++
    return { key: `${clip.id} ${part}`, clip, part, head, tail, start: p.start, end: p.end, from: p.from, to: p.to, rate: p.end > p.start && p.to > p.from ? (p.to - p.from) / (p.end - p.start) : 1 }
  })
  const layers = (doc.layers ?? []).map((json, index): Layer => { const p: Place | undefined = places.layers[index], at = str(json.at, "bottom"); return { index, json, id: str(json.id, `layers[${index}]`), address: address("layers", index, json), kind: KINDS[str(json.type)] ?? "other", text: str(json.text, str(json.src, json.type === "adjustment" ? "Adjustment clip" : json.type === "html" ? pageName(str(json.html)) : str(json.type))), at: at === "top" || at === "center" ? at : "bottom", start: p?.start ?? 0, end: p?.end ?? 0 } })
  const sounds = (doc.audio ?? []).map((json, index): Sound => { const p: Place | undefined = places.audio[index]; return { index, json, id: str(json.id, `audio[${index}]`), address: address("audio", index, json), start: p?.start ?? 0, end: p?.end ?? 0 } })
  const k = (doc.audio ?? []).findIndex((a) => !a.voice), song = doc.audio?.[k]
  const text = core.words(), words: Word[] = new Array(text.length), old = before?.words; let same = old?.length === text.length
  for (let i = 0; i < text.length; i++) { const w = words[i] = text.word(i), o = same ? old![i]! : undefined; if (o && (o.word !== w.word || o.recording !== w.recording)) same = false }
  // The names hang on the order alone, and most edits leave that as it is.
  const keys = same ? before!.keys as string[] : new Array<string>(text.length), rows = same ? before!.rows as Map<string, number> : new Map<string, number>()
  if (!same) for (let i = 0; i < text.length; i++) { const w = words[i]!, name = `${w.recording}.${w.word}`; let key = name; for (let n = 2; rows.has(key); n++) key = `${name}#${n}`; keys[i] = key; rows.set(key, i) }
  return { doc, clips, pieces, layers, sounds, music: song && { address: address("audio", k, song), volume: gain(song.volume, 1), duck: !!song.duck, json: song }, voice: gain(doc.clips.find((c) => c.volume !== undefined)?.volume, 1), seconds: answer.seconds, fps: answer.fps, words, recordings: text.recordings, keys, rows }
}

export const pieceAt = (v: View, t: number) => { let lo = 0, hi = v.pieces.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (v.pieces[m]!.start <= t + 1e-6) lo = m; else hi = m - 1 } return v.pieces[lo] }
/** The moment of a file that's on at `t`. */
export const fileTime = (v: View, t: number) => { const p = pieceAt(v, t); return p && { clip: p.clip, src: p.clip.src, t: p.from + (Math.min(t, p.end) - p.start) * p.rate } }
/** Where a moment of a file plays, nearest to `t` when it plays more than once. When it's cut, the join that took its place. */
export const timeOf = (v: View, src: string, s: number, t: number) => {
  let there: number | undefined, best = 0, off = Infinity
  for (const p of v.pieces) {
    if (p.clip.src !== src) continue
    if (s >= p.from - 1e-6 && s < p.to) { const x = p.start + (s - p.from) / p.rate; if (there === undefined || Math.abs(x - t) < Math.abs(there - t)) there = x }
    const d = s < p.from ? p.from - s : s - p.to; if (d < off) { off = d; best = s < p.from ? p.start : p.end }
  }
  return there ?? best
}

/** How far each end of a piece can go: to what the file has, and not into footage that a neighbour from the same file shows. */
export const limits = (v: View, p: Piece, side: "in" | "out", seconds: number): readonly [number, number] => {
  const least = 0.1 * p.rate, all = v.pieces.filter((q) => q !== p && q.clip.src === p.clip.src)
  if (side === "in") return [Math.max(0, ...all.filter((q) => q.to <= p.from + 1e-3).map((q) => q.to)), p.to - least]
  return [p.from + least, Math.min(seconds, ...all.filter((q) => q.from >= p.to - 1e-3).map((q) => q.from))]
}

/** The words of a recording in the order they were said, for snapping an edge to the quiet between them. */
export const spoken = (v: View) => {
  const all = new Map<string, Array<Word>>()
  for (const w of v.words) { const src = v.recordings[w.recording]!.src; let l = all.get(src); if (!l) all.set(src, l = []); l[w.word] = w }
  return all
}
export const snap = (words: ReadonlyArray<Word> | undefined, side: "in" | "out", s: number, reach: number) => {
  if (!words?.length) return undefined
  let lo = 0, hi = words.length; while (lo < hi) { const m = (lo + hi) >> 1; if ((words[m]?.to ?? 0) > s) hi = m; else lo = m + 1 }
  let best: number | undefined, off = reach
  for (const k of [lo - 1, lo, lo + 1]) {
    const w = words[k]; if (!w) continue
    const before = words[k - 1]?.to ?? 0, after = words[k + 1]?.from ?? w.to + 1, x = side === "in" ? w.from - Math.min(0.1, (w.from - before) / 2) : w.to + Math.min(0.14, (after - w.to) / 2)
    if (Math.abs(x - s) < off) { off = Math.abs(x - s); best = x }
  }
  return best
}

/** Rows that stand together, as the core wants them: a recording, a clip when it's used more than once, and stretches of words. */
export const stretchesOf = (v: View, rows: Iterable<number>) => {
  const all = new Map<string, { src: string; clip: number | undefined; words: Array<[number, number]> }>(), twice = new Map<string, boolean>()
  for (const i of rows) {
    const w = v.words[i]!, src = v.recordings[w.recording]!.src
    if (!twice.has(src)) twice.set(src, v.keys.some((k) => k.startsWith(`${w.recording}.`) && k.includes("#")))
    const clip = twice.get(src) ? w.clip : undefined, key = `${src} ${clip}`, x = all.get(key) ?? { src, clip, words: [] }, last = x.words[x.words.length - 1]; all.set(key, x)
    if (last && last[1] === w.word - 1) last[1] = w.word; else x.words.push([w.word, w.word])
  }
  return [...all.values()]
}

/** Where a new part of the text begins. It hangs on the recording alone, so an edit leaves the other parts as they are. */
export const breaks = (words: ReadonlyArray<Word>, texts: ReadonlyArray<string>) => {
  const at = new Set<number>(); let n = 0
  for (let k = 0; k < words.length; k++) {
    const w = words[k]; n++; if (!w) continue
    const over = /[.!?…]["”»)]*$/.test(texts[k] ?? "")
    if (over && (w.pause > 1.1 && n >= 14 || w.pause > 0.45 && n >= 45 || n >= 80) || n >= 150 && w.pause > 0.25 || n >= 220) { at.add(k + 1); n = 0 }
  }
  return at
}

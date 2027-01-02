// The media pool: every file of a project, also what the video doesn't show yet, in bins. The timeline's `bins` keeps it, so it's saved, undone and shared like
// everything else. The functions here only work out the next `bins`. `Pool` is what the page can ask of the files themselves.
import { type Facts, type Happened, type Step, step } from "../../../core/core.ts"
import type { Json, View } from "../page/view.ts"
import type { Chosen, MediaFile, Ref } from "./Footage.ts"

export interface Mark { readonly in?: number; readonly out?: number }
/** `name` is what the page calls it, `in` and `out` the part that's marked for the next edit. While picture and sound are marked apart, `split` has both, and
 *  `in` and `out` are where the first of them begins and the last one ends. */
export interface Pooled { readonly name?: string; readonly in?: number; readonly out?: number; readonly split?: { readonly video: Mark; readonly audio: Mark }; /** Colours of its flags. Everything in the video that shows the file has them. */ readonly flags?: ReadonlyArray<string> }
/** A part of a file that lies in the pool like one of its own. Its marks count from its own start. */
export interface Sub extends Omit<Pooled, "name" | "flags"> { readonly of: string; readonly name: string; readonly start: number; readonly end: number }
export interface Bin { readonly id: string; readonly name?: string; readonly in?: string; readonly files?: Readonly<Record<string, Pooled>>; readonly subclips?: Readonly<Record<string, Sub>> }
export const MASTER = "master"

/** Whether a file can be shown: it's here, its smaller copy is being made because the browser can't show the file itself, it waits for a yes to the
 *  browser, it isn't where it was, or it can't be shown here at all. */
export type State = "here" | "making" | "asks" | "gone" | "broken"
/** A file somebody chose, and the folders it lay in when a whole folder came. */
export interface Brought { readonly chosen: Chosen; readonly folders?: ReadonlyArray<string> }
/** `sound` is the file that's heard. `file` is the one that's seen, which is only a smaller `copy` when the browser can't show it itself. */
export interface Held { readonly file: MediaFile; readonly copy: boolean; readonly sound: MediaFile; readonly light: MediaFile | undefined; readonly facts: Facts; /** The seconds of it that a subclip has. */ readonly part?: readonly [number, number] }
export interface Pool {
  readonly known: (src: string) => { readonly ref: Ref; readonly facts: Facts } | undefined
  readonly state: (src: string) => State
  /** The file itself and its smaller copy, for a viewer of its own. */
  readonly held: (src: string) => Held | undefined
  /** Lets the person choose files, or a whole folder, and puts them into a bin. */
  readonly choose: (bin: string, folder?: boolean) => void
  readonly bring: (files: ReadonlyArray<Brought>, bin: string) => void
  /** Lets the person show where a missing file is now. */
  readonly find: (src: string) => void
}

/** The bins as the timeline has them, with the first one always there. */
export const binsOf = (doc: object): ReadonlyArray<Bin> => { const all = (doc as { bins?: ReadonlyArray<Bin> }).bins ?? []; return all.some((b) => b.id === MASTER) ? all : [{ id: MASTER, files: {} }, ...all] }
/** Names of files that something in the video shows or plays. */
export const usedIn = (doc: { readonly clips: ReadonlyArray<Json>; readonly layers?: ReadonlyArray<Json>; readonly audio?: ReadonlyArray<Json>; readonly words?: Record<string, string> }) => {
  const all = new Set<string>()
  for (const x of [...doc.clips, ...doc.layers ?? [], ...doc.audio ?? []]) for (const k of ["src", "sound", "of"]) if (typeof x[k] === "string" && x.type !== "html" && !(x.type === "captions" && k === "src")) all.add(x[k])
  for (const a of Object.keys(doc.words ?? {})) all.add(a)
  return all
}
/** The bin a bin lies in. One that lies in itself, or in one that's gone, lies in the first. */
export const parentOf = (bins: ReadonlyArray<Bin>, id: string): string => {
  const up = (x: string) => { const p = bins.find((b) => b.id === x)?.in; return p && p !== x && bins.some((b) => b.id === p) ? p : MASTER }
  const seen = new Set([id]); for (let p = up(id); p !== MASTER; p = up(p)) { if (seen.has(p)) return MASTER; seen.add(p) } return up(id)
}
/** From the first bin down to this one. */
export const pathOf = (bins: ReadonlyArray<Bin>, id: string): ReadonlyArray<Bin> => { const all: Bin[] = []; for (let x = id; x !== MASTER; x = parentOf(bins, x)) { const b = bins.find((b) => b.id === x); if (!b) break; all.unshift(b) } return [bins.find((b) => b.id === MASTER)!, ...all] }
export const binName = (b: Bin) => b.id === MASTER ? "Master" : b.name || "Bin"

export interface Item { readonly src: string; readonly name: string; readonly bin: string; readonly in: number | undefined; readonly out: number | undefined; readonly split?: Pooled["split"]; readonly flags?: ReadonlyArray<string>; /** What it's a part of, when it's a subclip. */ readonly sub?: Sub }
const leaf = (n: string) => n.replace(/^.*[\\/]/, "")
/** All files of the project with the bin they lie in. What the video uses and no bin has lies in the first one. */
export const itemsOf = (doc: Parameters<typeof usedIn>[0]): ReadonlyArray<Item> => {
  const all = new Map<string, Item>()
  for (const b of binsOf(doc)) for (const [src, p] of Object.entries(b.files ?? {})) if (!all.has(src)) all.set(src, { src, name: p.name || leaf(src), bin: b.id, in: p.in, out: p.out, ...(p.split ? { split: p.split } : {}), ...(p.flags ? { flags: p.flags } : {}) })
  for (const b of binsOf(doc)) for (const [src, s] of Object.entries(b.subclips ?? {})) { const flags = all.get(s.of)?.flags; all.set(src, { src, name: s.name, bin: b.id, in: s.in, out: s.out, sub: s, ...(s.split ? { split: s.split } : {}), ...(flags ? { flags } : {}) }) }
  for (const src of usedIn(doc)) if (!all.has(src)) all.set(src, { src, name: leaf(src), bin: MASTER, in: undefined, out: undefined })
  return [...all.values()]
}
/** Where a file is used: the start of every stretch that shows or plays it, in seconds of the video. */
export const usesOf = (v: View, src: string): ReadonlyArray<number> => {
  const all = v.pieces.filter((p) => p.head && (p.clip.src === src || p.clip.json.sound === src)).map((p) => p.start)
  for (const l of v.layers) if (l.json.src === src) all.push(l.start)
  for (const a of v.doc.audio ?? []) if (a.src === src) all.push((typeof a.start === "number" ? a.start : 0) + (v.pieces.find((p) => p.head && p.clip.id === a.clip)?.start ?? 0))
  return [...new Set(all.map((t) => Math.round(t * 100) / 100))].sort((a, b) => a - b)
}

/** What a name in the pool stands for when it's a subclip's. */
export const subOf = (doc: object, src: string): Sub | undefined => { if (!src.includes("#")) return undefined; for (const b of binsOf(doc)) { const s = b.subclips?.[src]; if (s) return s } return undefined }
/** Puts a new subclip into a bin, under a name that nothing else in the pool has. */
export const subclip = (bins: ReadonlyArray<Bin>, s: Sub, bin: string): { readonly bins: ReadonlyArray<Bin>; readonly id: string } => { const had = (n: string) => bins.some((b) => b.files?.[n] || b.subclips?.[n]); let i = 1; while (had(`${s.of}#${i}`)) i++; const id = `${s.of}#${i}`, to = bins.some((b) => b.id === bin) ? bin : MASTER; return { id, bins: bins.map((b) => b.id === to ? { ...b, subclips: { ...b.subclips, [id]: s } } : b) } }

const without = (b: Bin, gone: ReadonlySet<string>): Bin => {
  const keep = <A>(r: Readonly<Record<string, A>>) => Object.fromEntries(Object.entries(r).filter(([f]) => !gone.has(f))), has = (r: object | undefined) => !!r && Object.keys(r).some((f) => gone.has(f)); if (!has(b.files) && !has(b.subclips)) return b
  const { subclips, ...rest } = b, left = subclips && keep(subclips); return { ...rest, ...(b.files ? { files: keep(b.files) } : {}), ...(left && Object.keys(left).length ? { subclips: left } : {}) }
}
/** Puts files into a bin, out of the one they were in, with what's known about them. */
export const put = (bins: ReadonlyArray<Bin>, files: ReadonlyArray<string>, bin: string): ReadonlyArray<Bin> => {
  const subs = Object.fromEntries(files.flatMap((f) => { const s = bins.find((b) => b.subclips?.[f])?.subclips?.[f]; return s ? [[f, s] as const] : [] })), about = Object.fromEntries(files.filter((f) => !subs[f]).map((f) => [f, bins.find((b) => b.files?.[f])?.files?.[f] ?? {}])), gone = new Set(files), to = bins.some((b) => b.id === bin) ? bin : MASTER
  return bins.map((b) => { const c = without(b, gone); return c.id === to ? { ...c, files: { ...c.files, ...about }, ...(Object.keys(subs).length ? { subclips: { ...c.subclips, ...subs } } : {}) } : c })
}
/** Changes what's known about a file. `undefined` forgets a setting. */
export const about = (bins: ReadonlyArray<Bin>, src: string, more: { readonly [K in keyof Pooled]?: Pooled[K] | undefined }): ReadonlyArray<Bin> => {
  const all = bins.some((b) => b.files?.[src] || b.subclips?.[src]) ? bins : put(bins, [src], MASTER), next = <A extends object>(f: A) => Object.fromEntries(Object.entries({ ...f, ...more }).filter(([, v]) => v !== undefined && v !== ""))
  return all.map((b) => { const f = b.files?.[src], s = b.subclips?.[src]; return s ? { ...b, subclips: { ...b.subclips, [src]: next(s) as unknown as Sub } } : f ? { ...b, files: { ...b.files, [src]: next(f) } } : b })
}
export const drop = (bins: ReadonlyArray<Bin>, files: ReadonlyArray<string>) => { const gone = new Set(files); return bins.map((b) => without(b, gone)) }
export const make = (bins: ReadonlyArray<Bin>, name: string, parent: string): { readonly bins: ReadonlyArray<Bin>; readonly id: string } => { let i = 1; while (bins.some((b) => b.id === `bin-${i}`)) i++; const id = `bin-${i}`; return { id, bins: [...bins, { id, name, ...(parent === MASTER ? {} : { in: parent }), files: {} }] } }
export const call = (bins: ReadonlyArray<Bin>, id: string, name: string) => bins.map((b) => b.id === id ? { ...b, name } : b)
export const nest = (bins: ReadonlyArray<Bin>, id: string, parent: string) => id === parent || pathOf(bins, parent).some((b) => b.id === id) ? bins : bins.map((b) => { if (b.id !== id) return b; const { in: _, ...rest } = b; return parent === MASTER ? rest : { ...rest, in: parent } })
/** Takes a bin away. What was in it, files and bins, goes to where it lay. */
export const dissolve = (bins: ReadonlyArray<Bin>, id: string): ReadonlyArray<Bin> => {
  const up = parentOf(bins, id), was = bins.find((b) => b.id === id), files = [...Object.keys(was?.files ?? {}), ...Object.keys(was?.subclips ?? {})]
  return put(bins, files, up).filter((b) => b.id !== id).map((b) => { if (b.in !== id) return b; const { in: _, ...rest } = b; return up === MASTER ? rest : { ...rest, in: up } })
}
/** The bin for folders inside `bin`, making those that aren't there yet. */
export const folder = (bins: ReadonlyArray<Bin>, names: ReadonlyArray<string>, bin: string) => { let all = bins, at = bin; for (const n of names) { const there = all.find((b) => b.id !== MASTER && b.name === n && parentOf(all, b.id) === at); if (there) at = there.id; else ({ bins: all, id: at } = make(all, n, at)) } return { bins: all, id: at } }
/** The timeline with everything it uses in a bin, so that a file stays in the pool once nothing shows it any more. */
export const gathered = (text: string): string => {
  try { const doc = JSON.parse(text) as Parameters<typeof usedIn>[0], bins = binsOf(doc), had = new Set(bins.flatMap((b) => Object.keys(b.files ?? {}))), more = [...usedIn(doc)].filter((n) => !had.has(n)); return more.length ? JSON.stringify({ ...doc, bins: put(bins, more, MASTER) }) : text } catch { return text }
}
/** A video's history as if files that came from another video of its project had always been in its pool. What's undone then fits the timeline that has them. */
export const asAlways = (past: ReadonlyArray<Happened>, refs: Readonly<Record<string, unknown>>, into: (bins: ReadonlyArray<Bin>) => ReadonlyArray<Bin>): ReadonlyArray<Happened> => {
  const was: Record<string, (v: unknown) => unknown> = { files: (v) => ({ ...v as object | undefined, ...refs }), bins: (v) => into(binsOf(v ? { bins: v } : {})) }
  return past.map((x) => "hunks" in x ? { ...x, hunks: x.hunks.map((h) => { const f = was[h.key]; return f ? { ...h, old: [f(h.old[0])], new: [f(h.new[0])] } : h }) } : x)
}
/** A bin with other names for its files, and for what its subclips are parts of. */
const binAs = (b: Bin, to: (n: string) => string): Bin => { const all = <A>(r: Readonly<Record<string, A>>, k: (n: string) => string, f: (v: A) => A = (v) => v) => Object.fromEntries(Object.entries(r).map(([n, v]) => [k(n), f(v)])); return { ...b, ...(b.files ? { files: all(b.files, to) } : {}), ...(b.subclips ? { subclips: all(b.subclips, (n) => n, (s) => ({ ...s, of: to(s.of) })) } : {}) } }
/** The steps that write another name for a file everywhere in the timeline, as when it was found somewhere else. */
export const renamed = (doc: Parameters<typeof usedIn>[0], from: string, to: string): ReadonlyArray<Step> => {
  const item = (x: Json): Json => { let y = x; for (const k of ["src", "sound", "of"]) if (y[k] === from) y = { ...y, [k]: to }; return y }, keys = <A>(r: Readonly<Record<string, A>>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k === from ? to : k, v])), steps: Step[] = []
  for (const list of ["clips", "layers", "audio"] as const) { const was = doc[list], now = was?.map(item); if (now?.some((x, i) => x !== was![i])) steps.push(step.set(list, now)) }
  for (const k of ["words", "files"] as const) { const was = (doc as { readonly words?: Record<string, unknown>; readonly files?: Record<string, unknown> })[k]; if (was && from in was) steps.push(step.set(k, keys(was))) }
  steps.push(step.set("bins", binsOf(doc).map((b) => binAs(b, (n) => n === from ? to : n)))); return steps
}
/** The timeline with other names for its files, all at once. Names of small files, such as transcripts, count too. */
export const relabelled = (text: string, names: ReadonlyMap<string, string>): string => {
  const to = (n: unknown) => typeof n === "string" ? names.get(n) ?? n : n, doc = JSON.parse(text) as Record<string, unknown>, keys = (r: unknown, f: (v: unknown) => unknown = (v) => v) => Object.fromEntries(Object.entries(r as object).map(([k, v]) => [to(k), f(v)]))
  const item = (x: Json): Json => { const y = { ...x }; for (const k of ["src", "sound", "of", "font"]) if (k in y) y[k] = to(y[k]); if ("look" in y) y.look = look(y.look); if ("grade" in y) y.grade = tables(y.grade) as Json; return y }, look = (l: unknown) => typeof l === "string" ? to(l) : { ...l as Json, ...((l as Json).name ? { name: to((l as Json).name) } : {}) }
  /** Every colour table that a grade names, in whichever node. */
  const tables = (g: unknown): unknown => Array.isArray(g) ? g.map(tables) : g && typeof g === "object" ? Object.fromEntries(Object.entries(g).map(([k, v]) => [k, k === "lut" ? to(v) : tables(v)])) : g
  for (const k of ["clips", "layers", "audio"]) if (doc[k]) doc[k] = (doc[k] as Json[]).map(item); if (doc.look) doc.look = look(doc.look); if (doc.words) doc.words = keys(doc.words, to); if (doc.files) doc.files = keys(doc.files); if (doc.bins) doc.bins = (doc.bins as Bin[]).map((b) => binAs(b, (n) => names.get(n) ?? n))
  if (doc.fonts) doc.fonts = Object.fromEntries(Object.entries(doc.fonts as object).map(([k, v]) => [k, typeof v === "string" ? to(v) : Object.fromEntries(Object.entries(v as object).map(([w, f]) => [w, to(f)]))])); return JSON.stringify(doc)
}

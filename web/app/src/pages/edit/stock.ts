// What the Media tab and the source viewer share: what's chosen in the pool, and which part of a file the next edit takes.
import type { Desk } from "../../page/desk.ts"
import type { Half, Where } from "../../page/cutter.ts"
import { loud } from "../../page/smalls.ts"
import { ink } from "../../page/timeline.ts"
import { type Item, type Mark, about, binsOf, itemsOf, subOf } from "../../services/Pool.ts"
import type { Room } from "../room.ts"
import { step } from "../../../../core/core.ts"
import { type How, type Take, place } from "./place.ts"

/** How long a picture stays when nobody says. */
export const STILL = 5
export interface Stock { /** Chosen in the pool, in the order they lie there. */ chosen: ReadonlyArray<string>; /** Open in the source viewer, and where its playhead stands. */ open: string | undefined; at: number; /** Opened before, the newest first. */ recent: ReadonlyArray<string>; /** Whether keys go to the source viewer, and whether edits take what's in it. */ source: boolean; from: "pool" | "source"; readonly ears: Set<() => void> }
const all = new WeakMap<Desk, Stock>()
export const stock = (d: Desk): Stock => { let s = all.get(d); if (!s) all.set(d, s = { chosen: [], open: undefined, at: 0, recent: [], source: false, from: "pool", ears: new Set() }); return s }
export const change = (d: Desk, s: Partial<Omit<Stock, "ears">>) => { Object.assign(stock(d), s); for (const f of [...stock(d).ears]) f() }
export const onStock = (d: Desk, f: () => void) => { stock(d).ears.add(f); return () => void stock(d).ears.delete(f) }
export const openSource = (d: Desk, src: string, at?: number) => change(d, { open: src, at: at ?? itemOf(d, src)?.in ?? 0, source: true, from: "source", recent: [src, ...stock(d).recent.filter((x) => x !== src)].slice(0, 12) })

export const itemOf = (d: Desk, src: string): Item | undefined => itemsOf(d.view.doc).find((i) => i.src === src)
export const kindOf = (room: Room, src: string): Take["kind"] => { const k = room.pool.known(src)?.facts.kind; return k === "sound" || k === "picture" ? k : "video" }
/** The marked part of a file, or all of it. */
export const takeOf = (room: Room, src: string): Take | undefined => {
  const f = room.pool.known(src)?.facts, i = itemOf(room.desk, src), state = room.pool.state(src); if (!f || !i || state === "gone" || state === "asks") return undefined
  const kind = kindOf(room, src), seconds = kind === "picture" ? Infinity : f.seconds ?? 0, s = stock(room.desk), part = (m: Mark): readonly [number, number] => [m.in ?? 0, Math.min(seconds, m.out ?? seconds)]
  // Only a file with both can have them apart.
  const both = i.split && kind === "video" && !!f.sound, m: Mark = i.split && !both ? i.split[kind === "sound" ? "audio" : "video"] : { ...(i.in === undefined ? {} : { in: i.in }), ...(i.out === undefined ? {} : { out: i.out }) }, [a, b] = part(m)
  // A subclip's own marks count from where it begins in the file.
  const o = i.sub?.start ?? 0, near = (m: Mark) => { if (!isSet(m)) return undefined; const [a, b] = part(m); return [a + o, b + o] as const }
  return { src: i.sub?.of ?? src, kind, in: kind === "picture" ? 0 : a + o, out: kind === "picture" ? (i.out ?? STILL) - (i.in ?? 0) : b + o, seconds, sound: !!f.sound, at: s.open === src ? s.at + o : undefined, ...(i.sub ? { within: [i.sub.start, i.sub.end] as const } : {}), ...(both ? { parts: { video: near(i.split!.video), audio: near(i.split!.audio) } } : {}) }
}
export const isSet = (m: Mark) => m.in !== undefined || m.out !== undefined
/** In and Out of a file's picture and of its sound. */
export const marksOf = (i: Item | undefined): { readonly video: Mark; readonly audio: Mark } => { const m = { in: i?.in, out: i?.out } as Mark; return i?.split ?? { video: m, audio: m } }
/** Marks a file, or only its picture or its sound. In and Out that don't fit together any more let go of the older one. */
export const markFile = (d: Desk, src: string, m: { in?: number | undefined; out?: number | undefined }, only?: Half) => {
  const was = marksOf(itemOf(d, src)), next = (o: Mark): Mark => { const n = { ...o, ...m }; if (n.in !== undefined && n.out !== undefined && n.in >= n.out) { if (m.in !== undefined) delete n.out; else delete n.in } return JSON.parse(JSON.stringify(n)) as Mark }
  const v = only === "audio" ? was.video : next(was.video), a = only === "video" ? was.audio : next(was.audio), all = [v, a].filter(isSet), edge = (k: "in" | "out", f: (...x: number[]) => number) => all.length && all.every((x) => x[k] !== undefined) ? f(...all.map((x) => x[k]!)) : undefined
  d.edit([step.set("bins", about(binsOf(d.view.doc), src, { in: edge("in", Math.min), out: edge("out", Math.max), split: v.in === a.in && v.out === a.out ? undefined : { video: v, audio: a } }))], { together: `marks ${src}` })
}
/** Makes an edit with what's in the source viewer, or with what's chosen in the pool. */
export const use = (room: Room, how: How, srcs?: ReadonlyArray<string>, where?: Where) => {
  const d = room.desk, s = stock(d), names = srcs ?? (s.from === "source" && s.open ? [s.open] : s.chosen), takes = names.flatMap((n) => takeOf(room, n) ?? [])
  const why = place(d, how, takes, where); if (why) room.say("That edit can't be made", why); else change(d, { source: false }); return !why
}

/** Draws a small picture of a file, or how loud it is, over a whole canvas. */
export const thumb = (room: Room, cv: HTMLCanvasElement, name: string, at: number, whole: boolean, sharp?: ImageBitmap | null): boolean => {
  const sub = subOf(room.desk.view.doc, name), src = sub?.of ?? name, from = sub?.start ?? 0, t = at + from
  const r = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r); if (!w || !h) return false
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
  const g = cv.getContext("2d")!, f = room.pool.known(name)?.facts
  if (f?.kind === "sound") {
    const l = room.desk.levels.get(src), n = Math.floor(w / (3 * r)); g.clearRect(0, 0, w, h); g.fillStyle = ink("muted-foreground")
    for (let i = 0; i < n; i++) { const k = l ? Math.max(0.03, loud(l, from + i / n * (f.seconds ?? 0))) : 0.03, y = k * h * 0.7; g.fillRect(i * 3 * r, (h - y) / 2, 2 * r, y) }
    return !!l
  }
  const b = sharp ?? room.smalls.get(src, t); if (!b) return false
  const k = (whole ? Math.min : Math.max)(w / b.width, h / b.height), x = b.width * k, y = b.height * k; g.clearRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(b, (w - x) / 2, (h - y) / 2, x, y); return true
}

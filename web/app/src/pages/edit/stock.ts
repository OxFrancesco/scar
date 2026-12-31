// What the Media tab and the source viewer share: what's chosen in the pool, and which part of a file the next edit takes.
import type { Desk } from "../../page/desk.ts"
import { marks } from "../../page/marks.ts"
import { loud } from "../../page/smalls.ts"
import { ink } from "../../page/timeline.ts"
import { type Item, about, binsOf, itemsOf } from "../../services/Pool.ts"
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
  const kind = kindOf(room, src), seconds = kind === "picture" ? Infinity : f.seconds ?? 0, s = stock(room.desk)
  return { src, kind, in: kind === "picture" ? 0 : i.in ?? 0, out: kind === "picture" ? (i.out ?? STILL) - (i.in ?? 0) : Math.min(seconds, i.out ?? seconds), seconds, sound: !!f.sound, at: s.open === src ? s.at : undefined }
}
export const markFile = (d: Desk, src: string, m: { in?: number | undefined; out?: number | undefined }) => { d.edit([step.set("bins", about(binsOf(d.view.doc), src, m))], { together: `marks ${src}` }) }
/** Makes an edit with what's in the source viewer, or with what's chosen in the pool. */
export const use = (room: Room, how: How, srcs?: ReadonlyArray<string>, at?: number) => {
  const d = room.desk, s = stock(d), names = srcs ?? (s.from === "source" && s.open ? [s.open] : s.chosen), takes = names.flatMap((n) => takeOf(room, n) ?? [])
  if (at !== undefined) d.seek(at)
  const why = place(d, how, takes, at === undefined ? marks(d) : {}); if (why) room.say("That edit can't be made", why); else change(d, { source: false }); return !why
}

/** Draws a small picture of a file, or how loud it is, over a whole canvas. */
export const thumb = (room: Room, cv: HTMLCanvasElement, src: string, t: number, whole: boolean, sharp?: ImageBitmap | null): boolean => {
  const r = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r); if (!w || !h) return false
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
  const g = cv.getContext("2d")!, f = room.pool.known(src)?.facts
  if (f?.kind === "sound") {
    const l = room.desk.levels.get(src), n = Math.floor(w / (3 * r)); g.clearRect(0, 0, w, h); g.fillStyle = ink("muted-foreground")
    for (let i = 0; i < n; i++) { const k = l ? Math.max(0.03, loud(l, i / n * (f.seconds ?? 0))) : 0.03, y = k * h * 0.7; g.fillRect(i * 3 * r, (h - y) / 2, 2 * r, y) }
    return !!l
  }
  const b = sharp ?? room.smalls.get(src, t); if (!b) return false
  const k = (whole ? Math.min : Math.max)(w / b.width, h / b.height), x = b.width * k, y = b.height * k; g.clearRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(b, (w - x) / 2, (h - y) / 2, x, y); return true
}

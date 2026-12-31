// Puts footage from the media pool or the source viewer into the video, in the seven ways DaVinci Resolve has. What each does to the rest follows chapter 46 of
// its manual. The clips are the first video track, layers lie on those above, and `place` is all that the other files know of it.
import { type Step, step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import type { Marks } from "../../page/marks.ts"
import type { Json, Piece } from "../../page/view.ts"

export type How = "insert" | "overwrite" | "replace" | "top" | "ripple" | "fill" | "append"
/** Part of a file. `at` is where its own playhead stands, for `replace`. A picture has only a length, from 0 to `out`. */
export interface Take { readonly src: string; readonly kind: "video" | "picture" | "sound"; readonly in: number; readonly out: number; readonly at?: number | undefined; readonly seconds: number; readonly sound: boolean }

class Refused extends Error {}
const EPS = 1e-4, tidy = (x: number) => Math.round(x * 1e6) / 1e6

/** Makes the edit at the playhead, or between In and Out of the video. One change to undo. Says why when it can't be done. */
export const place = (d: Desk, how: How, all: ReadonlyArray<Take>, m: Marks = {}): string | undefined => {
  const takes = how === "replace" || how === "fill" ? all.slice(0, 1) : all; if (!takes.length) return "Choose something in the media pool first."
  const fps = d.view.fps, whole = (t: number) => Math.round(t * fps) / fps, playhead = Math.floor(d.time * fps + 1e-3) / fps
  const run = (...steps: ReadonlyArray<Step>) => { if (steps.length && !d.live(steps)) throw new Refused(d.refused) }
  const list = (k: "clips" | "layers" | "audio") => (d.view.doc[k] ?? []) as ReadonlyArray<Json>
  const ids = () => new Set([...list("clips"), ...list("layers"), ...list("audio")].map((x) => String(x.id ?? "")))
  const fresh = (t: Take) => { const base = t.src.replace(/^.*[\\/]/, "").replace(/\.\w+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "clip", had = ids(); let id = base; for (let i = 2; had.has(id); i++) id = `${base}-${i}`; return id }
  const spans = () => { const by = new Map<number, { index: number; start: number; end: number; pieces: Piece[] }>(); for (const p of d.view.pieces) { const s = by.get(p.clip.index); if (s) { s.end = p.end; s.pieces.push(p) } else by.set(p.clip.index, { index: p.clip.index, start: p.start, end: p.end, pieces: [p] }) } return [...by.values()] }
  /** Without the transition that `t` lies in. The clip that goes out keeps its place. */
  const calm = (t: number) => { const s = spans(), i = s.findIndex((x, k) => k > 0 && t > x.start - EPS && t < s[k - 1]!.end - EPS); if (i > 0) run(step.set(`clips[${s[i]!.index}].transition`, null)) }
  /** Makes sure that a clip ends and another one starts at `t`. */
  const cut = (t: number) => { if (t <= EPS || t >= d.view.seconds - EPS) return; calm(t); const s = spans().find((x) => t > x.start + EPS && t < x.end - EPS); if (!s) return; const join = s.pieces.some((p) => Math.abs(p.start - t) < EPS); run(step.split(join ? t + 0.5 / fps : t)) }
  /** Layers and sounds that hang on a clip stand by themselves from now on, where they are. */
  const loosen = (gone: ReadonlySet<string>) => {
    const steps: Step[] = [], start = (id: unknown) => d.view.pieces.find((p) => p.head && p.clip.id === id)?.start ?? 0
    d.view.layers.forEach((l) => { if (!gone.has(String(l.json.clip ?? ""))) return; const { clip: _, ...rest } = l.json; steps.push(step.set(`layers[${l.index}]`, { ...rest, start: tidy(l.start), end: tidy(l.end) })) })
    list("audio").forEach((a, i) => { if (!gone.has(String(a.clip ?? ""))) return; const { clip, ...rest } = a, s = start(clip); steps.push(step.set(`audio[${i}]`, { ...rest, start: tidy(s + (Number(a.start) || 0)), ...(typeof a.end === "number" ? { end: tidy(s + a.end) } : {}) })) })
    run(...steps)
  }
  /** Everything beside the clips that starts at `from` or later moves by `by`. */
  const shift = (from: number, by: number) => {
    if (Math.abs(by) < EPS) return; const steps: Step[] = []
    for (const k of ["layers", "audio"] as const) list(k).forEach((x, i) => { const s = Number(x.start) || 0; if (x.clip || x.type === "captions" || s < from - EPS) return; steps.push(step.set(`${k}[${i}].start`, tidy(Math.max(0, s + by)))); if (typeof x.end === "number") steps.push(step.set(`${k}[${i}].end`, tidy(Math.max(0, x.end + by)))) })
    run(...steps)
  }
  const clipOf = (t: Take, length: number, speed = 1): Json => ({ id: fresh(t), src: t.src, ...(t.kind === "picture" ? { duration: tidy(length) } : { in: tidy(t.in), out: tidy(t.in + length * speed), ...(speed === 1 ? {} : { speed }) }) })
  const longOf = (t: Take) => Math.max(1 / fps, whole(t.out - t.in))
  const put = (index: number, clips: ReadonlyArray<Json>, gone = 0) => { const was = list("clips"), after = was.slice(index + gone).map((c, i) => { if (i || !c.transition || !index && !clips.length) return c; const { transition: _, ...rest } = c; return rest }); run(step.set("clips", [...was.slice(0, index), ...clips, ...after])) }
  const firstFrom = (t: number) => { const s = spans().find((x) => x.start > t - EPS); return s ? s.index : list("clips").length }
  /** Takes out what's between `a` and `b`, and puts `clips` there. */
  const swap = (a: number, b: number, clips: ReadonlyArray<Json>) => {
    cut(a); cut(b); const inside = spans().filter((x) => x.start > a - EPS && x.end < b + EPS), at = firstFrom(a); loosen(new Set(inside.map((x) => d.view.clips[x.index]!.id))); put(at, clips, inside.length)
  }
  const under = () => { const s = spans().filter((x) => playhead > x.start - EPS && playhead < x.end - EPS).at(-1) ?? spans().at(-1); if (!s) throw new Refused("There's no clip at the playhead."); return s }
  /** Where the video is changed: between both marks, from one of them, or at the playhead. */
  const total = takes.reduce((n, t) => n + longOf(t), 0), both = m.in !== undefined && m.out !== undefined, at = m.in ?? (m.out !== undefined ? Math.max(0, m.out - total) : playhead)
  const fitted = both ? [{ ...takes[0]!, out: takes[0]!.kind === "picture" ? m.out! - m.in! : Math.min(takes[0]!.seconds, takes[0]!.in + m.out! - m.in!) }] : takes
  let end = at
  /** Sound goes beside the clips, wherever it's asked for. */
  const sounds = takes.every((t) => t.kind === "sound")
  d.begin()
  try {
    if (sounds) {
      let s = how === "append" ? Math.max(0, ...list("audio").map((a) => typeof a.end === "number" ? a.end + (d.view.pieces.find((p) => p.head && p.clip.id === a.clip)?.start ?? 0) : 0)) : at
      for (const t of both && how !== "append" ? fitted : takes) { const l = longOf(t); if (s >= d.view.seconds - EPS) throw new Refused("The video ends before that. Put a clip there first."); run(step.add("audio", { id: fresh(t), src: t.src, start: tidy(s), end: tidy(s + l), in: tidy(t.in) })); s += l } end = s
    } else if (how === "top") {
      let s = at; for (const t of fitted) { const l = longOf(t); run(step.add("layers", t.kind === "sound" ? undefined : t.kind === "picture" ? { id: fresh(t), type: "image", src: t.src, start: tidy(s), end: tidy(s + l), box: "full" } : { id: fresh(t), type: "video", src: t.src, in: tidy(t.in), start: tidy(s), end: tidy(s + l), ...(t.sound ? { volume: 1 } : {}) })); s += l } end = s
    } else {
      const seen = fitted.filter((t) => t.kind !== "sound"), items = (): Json[] => { const all: Json[] = []; for (const t of seen) { const c = clipOf(t, longOf(t)); let id = String(c.id); for (let i = 2; all.some((x) => x.id === id); i++) id = `${c.id}-${i}`; all.push({ ...c, id }) } return all }, long = seen.reduce((n, t) => n + longOf(t), 0)
      if (how === "append") { const s = d.view.seconds; put(list("clips").length, items()); end = s + long }
      else if (how === "insert") { cut(at); const was = d.view.seconds, i = firstFrom(at); put(i, items()); shift(at, d.view.seconds - was); end = at + long }
      else if (how === "overwrite") { swap(at, at + long, items()); end = at + long }
      else if (how === "ripple") { const s = both ? { start: m.in!, end: m.out! } : under(), was = d.view.seconds, t = takes.filter((x) => x.kind !== "sound"), i = t.map((x) => clipOf(x, longOf(x))); swap(s.start, s.end, i); shift(s.end, d.view.seconds - was); end = s.start + t.reduce((n, x) => n + longOf(x), 0) }
      else if (how === "fill") {
        const s = both ? { start: m.in!, end: m.out! } : under(), t = takes[0]!, l = s.end - s.start, speed = Math.round((t.out - t.in) / l * 1e6) / 1e6
        if (t.kind === "video" && (speed < 0.05 || speed > 20)) throw new Refused(speed < 1 ? "That's too short to fill the place, even at a twentieth of its speed." : "That's too long to fit there, even 20 times as fast.")
        swap(s.start, s.end, [clipOf(t, l, t.kind === "picture" ? 1 : speed)]); end = s.end
      } else {
        // The picture under the source's playhead comes to lie under the video's.
        const s = both ? { start: m.in!, end: m.out! } : under(), t = takes[0]!, l = s.end - s.start, from = t.kind === "picture" ? 0 : (t.at ?? t.in) - (Math.min(Math.max(playhead, s.start), s.end) - s.start)
        if (t.kind === "video" && (from < -EPS || from + l > t.seconds + 0.5 / fps)) throw new Refused("There isn't enough of it around that picture to fill the place.")
        swap(s.start, s.end, [clipOf({ ...t, in: Math.max(0, from) }, Math.min(l, t.kind === "picture" ? l : t.seconds - Math.max(0, from)))]); end = s.end
      }
    }
  } catch (e) { d.cancel(); if (e instanceof Refused) return e.message || "That can't be done here."; throw e }
  d.commit(); d.select(null); d.seek(Math.min(end, d.view.seconds)); return undefined
}
export const NAMES: Readonly<Record<How, string>> = { insert: "Insert", overwrite: "Overwrite", replace: "Replace", top: "Place on top", ripple: "Ripple overwrite", fill: "Fit to fill", append: "Append" }

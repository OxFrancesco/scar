// What's chosen and how it's moved: reads and writes `move` of a clip or a layer, for the inspector, the handles on the picture and the keyframes.
import { DIALS, type Dial, type Pose, type Step, step } from "../../../../../core/core.ts"
import type { Desk } from "../../../page/desk.ts"
import type { Json } from "../../../page/view.ts"

export type Ease = "linear" | "in" | "out" | "in-out" | readonly [number, number, number, number]
export interface Beat { readonly t: number; readonly v: number; readonly ease?: Ease }
export type Moves = Partial<Record<Dial, number | ReadonlyArray<Beat>>> & { readonly blur?: number }
/** The chosen clip or layer. `n` is the frame it's looked at: the playhead's, or its nearest one when the playhead is elsewhere, and then `on` is false. */
export interface Chosen { readonly list: "clips" | "layers"; readonly index: number; readonly id: string; readonly address: string; readonly json: Json; readonly kind: string; readonly pose: Pose; readonly on: boolean; readonly n: number }

export const RESTS: Readonly<Record<Dial, number>> = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, cropSoft: 0 }
export const NAMES: Readonly<Record<Dial, string>> = { x: "Position X", y: "Position Y", scale: "Scale", scaleX: "Width", scaleY: "Height", rotation: "Rotation", anchorX: "Anchor X", anchorY: "Anchor Y", opacity: "Opacity", cropLeft: "Crop left", cropRight: "Crop right", cropTop: "Crop top", cropBottom: "Crop bottom", cropSoft: "Crop softness" }
/** The four numbers of a cubic bezier. The names are curves of this kind too, `in` and `out` being t * t * t and its mirror. */
export const curveOf = (e: Ease | undefined): readonly [number, number, number, number] => e === "linear" ? [1 / 3, 1 / 3, 2 / 3, 2 / 3] : e === "in" ? [1 / 3, 0, 2 / 3, 0] : e === "out" ? [1 / 3, 1, 2 / 3, 1] : Array.isArray(e) ? e as unknown as readonly [number, number, number, number] : [0.77, 0, 0.175, 1]

export const frameAt = (d: Desk, t = d.time) => { const a = d.core.answer; return a ? Math.min(Math.max(0, Math.floor(t * a.fps + 1e-4)), a.frames - 1) : 0 }
const round = (x: number, k = 1000) => Math.round(x * k) / k + 0

let last: { readonly d: Desk; readonly revision: number; readonly n: number; readonly sel: Desk["sel"]; readonly chosen: Chosen | undefined } | undefined
/** What's chosen, or nothing for words, music and the like. Worked out once for each frame and change. */
export const chosenOf = (d: Desk): Chosen | undefined => {
  const n = frameAt(d), s = d.sel
  if (last && last.d === d && last.revision === d.revision && last.n === n && last.sel === s) return last.chosen
  const chosen = ((): Chosen | undefined => {
    if (s?.kind !== "clip" && s?.kind !== "layer") return undefined
    const clip = s.kind === "clip", it = clip ? d.clip(s.id) : d.layer(s.id); if (!it) return undefined
    const list = clip ? "clips" : "layers", spans = clip ? d.view.pieces.filter((p) => p.clip.index === it.index) : [d.view.layers[it.index]!]
    if (!spans.length) return undefined
    // The nearest frame it's on.
    let at = n, off = Infinity
    for (const p of spans) { const a = Math.round(p.start * d.view.fps), b = Math.max(a, Math.round(p.end * d.view.fps) - 1), x = Math.min(Math.max(n, a), b); if (Math.abs(x - n) < off) { off = Math.abs(x - n); at = x } }
    const pose = d.core.pose(list, it.index, at); return pose && { list, index: it.index, id: it.id, address: `${list}[${it.index}]`, json: it.json, kind: clip ? "clip" : String(it.json.type), pose, on: at === n, n: at }
  })()
  last = { d, revision: d.revision, n, sel: s, chosen }; return chosen
}

export const movesOf = (c: Chosen): Moves => (c.json.move ?? {}) as Moves
export const keysOf = (c: Chosen, dial: Dial): ReadonlyArray<Beat> => { const v = movesOf(c)[dial]; return Array.isArray(v) ? v as ReadonlyArray<Beat> : [] }
/** Whether a key lies on this frame. */
const here = (d: Desk, t: number, k: Beat) => Math.abs(k.t - t) < 0.5 / d.view.fps
export const keyHere = (d: Desk, c: Chosen, dial: Dial) => keysOf(c, dial).findIndex((k) => here(d, c.pose.t, k))

/** Writes `move` with these values in place of the old ones. What's as it would be without a setting goes away. */
export const writes = (c: Chosen, next: Moves): Step => {
  const all: Record<string, unknown> = {}
  for (const dial of DIALS) { const v = next[dial]; if (v === undefined || (typeof v === "number" ? v === RESTS[dial] : !v.length)) continue; all[dial] = v }
  // It blurs what the others move, so by itself it says nothing.
  if (next.blur && Object.keys(all).length) all.blur = next.blur
  return step.set(`${c.address}.move`, Object.keys(all).length ? all : null)
}
const put = (d: Desk, keys: ReadonlyArray<Beat>, t: number, v: number): ReadonlyArray<Beat> => {
  const i = keys.findIndex((k) => here(d, t, k)); if (i >= 0) return keys.map((k, j) => j === i ? { ...k, v } : k)
  return [...keys, { t: round(t, 10000), v, ease: "linear" as const }].sort((a, b) => a.t - b.t)
}
/** Sets values at the playhead. One that has keys gets another key there, as in Resolve. */
export const setting = (d: Desk, c: Chosen, values: Partial<Record<Dial, number>>): ReadonlyArray<Step> => {
  const next: Partial<Record<Dial, number | ReadonlyArray<Beat>>> = { ...movesOf(c) }
  for (const [k, v] of Object.entries(values) as Array<[Dial, number]>) { const keys = keysOf(c, k), x = round(v); next[k] = keys.length ? put(d, keys, c.pose.t, x) : x }
  return [writes(c, next)]
}
/** Sets a key at the playhead, or takes the one there away. The last one leaves its value behind. */
export const keyed = (d: Desk, c: Chosen, dial: Dial, to?: boolean): ReadonlyArray<Step> => {
  const keys = keysOf(c, dial), i = keyHere(d, c, dial); if (to !== undefined && to === i >= 0) return []
  if (i < 0) return [writes(c, { ...movesOf(c), [dial]: put(d, keys, c.pose.t, round(c.pose.values[dial])) })]
  return [writes(c, { ...movesOf(c), [dial]: keys.length === 1 ? keys[0]!.v : keys.filter((_, j) => j !== i) })]
}
export const resetting = (c: Chosen, dials: ReadonlyArray<Dial>): ReadonlyArray<Step> => { const next: Partial<Record<Dial, number | ReadonlyArray<Beat>>> = { ...movesOf(c) }; for (const k of dials) delete next[k]; return [writes(c, next)] }

/** When a second on the clock of its keys comes in the video. What's struck comes where the clip goes on. */
export const whenOf = (d: Desk, c: Chosen, t: number) => {
  if (c.list === "layers") return (c.n + Math.round((t - c.pose.t) * d.view.fps)) / d.view.fps
  const own = d.view.pieces.filter((p) => p.clip.index === c.index), rate = typeof c.json.speed === "number" ? c.json.speed : 1, s = (own[0]?.clip.in ?? 0) + t * rate
  if (own.length === 1 && !own[0]!.clip.struck.length || !own.length) return (c.n + Math.round((t - c.pose.t) * d.view.fps)) / d.view.fps
  for (const p of own) { if (s < p.from) return p.start; if (s < p.to) return Math.round((p.start + (s - p.from) / p.rate) * d.view.fps) / d.view.fps }
  return own[own.length - 1]!.end
}
/** The key before or after the playhead, of these values or of all. */
export const nextKey = (d: Desk, c: Chosen, way: -1 | 1, dials: ReadonlyArray<Dial> = DIALS): number | undefined => {
  // With all of them, the keys of its volume count too. Those are written and drawn in page/sounding.ts.
  const slack = 0.5 / d.view.fps, loud = dials === DIALS && Array.isArray(c.json.levels) ? (c.json.levels as ReadonlyArray<{ readonly t: number }>).map((x) => x.t) : [], all = [...dials.flatMap((k) => keysOf(c, k).map((x) => x.t)), ...loud].filter((t) => way < 0 ? t < c.pose.t - slack : t > c.pose.t + slack)
  return all.length ? (way < 0 ? Math.max(...all) : Math.min(...all)) : undefined
}
export const goKey = (d: Desk, c: Chosen, way: -1 | 1, dials?: ReadonlyArray<Dial>) => { const t = nextKey(d, c, way, dials); if (t === undefined) return false; d.seek(whenOf(d, c, t) + 1e-4); return true }

/** The value that a hand touched last, for the key that adds a key. And whether keys are chosen, which Delete means then. */
export const touched: { dial: Dial; keys: () => boolean } = { dial: "scale", keys: () => false }
/** What the handles on the picture change. */
export const mode: { is: "move" | "mask" | "zoom" } = { is: "move" }
export type { Dial, Pose }
export { DIALS }

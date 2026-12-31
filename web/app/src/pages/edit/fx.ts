// The effects and transitions the page knows, with the names and settings people see. What each does is in `edit/effects.blood` and `scar/transition.blood`,
// and what a setting is when it's left out has to be the same here as there.
import { type Step, step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { type Json, type Piece, type View, pieceAt } from "../../page/view.ts"

export type Param = { readonly k: string; readonly name: string } & (
  | { readonly kind: "slide"; readonly min: number; readonly max: number; readonly rest: number; readonly step?: number; readonly unit?: string }
  | { readonly kind: "pick"; readonly rest: string; readonly items: ReadonlyArray<readonly [string, string]> }
  | { readonly kind: "on" }
  /** `none` is the name for having no colour of its own. */
  | { readonly kind: "colour"; readonly rest: string; readonly none?: string })
export interface Effect { readonly type: string; readonly name: string; readonly also?: string; readonly params: ReadonlyArray<Param>; /** What its sample shows: a setting that grows from here, or other settings. */ readonly grows?: readonly [string, number, number]; readonly shows?: Json }
const slide = (k: string, name: string, min: number, max: number, rest: number, step = 0.01, unit = ""): Param => ({ kind: "slide", k, name, min, max, rest, step, unit }), px = (k: string, name: string, max: number, rest: number, min = 0, step = 1): Param => slide(k, name, min, max, rest, step, " px")

export const EFFECTS: ReadonlyArray<Effect> = [
  { type: "blur", name: "Blur", also: "gaussian soft", params: [px("radius", "Radius", 200, 20)], grows: ["radius", 0, 60] },
  { type: "sharpen", name: "Sharpen", params: [slide("amount", "Amount", 0, 5, 1), px("radius", "Radius", 20, 2, 0.5, 0.5)], grows: ["amount", 0, 5], shows: { radius: 8 } },
  { type: "glow", name: "Glow", also: "bloom light", params: [slide("strength", "Strength", 0, 3, 0.8), px("radius", "Radius", 300, 40), slide("threshold", "Threshold", 0, 1, 0.6)], grows: ["strength", 0, 1.6], shows: { radius: 80, threshold: 0.45 } },
  { type: "vignette", name: "Vignette", also: "dark edges", params: [slide("amount", "Amount", 0, 1, 0.6), slide("size", "Size", 0, 2, 0.6), slide("softness", "Softness", 0, 2, 0.7), slide("roundness", "Roundness", 0, 1, 1), { kind: "colour", k: "color", name: "Colour", rest: "#000000" }], grows: ["amount", 0, 0.9] },
  { type: "grain", name: "Film Grain", also: "noise", params: [slide("amount", "Amount", 0, 1, 0.25), px("size", "Size", 12, 1.5, 0.5, 0.1), { kind: "on", k: "color", name: "In Colour" }], shows: { amount: 0.8, size: 9 } },
  { type: "chromatic-aberration", name: "Chromatic Aberration", also: "rgb split fringe", params: [px("amount", "Distance", 80, 8), slide("angle", "Angle", -180, 180, 0, 1, "°")], grows: ["amount", 0, 40] },
  { type: "pixelate", name: "Pixelate", also: "mosaic censor", params: [px("size", "Block", 200, 24, 2)], grows: ["size", 2, 110] },
  { type: "mirror", name: "Mirror", params: [{ kind: "pick", k: "side", name: "Side", rest: "left", items: [["left", "Left"], ["right", "Right"], ["top", "Top"], ["bottom", "Bottom"]] }, slide("position", "Position", 0, 1, 0.5)], grows: ["position", 0.3, 0.6] },
  { type: "posterize", name: "Posterize", also: "steps poster", params: [slide("levels", "Levels", 2, 24, 6, 1)], grows: ["levels", 14, 3] },
  { type: "edge-glow", name: "Edge Glow", also: "neon outline detect", params: [slide("strength", "Strength", 0, 8, 1.5), px("width", "Width", 12, 2, 1), px("radius", "Glow", 120, 16), slide("picture", "Picture", 0, 1, 0.2), { kind: "colour", k: "color", name: "Colour", rest: "#4fd8ff", none: "Picture" }], grows: ["strength", 0, 4], shows: { width: 5 } },
  { type: "light-leak", name: "Light Leak", also: "film burn sun", params: [slide("strength", "Strength", 0, 1.5, 0.6), slide("speed", "Speed", 0, 5, 1), slide("hue", "Hue", -180, 180, 0, 1, "°"), slide("seed", "Variation", 0, 50, 0, 1)], shows: { speed: 20, strength: 0.9 } },
  { type: "lens-distortion", name: "Lens Distortion", also: "fisheye barrel pinch", params: [slide("amount", "Amount", -1, 1, 0.4)], grows: ["amount", -1, 1] },
]
/** The green screen is a setting of its own and not one of the list, because it comes before colours and effects. */
export const KEY: ReadonlyArray<Param> = [slide("reach", "Reach", 0, 1, 0.6), slide("softness", "Softness", 0, 1, 0.2), px("shrink", "Shrink", 20, 0, -20, 0.5), px("feather", "Feather", 40, 0, 0, 0.5), slide("spill", "Remove Spill", 0, 1, 0.8)]

const FOUR = [["from-left", "From Left"], ["from-right", "From Right"], ["from-top", "From Top"], ["from-bottom", "From Bottom"]] as const, EIGHT = [...FOUR, ["from-top-left", "From Top Left"], ["from-top-right", "From Top Right"], ["from-bottom-left", "From Bottom Left"], ["from-bottom-right", "From Bottom Right"]] as const
export interface Way { readonly type: string; readonly name: string; readonly also?: string; readonly ways?: ReadonlyArray<readonly [string, string]> }
export const TRANSITIONS: ReadonlyArray<Way> = [
  { type: "fade", name: "Cross Dissolve", also: "fade" }, { type: "slide", name: "Slide", also: "push", ways: FOUR }, { type: "wipe", name: "Wipe", ways: EIGHT }, { type: "clock-wipe", name: "Clock Wipe" }, { type: "iris", name: "Iris", also: "circle" },
  { type: "linear-blur", name: "Blur Dissolve" }, { type: "blur-slide", name: "Blur Slide", also: "whip pan", ways: FOUR }, { type: "zoom-blur", name: "Zoom Blur" }, { type: "cross-zoom", name: "Cross Zoom" }, { type: "zoom-in-out", name: "Zoom In and Out" }, { type: "dreamy-zoom", name: "Dreamy Zoom" }, { type: "push-cut", name: "Punch Cut", also: "push flash" },
  { type: "flip", name: "Flip", also: "card", ways: FOUR }, { type: "cube", name: "Cube", ways: FOUR }, { type: "swap", name: "Swap" }, { type: "book-flip", name: "Book Flip", also: "page" }, { type: "dissolve", name: "Burn Away", also: "dissolve" }, { type: "film-burn", name: "Film Burn", also: "light leak" }, { type: "crosswarp", name: "Warp", also: "crosswarp" }, { type: "ripple", name: "Ripple", also: "water" },
]
export const EASES = [["", "Usual"], ["linear", "Even"], ["in", "Slow Start"], ["out", "Slow End"], ["in-out", "Slow Start and End"]] as const

// ---- what's chosen

export interface Target { readonly kind: "clip" | "layer"; readonly id: string; readonly address: string; readonly json: Json; /** Whether it shows footage, which a green screen needs. */ readonly footage: boolean }
/** The clip or layer that effects go to, or nothing for text and sound. */
export const targetOf = (d: Desk, sel = d.sel): Target | undefined => {
  if (sel?.kind === "clip") { const c = d.clip(sel.id); return c && { kind: "clip", id: c.id, address: c.address, json: c.json, footage: !!c.src } }
  if (sel?.kind !== "layer") return undefined
  const l = d.layer(sel.id), t = l?.json.type; return l && (t === "video" || t === "image" || t === "adjustment") ? { kind: "layer", id: l.id, address: l.address, json: l.json, footage: t !== "adjustment" } : undefined
}
/** The same, or the clip at the playhead when nothing is chosen. */
export const targetHere = (d: Desk) => targetOf(d) ?? (d.sel ? undefined : (() => { const p = pieceAt(d.view, d.time); return p && targetOf(d, { kind: "clip", id: p.clip.id }) })())
export const effectsOf = (j: Json) => (j.effects ?? []) as ReadonlyArray<Json>
export const addEffect = (d: Desk, t: Target, type: string) => d.edit([step.set(`${t.address}.effects`, [...effectsOf(t.json), { type }])], { sel: { kind: t.kind, id: t.id } })
/** Five seconds from `at` on, over everything that's there, as long as Resolve makes one. */
export const addAdjustment = (d: Desk, at: number) => {
  const end = d.view.seconds, start = Math.min(Math.max(0, at), Math.max(0, end - 0.5)), round = (x: number) => Math.round(x * 1000) / 1000
  if (!d.edit([step.add("layers", { type: "adjustment", start: round(start), end: round(Math.min(end, start + 5)), effects: [] })])) return false
  const id = d.core.answer?.made[0]; if (id) d.select({ kind: "layer", id }); return true
}

// ---- transitions

/** The first piece of every clip that has one before it: where a transition can stand. */
export const cuts = (v: View) => v.pieces.filter((p, i) => p.head && i > 0)
/** The most seconds a transition at the start of this piece can have: neither clip may have another one in the same place. */
export const roomAt = (v: View, p: Piece) => {
  const i = v.pieces.indexOf(p), a = v.pieces[i - 1], after = v.pieces[i + 1]; if (!a) return 0
  const lap = (x: Piece | undefined, y: Piece | undefined) => x && y ? Math.max(0, x.end - y.start) : 0
  return Math.max(0, Math.min(a.end - a.start - lap(v.pieces[i - 2], a), p.end - p.start - lap(p, after)))
}
export const transitionOf = (j: Json): (Json & { type: string }) | undefined => { const t = j.transition; return typeof t === "string" ? { type: t } : t && typeof t === "object" ? t as Json & { type: string } : undefined }
/** Puts one at the start of a clip, a second long as in Resolve, or as long as there's room. A direction or an easing that was set stays when only the kind changes. */
export const addTransition = (d: Desk, p: Piece, type: string): boolean => {
  const room = roomAt(d.view, p), fps = d.view.fps, old = transitionOf(p.clip.json), long = Math.floor(Math.min(old?.duration as number ?? 1, room) * fps + 1e-6) / fps; if (long < 2 / fps) return false
  const way = TRANSITIONS.find((w) => w.type === type)?.ways, side = way?.some(([k]) => k === old?.direction) ? { direction: old!.direction } : {}
  return d.edit([step.set(`${p.clip.address}.transition`, { type, duration: Math.round(long * 1000) / 1000, ...side, ...(old?.ease ? { ease: old.ease } : {}) })], { sel: { kind: "clip", id: p.clip.id } })
}
/** The cut nearest to a moment, or the start of the chosen clip. */
export const cutNear = (d: Desk, t: number) => { const all = cuts(d.view), c = d.chosen, own = c && all.find((p) => p.clip.id === c.id); return own ?? all.reduce<Piece | undefined>((a, p) => !a || Math.abs(p.start - t) < Math.abs(a.start - t) ? p : a, undefined) }
export const setIn = (t: Target, k: string, v: unknown): Step => step.set(`${t.address}.${k}`, v)

// The Effects tab: effects, the green screen, adjustment clips and all transitions.
import { pieceAt } from "../../../page/view.ts"
import type { Json } from "../../../page/view.ts"
import type { Fill } from "../../room.ts"
import { EFFECTS, type Effect, TRANSITIONS, type Way, addAdjustment, addEffect, addTransition, cutNear, cuts, roomAt, targetHere, targetOf } from "../fx.ts"
import { addKey } from "../parts/key.ts"
import { chose } from "../parts/transition.ts"
import { SIZE, type Sample, type Tile, type Under, footageOf, held, tiles } from "../samples.ts"

const FPS = 30, film = (clips: ReadonlyArray<Json>, layers: ReadonlyArray<Json> = []): Json => ({ size: [...SIZE], fps: FPS, clips, layers })
const steps = (n: number, to: number) => Array.from({ length: n }, (_, i) => (i + 0.5) / n * to)

/** All of them, or only what a small screen shows at once. */
export const effectsOf = (which: "all" | "effects" | "transitions"): Fill => (room, node) => {
  const d = room.desk
  /** An effect that grows and goes again, one short clip for each step. Those that move by themselves just run. */
  const sampleOf = (e: Effect): Sample => {
    const p = footageOf(room), n = 16; if (!e.grows) return { film: film([{ ...held(p, 2), effects: [{ type: e.type, ...e.shows }] }]), times: steps(n, 2), still: 8, seconds: 1.6 }
    const [k, a, b] = e.grows, at = (i: number) => { const x = a + (b - a) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); return k === "levels" ? Math.round(x) : x }
    return { film: film(Array.from({ length: n }, (_, i) => ({ ...held(p, 0.1), effects: [{ type: e.type, ...e.shows, [k]: at(i) }] }))), times: steps(n, n * 0.1), still: 8, seconds: 1.6 }
  }
  const target = (u: Under | undefined, picture: DOMRect | undefined) => {
    if (picture) { const t = targetHere(d); return t && { t, box: picture } }
    if (u?.layer) { const t = targetOf(d, { kind: "layer", id: u.layer.id }); return t && { t, box: u.layer.box } }
    const p = u?.piece, t = p && targetOf(d, { kind: "clip", id: p.clip.id }); return t && { t, box: u!.box(p.start, p.end) }
  }
  const effect = (e: Effect): Tile => ({ name: e.name, also: e.also, sample: () => sampleOf(e), use: () => { const t = targetHere(d); return !!t && addEffect(d, t, e.type) }, over: (u, p) => { const x = target(u, p); return x && { box: x.box, put: () => addEffect(d, x.t, e.type) } } })
  const screen: Tile = {
    name: "Green screen", also: "key chroma keyer blue", use: () => { const t = targetHere(d); return !!t?.footage && addKey(room, t) }, over: (u, p) => { const x = target(u, p); return x?.t.footage ? { box: x.box, put: () => addKey(room, x.t) } : undefined },
    // Their own footage stands before a screen, and the screen goes.
    sample: () => { const { in: from, out, speed, src, duration: _, color, ...more } = held(footageOf(room), 2); return { film: film([{ duration: 1, color: "#00b140" }, { duration: 1.4, color: "#2a2c31", transition: { type: "wipe", duration: 0.8 } }], src ? [{ type: out === undefined ? "image" : "video", src, ...more, ...(out === undefined ? {} : { in: from, speed }), start: 0, end: 1.6, box: [560, 140, 800, 800], radius: 400 }] : []), times: steps(16, 1.6), still: 9, seconds: 1.8 } },
  }
  const adjust: Tile = {
    name: "Adjustment clip", also: "layer everything below", use: () => addAdjustment(d, d.time), over: (u) => u && { box: u.lane(u.t, Math.min(d.view.seconds, u.t + 5)), put: () => addAdjustment(d, u.t, u.track) },
    sample: () => ({ film: film([held(footageOf(room), 1.6)], Array.from({ length: 16 }, (_, i) => ({ type: "adjustment", start: i / 10, end: (i + 1) / 10, box: [960 - 860 * Math.sin(Math.PI * i / 16) - 40, 0, 1720 * Math.sin(Math.PI * i / 16) + 80, 1080], look: "hard-mono", effects: [{ type: "vignette", amount: 0.5 }] }))), times: steps(16, 1.6), still: 5, seconds: 1.8 }),
  }
  const sampleWay = (w: Way): Sample => {
    const v = d.view, p = cutNear(d, d.time), a = p ? v.pieces[v.pieces.indexOf(p) - 1] : pieceAt(v, 0), b = p ?? a
    return { film: film([held(a, 1.1, p ? 0.8 : 0.1), { ...held(b, 1.1, p ? 0.2 : 0.9), transition: { type: w.type, duration: 0.9 } }]), times: steps(18, 1.3), still: w.type === "wipe" || w.type === "slide" ? 8 : 9, seconds: 1.7 }
  }
  const transition = (w: Way): Tile => ({
    name: w.name, also: w.also, sample: () => sampleWay(w), use: () => { const p = cutNear(d, d.time); chose(w.type); return !!p && addTransition(d, p, w.type) },
    over: (u) => {
      if (!u?.piece) return undefined; const v = d.view, all = cuts(v), i = v.pieces.indexOf(u.piece), mid = (u.piece.start + u.piece.end) / 2, near = u.t < mid ? all.find((p) => p === u.piece) ?? all.find((p) => v.pieces.indexOf(p) > i) : all.find((p) => v.pieces.indexOf(p) > i) ?? all.findLast((p) => v.pieces.indexOf(p) <= i)
      const long = near ? Math.min(1, roomAt(v, near)) : 0, cut = near ? v.pieces[v.pieces.indexOf(near) - 1]?.end ?? near.start : 0; return near && long > 0 ? { box: u.box(cut - long, cut), put: () => { chose(w.type); return addTransition(d, near, w.type) } } : undefined
    },
  })
  return tiles(room, node, which === "transitions" ? "Search transitions" : "Search effects", [...(which === "transitions" ? [] : [["Effects", which === "all" ? [...EFFECTS.map(effect), screen, adjust] : EFFECTS.map(effect)] as const]), ...(which === "effects" ? [] : [["Transitions", TRANSITIONS.map(transition)] as const])], () => { const p = footageOf(room), c = cutNear(d, d.time); return `${p?.clip.src} ${p?.key} ${c?.key} ${d.facts.size}` })
}
export const effects = effectsOf("all")

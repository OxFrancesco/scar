// The keyframes of what's chosen: a line for each value that moves, with its keys to drag in time, and the curve of one of them to shape. A key's ease belongs to
// the way that leads to it, so a stretch between two keys has one curve with two handles.

import { clamp, loop, wake } from "../../../page/feel.ts"
import { command } from "../../commands.ts"
import { type Range, choose, el, follow, hand } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { fold } from "./dial.ts"
import { type Beat, type Chosen, DIALS, type Dial, type Ease, NAMES, RESTS, chosenOf, curveOf, keysOf, movesOf, touched, whenOf, writes } from "./moving.ts"

const NS = "http://www.w3.org/2000/svg", svg = <K extends keyof SVGElementTagNameMap>(tag: K, cls: string, at: Record<string, string | number> = {}) => { const e = document.createElementNS(NS, tag); e.setAttribute("class", cls); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); return e }
const HIGH = 132, PAD = 8, LANE = 26
/** The least and the most each value can be, as the schema has it. */
const RANGE: Partial<Record<Dial, Pick<Range, "min" | "max">>> = { scale: { min: 0, max: 100 }, scaleX: { min: 0, max: 100 }, scaleY: { min: 0, max: 100 }, opacity: { min: 0, max: 1 }, cropLeft: { min: 0, max: 20000 }, cropRight: { min: 0, max: 20000 }, cropTop: { min: 0, max: 20000 }, cropBottom: { min: 0, max: 20000 } }
const EASES = [["linear", "Linear"], ["in", "In"], ["out", "Out"], ["in-out", "In and Out"]] as const

export const keys: Fill = ({ desk: d }, node) => {
  const lanes = el("div", "lanes"), graph = svg("svg", "graph"), box = el("div", "easing"); box.append(graph)
  /** Which value's curve is shown, and the keys that are chosen, as "value second". */
  let open: Dial | undefined, picked = new Set<string>(), id = "", drawn = "", hold: { move: (e: PointerEvent) => void; up: (moved: boolean, e: PointerEvent) => void; x: number; y: number; moved: boolean } | undefined, latest: PointerEvent | undefined
  const name = (k: Dial, t: number) => `${k} ${t}`, chosen = (k: Dial, b: Beat) => picked.has(name(k, b.t)), used = (c: Chosen) => DIALS.filter((k) => keysOf(c, k).length), put = (c: Chosen, next: Partial<Record<Dial, ReadonlyArray<Beat>>>) => [writes(c, { ...movesOf(c), ...next })], quarter = (t: number) => Math.round(t * 10000) / 10000
  const live = (next: Partial<Record<Dial, ReadonlyArray<Beat>>>) => { const c = chosenOf(d); if (!c) return; if (!d.busy) d.begin(); d.live(put(c, next)) }
  const begin = (e: PointerEvent, h: Pick<NonNullable<typeof hold>, "move" | "up">) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); hold = { ...h, x: e.clientX, y: e.clientY, moved: false }; part.el.setPointerCapture(e.pointerId) }

  /** Drags the chosen keys. They stop at their neighbours that stay, and keep a frame between them. */
  const dragging = (c: Chosen, across: (px: number) => number, up?: { readonly k: Dial; readonly by: (px: number) => number }) => {
    const was = new Map(used(c).map((k) => [k, keysOf(c, k)] as const)), frame = 1 / d.view.fps; let least = -Infinity, most = Infinity
    for (const [k, all] of was) all.forEach((b, i) => { if (!chosen(k, b)) return; const a = all[i - 1], z = all[i + 1]; if (a && !chosen(k, a)) least = Math.max(least, a.t + frame - b.t); if (z && !chosen(k, z)) most = Math.min(most, z.t - frame - b.t); least = Math.max(least, -b.t); most = Math.min(most, c.pose.long - b.t) })
    return (e: PointerEvent) => {
      let dx = e.clientX - hold!.x, dy = e.clientY - hold!.y; if (up && e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0 }
      // Whole frames, and what's in the way wins.
      const by = clamp(Math.round(across(dx) * d.view.fps) / d.view.fps, Math.min(0, least), Math.max(0, most)), next: Partial<Record<Dial, ReadonlyArray<Beat>>> = {}, now = new Set<string>()
      for (const [k, all] of was) if (all.some((b) => picks.has(name(k, b.t)))) next[k] = all.map((b) => { if (!picks.has(name(k, b.t))) return b; const r = RANGE[k], v = up?.k === k ? clamp(b.v - up.by(dy), r?.min ?? -20000, r?.max ?? 20000) : b.v, o = { ...b, t: quarter(b.t + by), v: Math.round(v * 1000) / 1000 }; now.add(name(k, o.t)); return o })
      picked = now; live(next)
    }
  }
  let picks = new Set<string>()
  const pick = (e: PointerEvent, c: Chosen, k: Dial, b: Beat) => {
    touched.dial = k; open = k; const n = name(k, b.t), all = keysOf(c, k)
    if (e.metaKey || e.ctrlKey) { picked = new Set(picked); if (picked.has(n)) picked.delete(n); else picked.add(n) }
    else if (e.shiftKey && all.some((x) => chosen(k, x))) { const i = all.indexOf(b), j = all.findIndex((x) => chosen(k, x)); picked = new Set([...picked, ...all.slice(Math.min(i, j), Math.max(i, j) + 1).map((x) => name(k, x.t))]) }
    else if (!picked.has(n)) picked = new Set([n])
    picks = new Set(picked); drawn = ""; wake()
  }
  const go = (c: Chosen, t: number) => d.seek(whenOf(d, c, t) + 1e-4)

  const ease = choose<string>("Ease", EASES, hand(d, (v) => { const c = chosenOf(d); if (!c || !open) return []; return put(c, { [open]: keysOf(c, open).map((b, i) => i && chosen(open!, b) ? { ...b, ease: v as Ease } : b) }) }))
  const part = fold("Keyframes", true, undefined, lanes, box, ease.el); node.append(part.el)
  const remove = () => { const c = chosenOf(d); if (!c || !picked.size) return false; const next: Partial<Record<Dial, ReadonlyArray<Beat> | number>> = {}; for (const k of used(c)) { const all = keysOf(c, k), left = all.filter((b) => !chosen(k, b)); if (left.length < all.length) next[k] = left.length ? left : all[0]!.v } picked = new Set(); return d.edit([writes(c, { ...movesOf(c), ...next })]) }

  part.el.addEventListener("pointermove", (e) => { const h = hold; if (!h) return; if (!h.moved && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 3) return; h.moved = true; latest = e; wake() })
  const end = (e: PointerEvent) => { const h = hold; if (!h) return; if (latest) { h.move(latest); latest = undefined } hold = undefined; if (d.busy) d.commit(); h.up(h.moved, e); drawn = ""; wake() }; part.el.addEventListener("pointerup", end); part.el.addEventListener("pointercancel", end)
  // Keys stay chosen until a hand goes elsewhere, so Delete means them and not the clip.
  const away = (e: PointerEvent) => { if (picked.size && !part.el.contains(e.target as Node)) { picked = new Set(); drawn = ""; wake() } }; addEventListener("pointerdown", away, true)

  const draw = () => {
    if (hold && latest) { const e = latest; latest = undefined; hold.move(e) }
    const c = chosenOf(d), all = c ? used(c) : []; node.hidden = !all.length; if (!c || !all.length) { drawn = ""; return }
    if (c.id !== id) { id = c.id; open = undefined; picked = new Set() } if (!open || !all.includes(open)) open = all.includes(touched.dial) ? touched.dial : all[0]!
    const w = part.body.clientWidth, key = `${c.id} ${d.revision} ${c.n} ${w} ${open} ${[...picked].join()}`; if (key === drawn || !w) return; drawn = key
    const long = Math.max(c.pose.long, 1 / d.view.fps), left = 92, wide = w - left - PAD, x = (t: number) => left + t / long * wide, across = (px: number) => px / wide * long

    // ---- the lines
    lanes.replaceChildren(...all.map((k) => {
      const lane = svg("svg", "", { width: w - left + PAD, height: LANE }), title = el("button", "", NAMES[k]); title.type = "button"; title.ariaPressed = String(k === open); title.onclick = () => { open = k; touched.dial = k; drawn = ""; wake() }
      lane.append(svg("line", "lane-line", { x1: PAD, x2: PAD + wide, y1: LANE / 2, y2: LANE / 2 })); lane.addEventListener("pointerdown", (e) => { const r = lane.getBoundingClientRect(), at = (e: PointerEvent) => go(c, clamp(across(e.clientX - r.left - PAD), 0, long)); picked = new Set(); at(e); begin(e, { move: at, up: () => {} }) })
      for (const b of keysOf(c, k)) { if (b.t < -1e-6 || b.t > long + 1e-6) continue; const cx = PAD + b.t / long * wide, g = svg("g", `beat${chosen(k, b) ? " on" : ""}`); g.append(svg("rect", "reach", { x: cx - 9, y: 0, width: 18, height: LANE }), svg("rect", "gem", { x: cx - 4.5, y: LANE / 2 - 4.5, width: 9, height: 9, rx: 1.5, transform: `rotate(45 ${cx} ${LANE / 2})` })); g.setAttribute("aria-label", `${NAMES[k]} at ${b.t.toFixed(2)} s`)
        g.addEventListener("pointerdown", (e) => { pick(e, c, k, b); begin(e, { move: dragging(c, across), up: (moved) => { if (!moved) go(c, b.t) } }) }); lane.append(g) }
      lane.append(svg("line", "lane-now", { x1: PAD + c.pose.t / long * wide, x2: PAD + c.pose.t / long * wide, y1: 0, y2: LANE })); const row = el("div", "lane", title); row.append(lane); return row
    }))

    // ---- the curve of one
    const beats = keysOf(c, open), curves = beats.map((b) => curveOf(b.ease)); let lo = Math.min(...beats.map((b) => b.v)), hi = Math.max(...beats.map((b) => b.v))
    // Room for curves that swing past their keys.
    beats.forEach((b, i) => { const a = beats[i - 1], q = curves[i]!; if (a) for (const k of [q[1], q[3]]) { const v = a.v + (b.v - a.v) * (k > 1 ? 1 + (k - 1) * 0.6 : k < 0 ? k * 0.6 : k); lo = Math.min(lo, v); hi = Math.max(hi, v) } })
    const flat = hi - lo < 1e-6, mid = (hi + lo) / 2, span = flat ? Math.max(Math.abs(mid) * 0.2, RESTS[open] === 0 ? 10 : 0.1) : (hi - lo) * 1.15, scale = hold?.moved && graphScale ? graphScale : { mid, span }; graphScale = scale
    const y = (v: number) => HIGH / 2 - (v - scale.mid) / scale.span * (HIGH - 2 * PAD), value = (px: number) => px * scale.span / (HIGH - 2 * PAD), gx = (t: number) => PAD + t / long * (w - 2 * PAD), back = (px: number) => px / (w - 2 * PAD) * long
    graph.setAttribute("width", String(w)); graph.setAttribute("height", String(HIGH)); graph.setAttribute("viewBox", `0 0 ${w} ${HIGH}`)
    const first = beats[0]!, last = beats[beats.length - 1]!; let path = `M${gx(0)} ${y(first.v)}L${gx(first.t)} ${y(first.v)}`
    beats.forEach((b, i) => { if (!i) return; const a = beats[i - 1]!, q = curves[i]!, dt = b.t - a.t, dv = b.v - a.v; path += `C${gx(a.t + dt * q[0])} ${y(a.v + dv * q[1])} ${gx(a.t + dt * q[2])} ${y(a.v + dv * q[3])} ${gx(b.t)} ${y(b.v)}` }); path += `L${gx(long)} ${y(last.v)}`
    const line = svg("path", "wave", { d: path }), touch = svg("path", "wave reach", { d: path }), k = open
    // Alt and a click put another key on the curve, as in Resolve.
    touch.addEventListener("pointerdown", (e) => { if (!e.altKey) return; e.preventDefault(); e.stopPropagation(); const t = clamp(Math.round(back(e.clientX - graph.getBoundingClientRect().left - PAD) * d.view.fps) / d.view.fps, 0, long); const n = Math.round(whenOf(d, c, t) * d.view.fps), v = d.core.pose(c.list, c.index, n)?.values[k]; if (v === undefined || beats.some((b) => Math.abs(b.t - t) < 0.5 / d.view.fps)) return; d.edit(put(c, { [k]: [...beats, { t: quarter(t), v: Math.round(v * 1000) / 1000, ease: "linear" as const }].sort((a, b) => a.t - b.t) })) })
    const parts: SVGElement[] = [svg("line", "lane-now", { x1: gx(c.pose.t), x2: gx(c.pose.t), y1: 0, y2: HIGH }), touch, line]
    beats.forEach((b, i) => {
      // Handles show on both sides of a chosen key.
      for (const [j, side] of [[i, 1], [i + 1, 0]] as const) {
        const a = beats[j - 1], z = beats[j]; if (!a || !z || !chosen(k, b)) continue; const q = curves[j]!, dt = z.t - a.t, dv = z.v - a.v, hx = gx(a.t + dt * q[side * 2]!), hy = y(a.v + dv * q[side * 2 + 1]!), pull = svg("g", "pull"); pull.setAttribute("aria-label", side ? "Ease into the key" : "Ease out of the key")
        parts.push(svg("line", "arm", { x1: gx(b.t), y1: y(b.v), x2: hx, y2: hy })); pull.append(svg("circle", "reach", { cx: hx, cy: hy, r: 10 }), svg("circle", "ball", { cx: hx, cy: hy, r: 4 })); parts.push(pull)
        pull.addEventListener("pointerdown", (e) => begin(e, { move: (m) => {
          // A stretch between two equal values has no height, so there only the time counts.
          const nx = clamp(q[side * 2]! + back(m.clientX - hold!.x) / dt, 0, 1), ny = Math.abs(dv) < 1e-9 ? q[side * 2 + 1]! : clamp(q[side * 2 + 1]! - value(m.clientY - hold!.y) / dv, -10, 10), r = (v: number) => Math.round(v * 1000) / 1000, next = side ? [r(q[0]), r(q[1]), r(nx), r(ny)] : [r(nx), r(ny), r(q[2]), r(q[3])]
          live({ [k]: beats.map((o, n) => n === j ? { ...o, ease: next as unknown as Ease } : o) }) }, up: () => {} }))
      }
    })
    for (const b of beats) { const cx = gx(b.t), cy = y(b.v), g = svg("g", `beat${chosen(k, b) ? " on" : ""}`); g.append(svg("rect", "reach", { x: cx - 9, y: cy - 9, width: 18, height: 18 }), svg("rect", "gem", { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, rx: 1.5, transform: `rotate(45 ${cx} ${cy})` })); g.setAttribute("aria-label", `${NAMES[k]} at ${b.t.toFixed(2)} s on the curve`); g.addEventListener("pointerdown", (e) => { pick(e, c, k, b); begin(e, { move: dragging(c, back, { k, by: value }), up: (moved) => { if (!moved) go(c, b.t) } }) }); parts.push(g) }
    graph.replaceChildren(...parts)
    const one = beats.filter((b, i) => i && chosen(k, b)), same = one.length ? one.map((b) => typeof b.ease === "string" ? b.ease : b.ease ? "" : "in-out") : [""]; ease.set(same.every((s) => s === same[0]) ? same[0]! : ""); ease.off(!one.length)
  }
  let graphScale: { mid: number; span: number } | undefined
  const some = () => picked.size > 0 && !!chosenOf(d); touched.keys = some
  const offs = [follow(d, () => wake()), loop(() => { draw(); return !!latest }, true), command("delete", remove), command("delete.ripple", remove)]
  return () => { for (const off of offs) off(); removeEventListener("pointerdown", away, true); if (touched.keys === some) touched.keys = () => false }
}

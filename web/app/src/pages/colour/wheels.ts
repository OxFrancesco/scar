// The four wheels. A drag anywhere on one moves its colour by as much as the hand moves, a drag on the ring turns red, green and blue together, and the
// numbers below are the same values to type.
import { el, number } from "../kit.ts"
import { type Four, type Grader, level, REST, type Value, type Wheel } from "./grader.ts"

/** Where red, green and blue lie, as on a vectorscope: red at the top, then against the clock. */
const ANGLES = [103, 223, 343].map((a) => a * Math.PI / 180)
/** How much the rim is, how much a turn of the ring by one pixel, and how far the numbers go. */
const WHEELS: ReadonlyArray<{ readonly id: Wheel; readonly name: string; readonly rim: number; readonly ring: number; readonly min: number; readonly max: number }> = [
  { id: "lift", name: "Lift", rim: 0.2, ring: 0.0015, min: -1, max: 1 }, { id: "gamma", name: "Gamma", rim: 0.4, ring: 0.003, min: -1, max: 1 }, { id: "gain", name: "Gain", rim: 0.5, ring: 0.004, min: 0, max: 8 }, { id: "offset", name: "Offset", rim: 0.2, ring: 0.0015, min: -1, max: 1 },
]
export const VALUES: ReadonlyArray<{ readonly id: Value; readonly name: string; readonly min: number; readonly max: number; readonly step: number }> = [
  { id: "temperature", name: "Temp", min: -100, max: 100, step: 1 }, { id: "tint", name: "Tint", min: -100, max: 100, step: 1 }, { id: "exposure", name: "Exposure", min: -6, max: 6, step: 0.01 }, { id: "contrast", name: "Contrast", min: 0, max: 4, step: 0.01 }, { id: "pivot", name: "Pivot", min: 0, max: 1, step: 0.005 },
  { id: "saturation", name: "Saturation", min: 0, max: 4, step: 0.01 }, { id: "hue", name: "Hue", min: -180, max: 180, step: 1 }, { id: "highlights", name: "Highlights", min: -100, max: 100, step: 1 }, { id: "shadows", name: "Shadows", min: -100, max: 100, step: 1 },
]
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** Where the puck lies for red, green and blue, 1 being the rim, and the other way round with what all three have in common left as it is. */
const puckOf = (v: Four, rest: number, rim: number) => { let x = 0, y = 0; ANGLES.forEach((a, i) => { x += (v[i]! - rest) * Math.cos(a); y += (v[i]! - rest) * Math.sin(a) }); return { x: x * 2 / 3 / rim, y: y * 2 / 3 / rim } }
const colourOf = (x: number, y: number, was: Four, rim: number): Four => { const all = (was[0] + was[1] + was[2]) / 3; return [...ANGLES.map((a) => all + (x * Math.cos(a) + y * Math.sin(a)) * rim), was[3]] as unknown as Four }

/** What's dragged by its own way: `move` gets how far the hand went since the last time, ten times less with Shift. */
const pull = (node: Element, o: { down: () => void; move: (dx: number, dy: number) => void; up: () => void }) => {
  let x = 0, y = 0, held = false
  node.addEventListener("pointerdown", ((e: PointerEvent) => { if (e.button) return; e.stopPropagation(); held = true; x = e.clientX; y = e.clientY; node.setPointerCapture(e.pointerId); o.down() }) as EventListener)
  node.addEventListener("pointermove", ((e: PointerEvent) => { if (!held) return; const k = e.shiftKey ? 0.1 : 1, dx = (e.clientX - x) * k, dy = (e.clientY - y) * k; x = e.clientX; y = e.clientY; if (dx || dy) o.move(dx, dy) }) as EventListener)
  const end = () => { if (held) { held = false; o.up() } }; node.addEventListener("pointerup", end); node.addEventListener("pointercancel", end)
}
const svg = (tag: string, a: Record<string, string>) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e }

const wheel = (g: Grader, w: (typeof WHEELS)[number]) => {
  const rest = level(w.id), now = (): Four => g.node[w.id] ?? rest, h = g.hand<Four>((n, v) => ({ ...n, [w.id]: v.map((x) => clamp(x, w.min, w.max)) }))
  const disc = el("div", "disc"), puck = el("i", "puck"), ring = svg("svg", { viewBox: "-80 -80 160 160", class: "ring" }), ticks = svg("g", {}); disc.append(el("i", "cross"), puck)
  for (let i = 0; i < 72; i++) ticks.append(svg("path", { d: `M0 -79V${i % 6 ? -74 : -71}`, transform: `rotate(${i * 5})` })); ring.append(svg("circle", { r: "75", class: "touch" }), ticks)
  disc.tabIndex = 0; disc.role = "slider"; disc.ariaLabel = `${w.name}, colour`; ring.setAttribute("tabindex", "0"); ring.setAttribute("role", "slider"); ring.setAttribute("aria-label", `${w.name} master`)
  let x = 0, y = 0, all = 0; const place = () => { const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l } h.live(colourOf(x, y, now(), w.rim)) }
  pull(disc, { down: () => { ({ x, y } = puckOf(now(), rest[0], w.rim)); disc.classList.add("held") }, move: (dx, dy) => { const r = disc.clientWidth / 2; x += dx / r * 0.5; y -= dy / r * 0.5; place() }, up: () => { disc.classList.remove("held"); h.done() } })
  pull(ring, { down: () => { all = now()[3] }, move: (dx, dy) => { all = clamp(all + (dx - dy) * w.ring, w.min, w.max); const n = now(); h.live([n[0], n[1], n[2], all]) }, up: h.done })
  disc.ondblclick = () => { h.live([rest[0], rest[1], rest[2], now()[3]]); h.done() }; ring.addEventListener("dblclick", () => { const n = now(); h.live([n[0], n[1], n[2], rest[3]]); h.done() })
  disc.onkeydown = (e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); ({ x, y } = puckOf(now(), rest[0], w.rim)); const k = e.shiftKey ? 0.1 : 0.02; x += d[0] * k; y += d[1] * k; place(); h.done() }
  ring.addEventListener("keydown", (e) => { const d = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 } as Record<string, number>)[(e as KeyboardEvent).key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const n = now(); h.live([n[0], n[1], n[2], clamp(n[3] + d * w.ring * ((e as KeyboardEvent).shiftKey ? 20 : 4), w.min, w.max)]); h.done() })
  const cells = (["Red", "Green", "Blue", "Master"] as const).map((name, i) => { const c = number(`${w.name}, ${name.toLowerCase()}`, { min: w.min, max: Math.min(w.max, 4), step: 0.001, rest: rest[i]!, digits: 2 }, { live: (v) => { const n = [...now()]; n[i] = v; h.live(n as unknown as Four) }, done: h.done }); c.el.classList.add("cell", ["red", "green", "blue", "every"][i]!); return c })
  const face = el("div", "face"); face.append(ring, disc)
  return { el: el("div", "wheel", el("h3", "", w.name), el("div", "room", face), el("div", "cells", ...cells.map((c) => c.el))), show: () => {
    const v = now(), p = puckOf(v, rest[0], w.rim), l = Math.max(1, Math.hypot(p.x, p.y))
    puck.style.transform = `translate(-50%, -50%) translate(${p.x / l * 50}cqw, ${-p.y / l * 50}cqw)`; ticks.setAttribute("transform", `rotate(${(v[3] - rest[3]) / w.ring * 0.5})`); cells.forEach((c, i) => c.set(v[i]!)); disc.ariaValueText = cells.slice(0, 3).map((_, i) => v[i]!.toFixed(2)).join(", "); ring.setAttribute("aria-valuetext", v[3].toFixed(2))
  } }
}

export const wheels = (g: Grader, node: HTMLElement) => {
  const values = VALUES.map((v) => { const c = number(v.name, { min: v.min, max: v.max, step: v.step, rest: REST[v.id], digits: v.step >= 1 ? 0 : v.step < 0.01 ? 3 : 2 }, g.hand((n, x) => ({ ...n, [v.id]: x }))); c.el.classList.add("cell"); return { c, id: v.id } }), all = WHEELS.map((w) => wheel(g, w))
  node.append(el("div", "values", ...values.map((v) => v.c.el)), el("div", "wheels", ...all.map((w) => w.el)))
  return g.on(() => { for (const { c, id } of values) c.set(g.node[id] ?? REST[id]); for (const w of all) w.show() })
}

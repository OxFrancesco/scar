// Windows: which part of the picture a node changes. The numbers are here, and the shape itself is drawn over the picture, where a hand moves it.
import { loop } from "../../page/feel.ts"
import { button, choose, el, number, toggle } from "../kit.ts"
import { written } from "../commands.ts"
import { type Grader, type GradeWindow, WINDOW } from "./grader.ts"

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
type Shape = GradeWindow["shape"] | "none"
export const windows = (g: Grader, node: HTMLElement) => {
  const shape = choose<Shape>("Window", [["none", "None"], ["round", "Round"], ["box", "Box"], ["gradient", "Gradient"]], g.hand((n, v) => { const { window, ...rest } = n; return v === "none" ? rest : { ...rest, window: { ...WINDOW, ...window, shape: v } } }))
  const set = (k: Exclude<keyof typeof WINDOW, never>, by = 1) => g.hand<number>((n, v) => n.window ? { ...n, window: { ...n.window, [k]: v / by } } : n), part = { min: 0, max: 200, step: 0.5, digits: 1 }
  const all = [["x", "Across", { min: -50, max: 150, step: 0.5, rest: 50, digits: 1 }, 100], ["y", "Down", { min: -50, max: 150, step: 0.5, rest: 50, digits: 1 }, 100], ["width", "Width", { ...part, rest: 50 }, 200], ["height", "Height", { ...part, rest: 50 }, 200], ["turn", "Turn", { min: -180, max: 180, step: 1, rest: 0, digits: 0 }, 1], ["soft", "Softness", { min: 0, max: 200, step: 0.5, rest: 10, digits: 1 }, 100]] as const
  const numbers = all.map(([k, name, r, by]) => ({ k, by, c: number(name, r, set(k, by)) })), invert = toggle("Outside Instead", g.hand((n, on) => n.window ? { ...n, window: { ...n.window, invert: on } } : n)), body = el("div", "two", ...numbers.map((x) => x.c.el)), mask = button(`Show What's Picked  ${written("grade.highlight")}`, () => g.show({ mask: g.view.mask ? null : "grey" }), { icon: "mask", only: true })
  node.append(el("div", "bar-row", shape.el, mask), body, invert.el); g.use("window")
  const off = g.on(() => { const w = g.node.window; shape.set(w?.shape ?? "none"); body.hidden = invert.el.hidden = !w; mask.ariaPressed = String(!!g.view.mask); mask.disabled = !w && !g.node.pick; if (!w) return; for (const { k, by, c } of numbers) { c.set((w[k] ?? WINDOW[k]) * by); c.el.hidden = w.shape === "gradient" && (k === "width" || k === "height") } invert.set(!!w.invert) })
  return () => { off(); if (g.tool === "window") g.use(null) }
}

const NS = "http://www.w3.org/2000/svg", make = (tag: string, name: string) => { const e = document.createElementNS(NS, tag); e.setAttribute("class", name); return e }, put = (e: Element, a: Record<string, number | string>) => { for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)) }
/** The open node's window over the picture. Drag it to move it, its knobs to change its size, its turn and how soft it is. */
export const windowHands = (g: Grader, over: HTMLElement) => {
  const svg = make("svg", "hands") as SVGSVGElement, body = make("g", ""), knobs = ["left", "right", "top", "bottom", "corner", "turn", "soft"] as const, stem = make("path", "stem"); const shapes = new Map<string, Element>()
  svg.append(body); over.append(svg)
  const dot = new Map(knobs.map((k) => { const e = make("circle", `knob ${k}`); put(e, { r: 6 }); return [k, e] as const }))
  const scene = () => {
    const w = g.node.window, a = g.desk.core.answer, t = g.target; if (g.tool !== "window" || !w || !a || !t || g.view.plain) return undefined
    const lies = g.desk.core.lies(t.who, clamp(Math.floor(g.desk.time * a.fps + 1e-4), 0, a.frames - 1)); if (!lies) return undefined
    const k = over.clientWidth / a.width, v = { ...WINDOW, ...w }, m = lies.matrix
    return { shape: w.shape, k, lies, cx: (m[0] * v.x + m[1] * v.y + m[2]) * k, cy: (m[3] * v.x + m[4] * v.y + m[5]) * k, rx: Math.max(1, v.width * lies.w * k), ry: Math.max(1, v.height * lies.h * k), turn: lies.turn[0] + lies.turn[1] * v.turn, soft: v.soft * lies.h * k }
  }
  let shown = "", kind = ""
  const draw = () => {
    const s = scene(), key = JSON.stringify(s ?? null); if (key === shown) return; shown = key; svg.style.display = s ? "" : "none"; if (!s) return
    if (kind !== s.shape) { kind = s.shape; shapes.clear(); for (const n of ["out", "in", "edge", "area"]) shapes.set(n, make(s.shape === "round" ? "ellipse" : s.shape === "box" ? "rect" : n === "area" ? "rect" : "path", n)); body.replaceChildren(shapes.get("area")!, shapes.get("out")!, shapes.get("in")!, shapes.get("edge")!, stem, ...[...dot].filter(([n]) => s.shape !== "gradient" || n === "turn" || n === "soft").map(([, e]) => e)) }
    put(svg, { width: over.clientWidth, height: over.clientHeight }); put(body, { transform: `translate(${s.cx} ${s.cy}) rotate(${s.turn})` }); const d = s.soft / 2, far = over.clientWidth * 2
    const size = (n: string, by: number) => { const e = shapes.get(n)!, rx = Math.max(0, s.rx + by), ry = Math.max(0, s.ry + by); if (s.shape === "round") put(e, { rx, ry }); else if (s.shape === "box") put(e, { x: -rx, y: -ry, width: rx * 2, height: ry * 2, ...(n === "out" ? { rx: Math.max(0, by), ry: Math.max(0, by) } : {}) }); else if (n === "area") put(e, { x: -far, y: -14, width: far * 2, height: 28 }); else put(e, { d: `M${-far} ${by}H${far}` }) }
    size("area", 0); size("edge", 0); size("out", d); size("in", -d); const top = s.shape === "gradient" ? -46 : -s.ry - 28, r = Math.SQRT1_2
    put(stem, { d: `M0 ${s.shape === "gradient" ? 0 : -s.ry}V${top}` }); const at: Record<(typeof knobs)[number], [number, number]> = { left: [-s.rx, 0], right: [s.rx, 0], top: [0, -s.ry], bottom: [0, s.ry], corner: s.shape === "round" ? [s.rx * r, s.ry * r] : [s.rx, s.ry], turn: [0, top], soft: s.shape === "gradient" ? [60, d] : s.shape === "round" ? [-(s.rx + d) * r, (s.ry + d) * r] : [-(s.rx + d * r), s.ry + d * r] }
    for (const [n, e] of dot) put(e, { cx: at[n][0], cy: at[n][1] })
  }
  const h = g.hand<Partial<GradeWindow>>((n, v) => n.window ? { ...n, window: { ...n.window, ...v } } : n); let held: { what: string; x: number; y: number; s: NonNullable<ReturnType<typeof scene>>; w: Required<Omit<GradeWindow, "invert">> } | undefined
  svg.addEventListener("pointerdown", (e) => { const what = (e.target as Element).getAttribute("class")?.replace("knob ", "") ?? "", s = scene(), w = g.node.window; if (e.button || !s || !w) return; e.stopPropagation(); held = { what, x: e.clientX, y: e.clientY, s, w: { ...WINDOW, ...w } }; svg.setPointerCapture(e.pointerId) })
  svg.addEventListener("pointermove", (e) => {
    if (!held) return; const { s, w } = held, r = over.getBoundingClientRect(), a = s.turn * Math.PI / 180, X = e.clientX - r.left - s.cx, Y = e.clientY - r.top - s.cy, u = X * Math.cos(a) + Y * Math.sin(a), v = Y * Math.cos(a) - X * Math.sin(a), wide = s.lies.w * s.k, high = s.lies.h * s.k
    if (held.what === "left" || held.what === "right") h.live({ width: Math.max(0.005, Math.abs(u) / wide) }); else if (held.what === "top" || held.what === "bottom") h.live({ height: Math.max(0.005, Math.abs(v) / high) })
    else if (held.what === "corner") { const k = s.shape === "round" ? Math.SQRT2 : 1; if (e.shiftKey) { const f = Math.max(Math.abs(u) * k / s.rx, Math.abs(v) * k / s.ry); h.live({ width: Math.max(0.005, w.width * f), height: Math.max(0.005, w.height * f) }) } else h.live({ width: Math.max(0.005, Math.abs(u) * k / wide), height: Math.max(0.005, Math.abs(v) * k / high) }) }
    else if (held.what === "turn") { let t = Math.atan2(X, -Y) * 180 / Math.PI; if (e.shiftKey) t = Math.round(t / 15) * 15; t = (t - s.lies.turn[0]) * s.lies.turn[1]; h.live({ turn: ((t % 360) + 540) % 360 - 180 }) }
    else if (held.what === "soft") { const d = s.shape === "gradient" ? Math.abs(v) : s.shape === "round" ? Math.max(0, Math.hypot(u, v) - Math.hypot(s.rx, s.ry) * Math.SQRT1_2) : Math.max(0, (Math.abs(u) - s.rx + Math.abs(v) - s.ry) / Math.SQRT2); h.live({ soft: clamp(d * 2 / high, 0, 4) }) }
    else {
      // The way back from the screen to the picture, which can be moved, turned and flipped.
      const m = s.lies.matrix, by = m[0] * m[4] - m[1] * m[3] || 1e-9, X = (e.clientX - held.x) / s.k, Y = (e.clientY - held.y) / s.k; h.live({ x: clamp(w.x + (X * m[4] - Y * m[1]) / by, -2, 3), y: clamp(w.y + (Y * m[0] - X * m[3]) / by, -2, 3) })
    }
  })
  const end = () => { if (held) { held = undefined; h.done() } }; svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end)
  const off = loop(() => { draw(); return false }, true), quiet = g.on(draw); return () => { off(); quiet(); svg.remove() }
}

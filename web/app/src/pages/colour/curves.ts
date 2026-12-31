// Curves. A press on the line makes a point and moves it, a right click or a double click takes one away. The core works out how the line runs between them.
import { button, el, menu } from "../kit.ts"
import { type CurveId, type Grader, measure, type Points } from "./grader.ts"

interface Kind { readonly id: CurveId; readonly name: string; readonly long: number; readonly low: number; readonly high: number; readonly rest: number | "line" }
const KINDS: ReadonlyArray<Kind> = [
  { id: "master", name: "All", long: 1, low: 0, high: 1, rest: "line" }, { id: "red", name: "Red", long: 1, low: 0, high: 1, rest: "line" }, { id: "green", name: "Green", long: 1, low: 0, high: 1, rest: "line" }, { id: "blue", name: "Blue", long: 1, low: 0, high: 1, rest: "line" },
  { id: "hueHue", name: "Hue vs Hue", long: 360, low: -90, high: 90, rest: 0 }, { id: "hueSaturation", name: "Hue vs Saturation", long: 360, low: 0, high: 2, rest: 1 }, { id: "hueLuminance", name: "Hue vs Luminance", long: 360, low: -1, high: 1, rest: 0 }, { id: "luminanceSaturation", name: "Luminance vs Saturation", long: 1, low: 0, high: 2, rest: 1 },
]
let open: CurveId = "master"
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), same = (a: Points, b: Points) => JSON.stringify(a) === JSON.stringify(b), LINE: Points = [[0, 0], [1, 1]]

export const curves = (g: Grader, node: HTMLElement) => {
  const box = el("div", "curve"), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path"), dots = el("div", "contents"); svg.setAttribute("viewBox", "0 0 1000 1000"); svg.setAttribute("preserveAspectRatio", "none"); svg.append(path); box.append(svg, dots); box.tabIndex = 0; box.role = "group"
  const kind = () => KINDS.find((k) => k.id === open)!, points = (): Points => g.node.curves?.[open] ?? (kind().rest === "line" ? LINE : [])
  const h = g.hand<Points>((n, p) => { const { [open]: _, ...rest } = n.curves ?? {}; return { ...n, curves: { ...rest, ...(p.length && !(kind().rest === "line" && same(p, LINE)) ? { [open]: p } : {}) } } })
  let picked = -1
  const reset = button("Reset", () => { picked = -1; h.live([]); h.done() }, { icon: "reset", only: true }), taste = button("Pick in the Picture", () => g.use(g.tool === "curve" ? null : "curve"), { icon: "pipette", only: true })
  const what = menu<CurveId>("Curve", KINDS.map((k) => [k.id, k.name]), { live: (v) => { open = v; picked = -1; if (g.tool === "curve") g.use(null); show() }, done: () => {} }); what.el.classList.add("which")
  node.append(el("div", "bar-row", what.el, el("div", "pair", taste, reset)), box)
  const heights = (p: Points, count: number) => { const k = kind(); return !p.length ? new Float64Array(count).fill(k.rest as number) : g.desk.core.bend(p, k.long === 360 ? 360 : 0, count) }
  const show = () => {
    const k = kind(), p = points(), line = heights(p, 161); what.set(open); box.dataset.kind = k.long === 360 ? "hue" : k.rest === "line" ? k.id : "light"; box.ariaLabel = k.name; taste.ariaPressed = String(g.tool === "curve"); reset.disabled = !g.node.curves?.[open]
    path.setAttribute("d", [...line].map((y, i) => `${i ? "L" : "M"}${i * 6.25} ${clamp(1000 - (y - k.low) / (k.high - k.low) * 1000, -20, 1020)}`).join(""))
    while (dots.childElementCount > p.length) dots.lastElementChild!.remove(); while (dots.childElementCount < p.length) dots.append(el("i", "dot"))
    p.forEach(([x, y], i) => { const d = dots.children[i] as HTMLElement; d.style.left = `${x / k.long * 100}%`; d.style.top = `${100 - (y - k.low) / (k.high - k.low) * 100}%`; d.classList.toggle("on", i === picked) })
  }
  // The place of a pointer in the curve's own numbers, and the point that's close to it.
  const at = (e: MouseEvent) => { const r = box.getBoundingClientRect(), k = kind(); return { x: (e.clientX - r.left) / r.width * k.long, y: k.low + (1 - (e.clientY - r.top) / r.height) * (k.high - k.low), r } }
  const near = (e: MouseEvent) => { const { r } = at(e), k = kind(); let best = -1, off = 14; points().forEach(([x, y], i) => { const d = Math.hypot(r.left + x / k.long * r.width - e.clientX, r.top + (1 - (y - k.low) / (k.high - k.low)) * r.height - e.clientY); if (d < off) { off = d; best = i } }); return best }
  const remove = (i: number) => { const p = points(); if (i < 0 || !p[i] || kind().rest === "line" && p.length <= 2) return; picked = -1; h.live(p.filter((_, k) => k !== i)); h.done() }
  const add = (x: number, y?: number) => { const p = points(), k = kind(), line = y ?? heights(p, 361)[Math.round(clamp(x / k.long, 0, 1) * 360)]!, all = [...p, [x, line] as const].sort((a, b) => a[0] - b[0]); picked = all.findIndex((q) => q[0] === x); return all }
  let held: { x: number; y: number; px: number; py: number; moved: boolean; fresh: boolean } | undefined
  box.onpointerdown = (e) => {
    if (e.button) return; box.focus({ preventScroll: true }); const p = at(e); let i = near(e), fresh = false; if (i < 0) { h.live(add(clamp(p.x, 0, kind().long))); i = picked; fresh = true } picked = i; const q = points()[i]; if (!q) return
    held = { x: q[0], y: q[1], px: e.clientX, py: e.clientY, moved: false, fresh }; box.setPointerCapture(e.pointerId); show()
  }
  box.onpointermove = (e) => {
    if (!held) return; const k = kind(), r = box.getBoundingClientRect(), s = e.shiftKey ? 0.1 : 1, all = [...points()], gap = k.long / 200; if (!held.moved && Math.hypot(e.clientX - held.px, e.clientY - held.py) < 2) return
    held.moved = true; held.x += (e.clientX - held.px) / r.width * k.long * s; held.y -= (e.clientY - held.py) / r.height * (k.high - k.low) * s; held.px = e.clientX; held.py = e.clientY
    all[picked] = [clamp(held.x, picked ? all[picked - 1]![0] + gap : 0, picked < all.length - 1 ? all[picked + 1]![0] - gap : k.long), clamp(held.y, k.low, k.high)]; h.live(all)
  }
  const end = () => { if (!held) return; const { moved, fresh } = held; held = undefined; if (moved || fresh) h.done(); show() }; box.onpointerup = end; box.onpointercancel = end
  box.ondblclick = (e) => remove(near(e)); box.oncontextmenu = (e) => { e.preventDefault(); remove(near(e)) }
  box.onkeydown = (e) => {
    const k = kind(), p = points(), q = p[picked], d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key]; if (!q) return
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); return remove(picked) }
    if (!d) return; e.preventDefault(); e.stopPropagation(); const s = e.shiftKey ? 0.05 : 0.01, all = [...p]; all[picked] = [clamp(q[0] + d[0] * s * k.long, picked ? p[picked - 1]![0] + 0.001 : 0, picked < p.length - 1 ? p[picked + 1]![0] - 0.001 : k.long), clamp(q[1] + d[1] * s * (k.high - k.low), k.low, k.high)]; h.live(all); h.done()
  }
  tasted = (c) => {
    // A colour of the picture gets a point of its own, and two beside it hold the rest of the line where it is.
    const m = measure(c), k = kind(), x = k.long === 360 ? m.hue : m.luminance, room = k.long / 12, p = points(); let all: Points = p
    if (k.rest === "line") all = add(clamp(x, 0.001, 0.999)); else { const line = heights(p, 361), put = (v: number) => { const u = k.long === 360 ? (v + 360) % 360 : clamp(v, 0, 1); if (!all.some((q) => Math.abs(q[0] - u) < room / 2)) all = [...all, [u, line[Math.round(u / k.long * 360)]!] as const].sort((a, b) => a[0] - b[0]) }; put(x); put(x - room); put(x + room); picked = all.findIndex((q) => Math.abs(q[0] - x) < 1e-6) }
    h.live(all); h.done(); g.use(null)
  }
  const off = g.on(show); return () => { off(); tasted = undefined; if (g.tool === "curve") g.use(null) }
}
/** What to do with a colour that was pressed in the picture while a curve waits for one. */
export let tasted: ((c: readonly [number, number, number]) => void) | undefined

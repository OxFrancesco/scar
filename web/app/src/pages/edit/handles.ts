// Handles on the picture for what's chosen: drag it to move it, a corner or a side to resize it, the knob above its anchor to turn it. A mask and the two ends of
// a dynamic zoom have theirs while a hand works on them in the inspector. All of it lies over the film, which it may leave.
//
// As in Resolve, Shift keeps a move on one axis, and sizes change around the anchor. With Shift a corner goes both ways by itself and turning goes in steps of
// 15 degrees. With Alt the opposite side stays where it is. Ctrl or Command leaves the guides alone.
import { type Rect, type Step, step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { buzz, clamp, loop, wake } from "../../page/feel.ts"
import { MAC, command } from "../commands.ts"
import { type Beat, type Chosen, type Dial, chosenOf, keysOf, mode, movesOf, setting, touched, whenOf, writes } from "./parts/moving.ts"
import { type Mask, maskOf, zoomOf } from "./parts/transform.ts"

type P = readonly [number, number]
type Matrix = Chosen["pose"]["matrix"]
const NS = "http://www.w3.org/2000/svg", svg = <K extends keyof SVGElementTagNameMap>(tag: K, cls = "") => { const e = document.createElementNS(NS, tag); if (cls) e.setAttribute("class", cls); return e }
const on = (m: Matrix, [x, y]: P): P => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]]
const back = (m: Matrix, [x, y]: P): P => { const q = m[0] * m[4] - m[1] * m[3] || 1e-9, a = x - m[2], b = y - m[5]; return [(a * m[4] - b * m[1]) / q, (b * m[0] - a * m[3]) / q] }
const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k], dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1], one = (a: P): P => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n] }
/** The eight handles of a box, around it from the top left: which side they pull across and down. */
const SPOTS: ReadonlyArray<P> = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const spots = (r: Rect): ReadonlyArray<P> => SPOTS.map(([x, y]) => [r[0] + r[2] * (x + 1) / 2, r[1] + r[3] * (y + 1) / 2])
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const
/** How near, in pixels of the screen, a guide pulls. */
const NEAR = 7

/** What's being dragged: `to` says what a place of the pointer changes, in pixels of the film. */
interface Hold { readonly to: (p: P, e: PointerEvent) => ReadonlyArray<Step>; readonly off: P; readonly click?: ((e: PointerEvent) => void) | undefined; moved: boolean; readonly x: number; readonly y: number; readonly id: number }
let visible = true

export const handles = (d: Desk, node: HTMLElement) => {
  const app = node.closest<HTMLElement>(".app"), stage = app?.querySelector<HTMLElement>(".stage"), canvas = () => app?.querySelector<HTMLElement>(".canvas")
  const root = svg("svg", "handles"), under = svg("polygon", "under"), line = svg("polygon", "line"), trail = svg("g", "trail"), guides = svg("g", "guides"), knobs = svg("g", "knobs"), other = svg("g", "ends")
  root.append(under, trail, other, line, guides, knobs); let host: HTMLElement | undefined, k = 1, hold: Hold | undefined, drawn = "", lines: ReadonlyArray<readonly ["x" | "y", number]> = []
  /** Under a finger the corners are enough, and need more room. */
  const thumb = !!app?.classList.contains("hand"), corners = (all: Knob[]) => thumb ? all.filter((_, i) => i % 2 === 0) : all
  const film = () => { const a = d.core.answer; return { w: a?.width ?? 1, h: a?.height ?? 1 } }, points = (all: ReadonlyArray<P>) => all.map(([x, y]) => `${(x * k).toFixed(2)},${(y * k).toFixed(2)}`).join(" ")
  const place = (e: PointerEvent): P => { const r = host!.getBoundingClientRect(); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k] }

  // ---- guides: the middle, the edges and the safe area
  const targets = (c: Chosen) => { const { w, h } = film(), s = c.pose.safe; return { x: [w / 2, 0, w, s[0], s[0] + s[2]], y: [h / 2, 0, h, s[1], s[1] + s[3]] } }
  const free = (e: PointerEvent) => MAC ? e.metaKey : e.ctrlKey
  const guide = (next: typeof lines) => { if (next.some(([a, v]) => !lines.some(([b, w]) => a === b && v === w))) buzz(4); lines = next }
  /** How far the nearest of these is from a guide, when it's near enough. */
  const pull = (all: ReadonlyArray<number>, to: ReadonlyArray<number>) => { let best: { by: number; at: number } | undefined; for (const v of all) for (const t of to) if (Math.abs(t - v) * k < NEAR && (!best || Math.abs(t - v) < Math.abs(best.by) - 1e-6)) best = { by: t - v, at: t }; return best }

  // ---- dragging
  const begin = (e: PointerEvent, from: P, to: Hold["to"], click?: Hold["click"]) => {
    if (e.button || !host) return; e.preventDefault(); e.stopPropagation(); const p = place(e), c = chosenOf(d); d.halt()
    // On a locked track a click still chooses, and a pull does nothing.
    if (c && d.cutter.isShut(c.list, c.index)) to = () => []
    hold = { to, off: [from[0] - p[0], from[1] - p[1]], click, moved: false, x: e.clientX, y: e.clientY, id: e.pointerId }; root.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.(); wake()
  }
  root.addEventListener("pointermove", (e) => {
    const h = hold; if (!h || e.pointerId !== h.id) return; if (!h.moved && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 3) return; h.moved = true
    // A mouse can report many places for one picture of the screen. The last one counts.
    latest = e; wake()
  })
  let latest: PointerEvent | undefined
  const follow = () => { const e = latest, h = hold; latest = undefined; if (!e || !h) return; const all = h.to(add(place(e), h.off), e); if (all.length) { if (!d.busy) d.begin(); d.live(all) } }
  const end = (e: PointerEvent) => { const h = hold; if (!h || e.pointerId !== h.id) return; follow(); hold = undefined; guide([]); if (d.busy) d.commit(); if (!h.moved) h.click?.(e); drawn = ""; wake() }
  root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end)
  // Escape while something is held puts it back.
  const esc = (e: KeyboardEvent) => { if (e.key !== "Escape" || !hold) return; e.preventDefault(); e.stopImmediatePropagation(); hold = undefined; latest = undefined; guide([]); if (d.busy) d.cancel(); drawn = ""; wake() }
  addEventListener("keydown", esc, true)

  /** A click that moved nothing goes to what lies under it. */
  const tap = (c: Chosen) => (e: PointerEvent) => {
    const p = place(e), hit = d.core.boxes(c.n).filter((b) => b.opacity > 0.05 && p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h).at(-1), l = hit && d.view.layers[hit.layer]
    if (l && l.id !== c.id) return d.select({ kind: "layer", id: l.id })
    if (c.list === "clips" || !l) return d.play()
    if (c.kind === "text") { const t = node.closest(".slot")?.querySelector<HTMLTextAreaElement>(".field-in textarea"); t?.focus(); t?.select() }
  }
  const set = (values: Partial<Record<Dial, number>>) => { const c = chosenOf(d); return c ? setting(d, c, values) : [] }
  const moving = (c: Chosen) => {
    const v = c.pose.values, all = spots(c.pose.seen).map((p) => on(c.pose.matrix, p)), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), t = targets(c)
    return ([x, y]: P, e: PointerEvent) => {
      touched.dial = "x"; if (e.shiftKey) { if (Math.abs(x) >= Math.abs(y)) y = 0; else x = 0 }
      const a = free(e) || e.shiftKey && !x ? undefined : pull([x0 + x, (x0 + x1) / 2 + x, x1 + x], t.x), b = free(e) || e.shiftKey && !y ? undefined : pull([y0 + y, (y0 + y1) / 2 + y, y1 + y], t.y)
      guide([...(a ? [["x", a.at] as const] : []), ...(b ? [["y", b.at] as const] : [])])
      return set({ x: Math.round((v.x + x + (a?.by ?? 0)) * 10) / 10, y: Math.round((v.y + y + (b?.by ?? 0)) * 10) / 10 })
    }
  }
  const sizing = (c: Chosen, [sx, sy]: P, from: P, across: P) => {
    const m = c.pose.matrix, v = c.pose.values, ux = one([m[0], m[3]]), uy = one([m[1], m[4]]), pivot = on(m, [c.pose.box[0] + c.pose.box[2] * v.anchorX, c.pose.box[1] + c.pose.box[3] * v.anchorY]), t = targets(c), straight = Math.abs(v.rotation % 90) < 0.01
    const local = (p: P, q: P): P => { const w = add(p, q, -1); return [dot(w, ux), dot(w, uy)] }
    return (p: P, e: PointerEvent) => {
      touched.dial = sx && sy ? "scale" : sx ? "scaleX" : "scaleY"
      // Around the anchor, unless that lies on the side that's pulled.
      const o = local(from, pivot), fixed = e.altKey || sx && Math.abs(o[0]) * k < 4 || sy && Math.abs(o[1]) * k < 4, base = fixed ? across : pivot, u0 = local(from, base), both = sx !== 0 && sy !== 0 && !e.shiftKey
      const least = (r: number) => Math.max(r, 0.01), ratio = (p: P): P => { const u = local(p, base); if (both) { const r = least(dot(u, u0) / dot(u0, u0)); return [r, r] } return [sx ? least(u[0] / u0[0]) : 1, sy ? least(u[1] / u0[1]) : 1] }
      const spot = (r: P) => add(add(base, ux, u0[0] * r[0]), uy, u0[1] * r[1])
      let r = ratio(p), at = spot(r); const seen: Array<readonly ["x" | "y", number]> = []
      if (straight && !free(e)) {
        const w = add(from, base, -1), a = Math.abs(w[0]) > 1 && (at[0] !== from[0] || both) ? pull([at[0]], t.x) : undefined, b = Math.abs(w[1]) > 1 && (at[1] !== from[1] || both) ? pull([at[1]], t.y) : undefined
        if (both) { const best = a && (!b || Math.abs(a.by) <= Math.abs(b.by)) ? ["x", a, 0] as const : b ? ["y", b, 1] as const : undefined; if (best) { const q = least((best[1].at - base[best[2]]) / w[best[2]]); r = [q, q]; seen.push([best[0], best[1].at]) } }
        else { if (a) { at = [a.at, at[1]]; seen.push(["x", a.at]) } if (b) { at = [at[0], b.at]; seen.push(["y", b.at]) } if (a || b) r = ratio(at) }
      }
      guide(seen)
      const l = local(pivot, base), moved = fixed ? add(add(add(base, ux, l[0] * r[0]), uy, l[1] * r[1]), pivot, -1) : [0, 0] as P, shift = fixed ? { x: v.x + moved[0], y: v.y + moved[1] } : {}
      return set(both ? { scale: v.scale * r[0], ...shift } : { ...(sx ? { scaleX: v.scaleX * r[0] } : {}), ...(sy ? { scaleY: v.scaleY * r[1] } : {}), ...shift })
    }
  }
  /** Turning goes on past a whole turn. */
  const turning = (pivot: P, from: number, start: P, put: (deg: number) => ReadonlyArray<Step>) => {
    const angle = (p: P) => Math.atan2(p[1] - pivot[1], p[0] - pivot[0]) * 180 / Math.PI; let was = angle(start), sum = 0
    return (p: P, e: PointerEvent) => { const a = angle(p); sum += ((a - was + 540) % 360) - 180; was = a; let r = from + sum; if (e.shiftKey) r = Math.round(r / 15) * 15; else if (!free(e) && Math.abs(r - Math.round(r / 90) * 90) < 2) r = Math.round(r / 90) * 90; return put(Math.round(r * 10) / 10) }
  }

  // ---- drawing them
  interface Knob { readonly at: P; readonly kind: "box" | "round" | "small"; readonly cursor: string; readonly label: string; readonly stem?: P; readonly press: (e: PointerEvent) => void }
  let live: ReadonlyArray<Knob> = []
  const knobbed = (all: ReadonlyArray<Knob>) => {
    live = all
    while (knobs.children.length < all.length) { const g = svg("g"), i = knobs.children.length; g.append(svg("line", "stem"), svg("circle", "reach"), svg("circle", "knob"), svg("rect", "knob")); g.addEventListener("pointerdown", (e) => live[i]?.press(e)); knobs.append(g) }
    ;[...knobs.children].forEach((g, i) => {
      const n = all[i]; (g as SVGElement).style.display = n ? "" : "none"; if (!n) return; const [stem, reach, round, box] = g.children as unknown as SVGElement[], x = n.at[0] * k, y = n.at[1] * k, r = n.kind === "small" ? 3 : 5
      g.setAttribute("aria-label", n.label); (g as SVGElement).style.cursor = n.cursor
      stem!.style.display = n.stem ? "" : "none"; if (n.stem) for (const [a, v] of [["x1", n.stem[0] * k], ["y1", n.stem[1] * k], ["x2", x], ["y2", y]] as const) stem!.setAttribute(a, v.toFixed(2))
      for (const [a, v] of [["cx", x], ["cy", y]] as const) { reach!.setAttribute(a, v.toFixed(2)); round!.setAttribute(a, v.toFixed(2)) } reach!.setAttribute("r", n.kind === "small" ? "8" : thumb ? "20" : "11"); round!.setAttribute("r", String(r)); round!.style.display = n.kind === "box" ? "none" : ""; box!.style.display = n.kind === "box" ? "" : "none"
      for (const [a, v] of [["x", x - 4.5], ["y", y - 4.5], ["width", 9], ["height", 9], ["rx", 2]] as const) box!.setAttribute(a, String(v))
    })
  }
  const outline = (all: ReadonlyArray<P>) => { for (const e of [under, line]) e.setAttribute("points", points(all)) }
  const cursorAt = (m: Matrix, [x, y]: P) => { const v = add(on(m, [x, y]), on(m, [0, 0]), -1), a = Math.atan2(v[1], v[0]) * 180 / Math.PI; return CURSORS[((Math.round(a / 45) % 4) + 4) % 4]! }
  /** A knob above the middle of something, 44 pixels away or just outside of what's smaller. */
  const above = (m: Matrix, pivot: P, half: number): P => { const up = one([-m[1], -m[4]]), far = half * k > 76 ? 44 : half * k + 26; return add(pivot, up, far / k) }

  const showMove = (c: Chosen) => {
    const m = c.pose.matrix, all = spots(c.pose.seen).map((p) => on(m, p)), v = c.pose.values, pivot = on(m, [c.pose.box[0] + c.pose.box[2] * v.anchorX, c.pose.box[1] + c.pose.box[3] * v.anchorY]), half = c.pose.seen[3] / 2 * Math.hypot(m[1], m[4]), top = above(m, pivot, half)
    outline([all[0]!, all[2]!, all[4]!, all[6]!]); press = (e) => begin(e, [0, 0], moving(c), tap(c))
    knobbed([...corners(SPOTS.map((s, i): Knob => ({ at: all[i]!, kind: "box", cursor: cursorAt(m, s), label: s[0] && s[1] ? "Resize" : s[0] ? "Width" : "Height", press: (e) => begin(e, all[i]!, sizing(c, s, all[i]!, all[(i + 4) % 8]!)) }))),
      { at: top, kind: "round", cursor: "grab", label: "Rotate", stem: pivot, press: (e) => { touched.dial = "rotation"; begin(e, top, turning(pivot, v.rotation, top, (r) => set({ rotation: r }))) } }])
    showTrail(c)
  }
  const showMask = (c: Chosen, k0: Mask) => {
    const m = c.pose.matrix, [bx, by, bw, bh] = c.pose.box, real = ([x, y]: P): P => on(m, [bx + x * bw, by + y * bh]), part = (p: P): P => { const q = back(m, p); return [(q[0] - bx) / bw, (q[1] - by) / bh] }, keep = (x: number) => Math.round(x * 10000) / 10000
    const put = (next: Partial<Mask>) => { const now = chosenOf(d), o = now && maskOf(now); return now && o ? [step.set(`${now.address}.mask`, { ...o, ...next })] : [] }
    if (k0.shape === "polygon") {
      const all = k0.points ?? []; outline(all.map(real))
      press = (e) => { const p0 = part(place(e)); begin(e, place(e), (p) => { const q = part(p), by: P = [q[0] - p0[0], q[1] - p0[1]]; return put({ points: all.map(([x, y]) => [keep(x + by[0]), keep(y + by[1])]) }) }) }
      knobbed([...all.map((q, i): Knob => ({ at: real(q), kind: "round", cursor: "move", label: "Point", press: (e) => { if (e.altKey) { e.preventDefault(); e.stopPropagation(); if (all.length > 3) d.edit(put({ points: all.filter((_, j) => j !== i) })); return } begin(e, real(q), (p) => { const [x, y] = part(p); return put({ points: all.map((o, j) => j === i ? [keep(x), keep(y)] : o) }) }) } })),
        // Between two corners there's room for another one.
        ...(all.length < 64 ? all.map((q, i): Knob => { const n = all[(i + 1) % all.length]!, mid: P = [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2]; return { at: real(mid), kind: "small", cursor: "copy", label: "Add point", press: (e) => begin(e, real(mid), (p) => { const [x, y] = part(p); return put({ points: [...all.slice(0, i + 1), [keep(x), keep(y)], ...all.slice(i + 1)] }) }) } }) : [])])
      return
    }
    const { x = 0.5, y = 0.5, width = 0.5, height = 0.5, rotation = 0 } = k0, a = rotation * Math.PI / 180, cx = bx + x * bw, cy = by + y * bh, hw = width * bw / 2, hh = height * bh / 2, turn = ([p, q]: P): P => [cx + p * Math.cos(a) - q * Math.sin(a), cy + p * Math.sin(a) + q * Math.cos(a)]
    const all = SPOTS.map(([p, q]) => on(m, turn([p * hw, q * hh]))), mid = on(m, [cx, cy]), up = add(on(m, turn([0, -1])), mid, -1), far = hh * Math.hypot(...up) * k, top = add(mid, one(up), (far > 76 ? 44 : far + 26) / k)
    outline(k0.shape === "ellipse" ? Array.from({ length: 64 }, (_, i) => on(m, turn([hw * Math.cos(i / 32 * Math.PI), hh * Math.sin(i / 32 * Math.PI)]))) : [all[0]!, all[2]!, all[4]!, all[6]!])
    press = (e) => { const p0 = part(place(e)); begin(e, place(e), (p, ev) => { let [px, py] = part(p); px -= p0[0]; py -= p0[1]; if (ev.shiftKey) { if (Math.abs(px * bw) >= Math.abs(py * bh)) py = 0; else px = 0 } return put({ x: keep(x + px), y: keep(y + py) }) }) }
    knobbed([...SPOTS.map((s, i): Knob => ({ at: all[i]!, kind: "box", cursor: cursorAt(m, add(turn(s), [cx, cy], -1)), label: "Resize mask", press: (e) => begin(e, all[i]!, (p, ev) => {
      const q = back(m, p), dx = q[0] - cx, dy = q[1] - cy, u = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)), w = Math.abs(dy * Math.cos(a) - dx * Math.sin(a)), r = Math.max(0.01, (u * hw + w * hh) / (hw * hw + hh * hh)), both = s[0] && s[1] && !ev.shiftKey, size = (v: number) => clamp(keep(v), 0.01, 10)
      return put(both ? { width: size(width * r), height: size(height * r) } : { ...(s[0] ? { width: size(2 * u / bw) } : {}), ...(s[1] ? { height: size(2 * w / bh) } : {}) }) }) })),
      { at: top, kind: "round", cursor: "grab", label: "Rotate mask", stem: mid, press: (e) => begin(e, top, turning(mid, rotation, top, (r) => put({ rotation: r }))) }])
  }
  /** Both ends of a dynamic zoom, where they lie on the picture as it's shown now. */
  const showZoom = (c: Chosen) => {
    const z = zoomOf(c), v = c.pose.view; if (!z || !v) return showMove(c)
    const m = c.pose.matrix, [bx, by, bw, bh] = c.pose.box, real = ([x, y]: P): P => on(m, [bx + (x - v.now[0]) / v.now[2] * bw, by + (y - v.now[1]) / v.now[3] * bh]), part = (p: P): P => { const q = back(m, p); return [v.now[0] + (q[0] - bx) / bw * v.now[2], v.now[1] + (q[1] - by) / bh * v.now[3]] }
    const all: Knob[] = []; outline([])
    const boxes = [v.first, v.last].map((r, i) => {
      const own = z[i as 0 | 1], ends = spots(r).map(real), put = (next: { scale?: number; x?: number; y?: number }) => { const now = chosenOf(d), o = now && zoomOf(now); return now && o ? [step.set(`${now.address}.zoom`, o.map((q, j) => j === i ? { ...q, ...next } : q))] : [] }
      // Resolve keeps both inside of the picture.
      const within = (cx: number, cy: number, s: number) => { const w = v.first[2] * z[0].scale / s, h = v.first[3] * z[0].scale / s, f = (p: number, size: number, from: number, all_: number) => Math.round((clamp(p, from + Math.min(size, all_) / 2, from + all_ - Math.min(size, all_) / 2) - from) / all_ * 10000) / 10000; return { x: f(cx, w, v.all[0], v.all[2]), y: f(cy, h, v.all[1], v.all[3]), scale: Math.round(s * 1000) / 1000 } }
      const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, mid = real([cx, cy])
      for (const s of [0, 2, 4, 6]) all.push({ at: ends[s]!, kind: "box", cursor: cursorAt(m, SPOTS[s]!), label: i ? "Resize end frame" : "Resize start frame", press: (e) => begin(e, ends[s]!, (p) => { const q = part(p), far = Math.max(Math.abs(q[0] - cx) / (r[2] / 2), Math.abs(q[1] - cy) / (r[3] / 2), 0.05); return put(within(cx, cy, clamp(own.scale / far, 1, 20))) }) })
      const g = other.children[i] as SVGGElement ?? other.appendChild(svg("g")); if (!g.children.length) { const p = svg("polygon", "end"), l = svg("polygon", i ? "line dashed" : "line"), t = svg("text"); t.textContent = i ? "End" : "Start"; g.append(p, l, t); g.addEventListener("pointerdown", (e) => grips[i]?.(e)) }
      grips[i] = (e) => { const p0 = part(place(e)); begin(e, place(e), (p, ev) => { const q = part(p); let x = q[0] - p0[0], y = q[1] - p0[1]; if (ev.shiftKey) { if (Math.abs(x) >= Math.abs(y)) y = 0; else x = 0 } return put(within(cx + x, cy + y, own.scale)) }) }
      const corners = points([ends[0]!, ends[2]!, ends[4]!, ends[6]!]); for (const p of g.querySelectorAll("polygon")) p.setAttribute("points", corners); const t = g.querySelector("text")!; t.setAttribute("x", String(ends[0]![0] * k + 10)); t.setAttribute("y", String(ends[0]![1] * k + (i ? 38 : 20))); return mid
    })
    const path = other.children[2] as SVGLineElement ?? other.appendChild(svg("line", "way")); for (const [a, q] of [["x1", boxes[0]![0]], ["y1", boxes[0]![1]], ["x2", boxes[1]![0]], ["y2", boxes[1]![1]]] as const) path.setAttribute(a, String(q * k))
    knobbed(all)
  }
  const grips: Array<((e: PointerEvent) => void) | undefined> = []
  /** The way something takes, a dot for each frame, so close dots are slow. Its keys can be dragged. */
  let kept: { readonly key: string; readonly dots: ReadonlyArray<P>; readonly keys: ReadonlyArray<readonly [P, number]> } | undefined
  const showTrail = (c: Chosen) => {
    const times = [...new Set([...keysOf(c, "x"), ...keysOf(c, "y")].map((b) => b.t))].sort((a, b) => a - b); if (times.length < 2) { trail.replaceChildren(); kept = undefined; return }
    const key = `${c.id} ${d.revision} ${k}`; if (kept?.key === key) return
    const spot = (n: number): P | undefined => { const p = d.core.pose(c.list, c.index, n); return p && on(p.matrix, [p.box[0] + p.box[2] * p.values.anchorX, p.box[1] + p.box[3] * p.values.anchorY]) }
    const frame = (t: number) => Math.round(whenOf(d, c, t) * d.view.fps), a = frame(times[0]!), b = frame(times[times.length - 1]!), by = Math.max(1, Math.ceil((b - a) / 150)), dots: P[] = []; for (let n = a; n <= b; n += by) { const p = spot(n); if (p) dots.push(p) }
    kept = { key, dots, keys: times.flatMap((t) => { const p = spot(frame(t)); return p ? [[p, t] as const] : [] }) }
    // Every dot is a stretch without length, whose round ends make it one: a path is drawn at once, and fifty circles aren't.
    const way = dots.map((p) => `M${(p[0] * k).toFixed(1)} ${(p[1] * k).toFixed(1)}h0`).join(""), dotted = (cls: string) => { const e = svg("path", cls); e.setAttribute("d", way); return e }
    trail.replaceChildren(dotted("dots rim"), dotted("dots"), ...kept.keys.map(([p, t]) => {
      const e = svg("rect", "stop"), x = p[0] * k, y = p[1] * k; for (const [q, v] of [["x", x - 5], ["y", y - 5], ["width", 10], ["height", 10], ["rx", 1.5], ["transform", `rotate(45 ${x} ${y})`]] as const) e.setAttribute(q, String(v))
      const was = (dial: "x" | "y") => keysOf(c, dial).find((b) => b.t === t)?.v
      e.addEventListener("pointerdown", (ev) => { const vx = was("x"), vy = was("y"); begin(ev, [0, 0], (q, m) => {
        let [dx, dy] = q; if (m.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0 } const now = chosenOf(d); if (!now) return []
        const put = (dial: "x" | "y", from: number | undefined, by: number): ReadonlyArray<Beat> | number | undefined => { const all = keysOf(now, dial); return from === undefined ? movesOf(now)[dial] : all.map((o) => o.t === t ? { ...o, v: Math.round((from + by) * 10) / 10 } : o) }
        const x = put("x", vx, dx), y = put("y", vy, dy); return [writes(now, { ...movesOf(now), ...(x === undefined ? {} : { x }), ...(y === undefined ? {} : { y }) })] }, () => d.seek(whenOf(d, c, t) + 1e-4)) }); return e }))
  }

  let press: (e: PointerEvent) => void = () => {}; under.addEventListener("pointerdown", (e) => press(e))
  const draw = () => {
    if (!root.isConnected || !host?.isConnected) { host = canvas() ?? undefined; if (host) host.append(root); drawn = "" }
    follow()
    const c = visible && host && !d.player.on ? chosenOf(d) : undefined, shows = !!c && c.on, w = host?.clientWidth ?? 0, key = shows ? `${c.id} ${c.n} ${d.revision} ${w} ${mode.is} ${lines.join()}` : `none ${visible}`
    if (key === drawn) return; drawn = key; root.style.display = shows ? "block" : "none"; host?.parentElement?.classList.toggle("handled", shows || !visible); if (!c || !shows) return
    k = w / film().w; const mask = maskOf(c), as = mode.is === "mask" && mask ? "mask" : mode.is === "zoom" && zoomOf(c) ? "zoom" : "move"; other.style.display = as === "zoom" ? "" : "none"; if (as !== "move") { trail.replaceChildren(); kept = undefined }
    if (as === "mask") showMask(c, mask!); else if (as === "zoom") showZoom(c); else showMove(c)
    const { w: fw, h: fh } = film(); guides.replaceChildren(...lines.map(([a, v]) => { const l = svg("line"); for (const [n, x] of a === "x" ? [["x1", v], ["x2", v], ["y1", 0], ["y2", fh]] as const : [["x1", 0], ["x2", fw], ["y1", v], ["y2", v]] as const) l.setAttribute(n, String(x * k)); return l }))
  }
  // The wheel makes room around the film, for what lies outside of it.
  stage?.style.setProperty("--around", "68px"); let view = 1; const wheel = (e: WheelEvent) => { e.preventDefault(); view = clamp(view * Math.exp(-e.deltaY * 0.0015), 0.25, 1); stage!.style.setProperty("--view", view.toFixed(3)); wake() }; stage?.addEventListener("wheel", wheel, { passive: false })
  const offs = [loop(() => { draw(); return !!latest }, true), d.on(() => wake()), command("view.handles", () => { visible = !visible; wake() }), command("view.fit", () => { if (view === 1) return false; view = 1; stage?.style.removeProperty("--view"); wake(); return undefined })]
  return () => { for (const off of offs) off(); removeEventListener("keydown", esc, true); stage?.removeEventListener("wheel", wheel); stage?.style.removeProperty("--view"); stage?.style.removeProperty("--around"); root.parentElement?.parentElement?.classList.remove("handled"); root.remove() }
}

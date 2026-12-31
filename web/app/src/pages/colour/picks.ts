// Picking colours: three ranges, each a bar of what it counts, which fades where the range ends. A press in the picture sets all three.
import { button, el, nothing, number, toggle } from "../kit.ts"
import { written } from "../commands.ts"
import { type Grader, measure, type Pick } from "./grader.ts"

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
type Range = readonly [number, number, number]
const ALL = { hue: [180, 360, 0], saturation: [0, 1, 0], luminance: [0, 1, 0] } as const
const get = (p: Pick, k: keyof typeof ALL): Range => { const r = p[k] ?? ALL[k]; return [r[0]!, r[1]!, r[2] ?? 0] }
const fade = (out: number, soft: number) => out <= 0 ? 1 : out >= soft ? 0 : (1 - out / soft) ** 2 * (3 - 2 * (1 - out / soft))
/** The way from one hue to another, the short way round. */
const turn = (from: number, to: number) => ((to - from) % 360 + 540) % 360 - 180

const bar = (g: Grader, id: keyof typeof ALL, name: string) => {
  const hue = id === "hue", sheet = el("canvas"), a = el("i", "end"), b = el("i", "end"), box = el("div", "span", sheet, a, b); sheet.width = 240; sheet.height = 1; const pen = sheet.getContext("2d")!
  const now = () => get(g.node.pick ?? {}, id), h = g.hand<Range>((n, v) => { const { [id]: _, ...rest } = n.pick ?? {}; return { ...n, pick: { ...rest, ...(v.every((x, i) => x === ALL[id][i]) || hue && v[1] >= 360 ? {} : { [id]: v }) } } })
  const soft = number(`${name}, softness`, { min: 0, max: hue ? 90 : 0.5, step: hue ? 1 : 0.005, rest: 0, digits: hue ? 0 : 2 }, { live: (v) => h.live([now()[0], now()[1], v]), done: h.done }); soft.el.classList.add("cell")
  // Both ends as places on the bar, 0 to 1. A hue's range can go past the end and come in again on the other side.
  const ends = ([p, q]: Range) => hue ? [(p - q / 2) / 360, (p + q / 2) / 360] as const : [p, q] as const
  const show = () => {
    const v = now(), [p, q] = ends(v); for (let i = 0; i < 240; i++) { const x = i / 239, m = hue ? v[1] >= 360 ? 1 : fade(Math.abs(turn(v[0], x * 360)) - v[1] / 2, v[2]) : fade(Math.max(v[0] - x, x - v[1]), v[2]); pen.clearRect(i, 0, 1, 1); pen.globalAlpha = 0.16 + 0.84 * m; pen.fillStyle = hue ? `hsl(${x * 360} 75% 55%)` : id === "saturation" ? `hsl(8 ${x * 90}% 55%)` : `hsl(40 3% ${x * 100}%)`; pen.fillRect(i, 0, 1, 1) }
    const full = hue && v[1] >= 360, at = (x: number) => `${(hue ? ((x % 1) + 1) % 1 : x) * 100}%`; a.style.left = full ? "0%" : at(p); b.style.left = full ? "100%" : at(q); soft.set(v[2])
  }
  let held: "a" | "b" | "both" | undefined, x0 = 0, from: Range = [0, 1, 0]
  box.onpointerdown = (e) => { if (e.button) return; const r = box.getBoundingClientRect(), near = (n: HTMLElement) => Math.abs(n.getBoundingClientRect().left + 1 - e.clientX), da = near(a), db = near(b); from = now(); x0 = e.clientX; held = hue && from[1] >= 360 ? "both" : Math.min(da, db) < 12 ? da < db || da === db && e.clientX < r.left + r.width / 2 ? "a" : "b" : "both"; if (hue && from[1] >= 360) { from = [(e.clientX - r.left) / r.width * 360, 60, 15]; h.live(from) } box.setPointerCapture(e.pointerId) }
  box.onpointermove = (e) => {
    if (!held) return; const d = (e.clientX - x0) / box.clientWidth * (e.shiftKey ? 0.1 : 1), [p, q, s] = from
    if (hue) h.live(held === "both" ? [(p + d * 360 + 720) % 360, q, s] : (() => { const way = held === "a" ? -1 : 1, w = clamp(q + way * d * 360, 1, 360); return [(p + way * (w - q) / 2 + 720) % 360, w, s] as const })())
    else if (held === "both") { const m = clamp(d, -p, 1 - q); h.live([p + m, q + m, s]) } else h.live(held === "a" ? [clamp(p + d, 0, q), q, s] : [p, clamp(q + d, p, 1), s])
  }
  const end = () => { if (held) { held = undefined; h.done() } }; box.onpointerup = end; box.onpointercancel = end; box.ondblclick = () => { h.live(ALL[id]); h.done() }
  box.tabIndex = 0; box.role = "slider"; box.ariaLabel = name; box.onkeydown = (e) => { const d = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const [p, q, s] = now(); h.live(hue ? [(p + d * 2 + 360) % 360, q, s] : (() => { const m = clamp(d * 0.01, -p, 1 - q); return [p + m, q + m, s] as const })()); h.done() }
  return { el: el("div", "ranged", el("span", "", name), box, soft.el), show: () => { show(); const [p, q] = now(); box.ariaValueText = hue ? `${Math.round(p)}°, ${Math.round(q)}° wide` : `${p.toFixed(2)} to ${q.toFixed(2)}` } }
}

export const picks = (g: Grader, node: HTMLElement) => {
  const taste = button("Pick in the Picture", () => g.use(g.tool === "pick" ? null : "pick"), { icon: "pipette", kind: "secondary" }), mask = button(`Show What's Picked  ${written("grade.highlight")}`, () => g.show({ mask: g.view.mask ? null : "grey" }), { icon: "mask", only: true })
  const reset = button("Reset", () => g.change(({ pick: _, ...n }) => n), { icon: "reset", only: true }), all = [bar(g, "hue", "Hue"), bar(g, "saturation", "Saturation"), bar(g, "luminance", "Luminance")], invert = toggle("Everything Else Instead", g.hand((n, on) => ({ ...n, pick: { ...n.pick, invert: on } }))), body = el("div", "ranges", ...all.map((b) => b.el), invert.el), none = nothing("Press a colour in the picture to change only that.")
  node.append(el("div", "bar-row", taste, el("div", "pair", mask, reset)), none, body)
  const off = g.on(() => { const p = g.node.pick; taste.ariaPressed = String(g.tool === "pick"); mask.ariaPressed = String(!!g.view.mask); mask.disabled = !p && !g.node.window; reset.disabled = !p; body.hidden = !p; none.hidden = !!p; if (p) { for (const b of all) b.show(); invert.set(!!p.invert) } })
  return () => { off(); if (g.tool === "pick") g.use(null) }
}
/** A pick that takes this colour and what's close to it. */
export const pickOf = (c: readonly [number, number, number]): Pick => { const m = measure(c), around = (x: number, by: number, soft: number) => [clamp(x - by, 0, 1), clamp(x + by, 0, 1), soft]; return { ...(m.saturation > 0.06 ? { hue: [m.hue, 24, 14], saturation: around(m.saturation, 0.18, 0.08) } : { saturation: [0, 0.08, 0.04] }), luminance: around(m.luminance, 0.2, 0.1) } }
/** The same pick, wide enough for one more colour. */
export const widened = (p: Pick, c: readonly [number, number, number]): Pick => {
  const m = measure(c), o: { -readonly [K in keyof Pick]: Pick[K] } = { ...p }
  if (p.hue && m.saturation > 0.06) { const [at, w, s] = p.hue as unknown as Range, d = turn(at, m.hue), over = Math.abs(d) - w / 2; if (over > 0) o.hue = [(at + Math.sign(d) * over / 2 + 360) % 360, Math.min(360, w + over), s] }
  for (const k of ["saturation", "luminance"] as const) { const r = p[k]; if (r) o[k] = [Math.min(r[0]!, m[k]), Math.max(r[1]!, m[k]), r[2] ?? 0] }
  return o
}

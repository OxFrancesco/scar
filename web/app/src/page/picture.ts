// The picture: a canvas the worker draws on, with both sides of a cut over it while one is moved. Drag across it to scrub, tap to play.
import { Effect } from "effect"
import type { Line } from "../services/Stage.ts"
import type { StageCalls } from "../stage/protocol.ts"
import type { Desk } from "./desk.ts"
import { Speed, hold, loop } from "./feel.ts"
import { fitCanvas, ink } from "./timeline.ts"

export const picture = (d: Desk, pictures: Line<StageCalls>, node: HTMLElement, /** A layer that's chosen already was tapped, or the captions. */ tapped: (id: string) => void) => {
  const film = document.createElement("canvas"), over = document.createElement("canvas"), height = () => Math.max(2, Math.round(node.clientHeight * Math.min(3, devicePixelRatio || 1))), sheet = film.transferControlToOffscreen(); film.className = "film"; over.className = "sides"; node.append(film, over)
  void Effect.runPromise(pictures.ask("screen", { canvas: sheet, height: height() }, { move: [sheet] }).pipe(Effect.ignore))
  let last = height(), timer = 0; const size = new ResizeObserver(() => { clearTimeout(timer); timer = window.setTimeout(() => { const h = height(); if (Math.abs(h - last) > 8) { last = h; pictures.tell("size", { height: h }) } }, 120) }); size.observe(node)
  /** The layer under a finger, the one on top first. Captions count too. */
  const under = (x: number, y: number) => {
    const a = d.core.answer; if (!a) return undefined; const r = node.getBoundingClientRect(), k = a.width / r.width, px = (x - r.left) * k, py = (y - r.top) * k, room = 14 * k
    const n = Math.min(Math.max(0, Math.floor(d.time * a.fps + 1e-4)), a.frames - 1), hit = d.core.boxes(n).filter((b) => b.opacity > 0.05 && px >= b.x - room && px <= b.x + b.w + room && py >= b.y - room && py <= b.y + b.h + room).at(-1)
    return hit && d.view.layers[hit.layer]
  }
  // A frame around the chosen one, in ink with a thin edge in the page's colour, so it shows on any film.
  const frame = document.createElement("i"); frame.className = "chosen"; node.append(frame); let framed = ""
  const outline = () => {
    const l = d.sel?.kind === "layer" && !d.player.on ? d.layer(d.sel.id) : undefined, a = d.core.answer, key = l && a ? `${l.id} ${Math.floor(d.time * a.fps + 1e-4)} ${node.clientWidth} ${d.revision}` : ""
    if (key === framed) return; framed = key; const b = l && a && d.time >= l.start - 1e-3 && d.time < l.end ? d.core.boxes(Math.min(Math.max(0, Math.floor(d.time * a.fps + 1e-4)), a.frames - 1)).find((b) => b.layer === l.index) : undefined
    frame.style.display = b ? "block" : "none"; if (b && a) { const k = node.clientWidth / a.width; Object.assign(frame.style, { transform: `translate(${b.x * k - 6}px, ${b.y * k - 6}px)`, width: `${b.w * k + 12}px`, height: `${b.h * k + 12}px` }) }
  }
  let shown = false
  const off = loop(() => {
    outline()
    const p = d.pair; if (!p) { if (shown) { shown = false; over.style.visibility = "hidden" } return false }
    shown = true; over.style.visibility = "visible"; const { g, w, h } = fitCanvas(over); if (!w) return false; const gap = Math.round(w * 0.006), half = (w - gap) / 2; g.fillStyle = ink("background"); g.fillRect(0, 0, w, h)
    ;[p.a, p.b].forEach((b, i) => { const x = i * (half + gap); g.fillStyle = ink("muted"); g.fillRect(x, 0, half, h); if (!b) return; const k = Math.max(half / b.width, h / b.height), sw = half / k, sh = h / k; g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, x, 0, half, h); if (i !== p.active) { g.fillStyle = ink("overlay"); g.fillRect(x, 0, half, h) } }); return false
  })
  let t0 = 0, at = { x: 0, y: 0 }, went = false; const speed = new Speed()
  hold(node, { slack: 6, down(e) { if ((e.target as Element).closest("button")) return false; at = { x: e.clientX, y: e.clientY }; went = d.player.on; t0 = d.grab(); return undefined }, move(dx, _dy, e) { speed.add(e.clientX, e.clientY); d.drag(t0 + (dx / node.clientWidth) * 14, 4) }, up(v, moved) { if (moved) return d.let((v.x / node.clientWidth) * 14); d.let(0); if (went) return; const l = under(at.x, at.y); if (l && l.kind !== "captions") { if (d.sel?.kind === "layer" && d.sel.id === l.id) return tapped(l.id); return d.select({ kind: "layer", id: l.id }) } if (l) return tapped(l.id); if (d.sel?.kind === "layer") return d.select(null); d.play() } })
  return () => { off(); size.disconnect(); clearTimeout(timer); film.remove(); over.remove(); frame.remove() }
}
/** The time, written sixty times a second without asking the rest of the page. */
export const clock = (t: number, parts = true) => { const s = Math.max(0, t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(Math.floor(s % 60)).padStart(2, "0"); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${r}${parts ? `.${Math.floor((s % 1) * 10)}` : ""}` }
export const ticking = (d: Desk, node: HTMLElement) => { const off = loop(() => { const x = clock(d.peek ?? d.time); if (node.textContent !== x) node.textContent = x; return false }); return off }

// The picture: a canvas the worker draws on, with both sides of a cut over it while one is moved. Drag across it to scrub, tap to play.
import { Effect } from "effect"
import type { Line } from "../services/Stage.ts"
import type { StageCalls } from "../stage/protocol.ts"
import type { Desk } from "./desk.ts"
import { Speed, hold, loop } from "./feel.ts"
import { fitCanvas, ink } from "./timeline.ts"

export const picture = (d: Desk, pictures: Line<StageCalls>, node: HTMLElement) => {
  const film = document.createElement("canvas"), over = document.createElement("canvas"), height = () => Math.max(2, Math.round(node.clientHeight * Math.min(3, devicePixelRatio || 1))), sheet = film.transferControlToOffscreen(); film.className = "film"; over.className = "sides"; node.append(film, over)
  void Effect.runPromise(pictures.ask("screen", { canvas: sheet, height: height() }, { move: [sheet] }).pipe(Effect.ignore))
  let last = height(), timer = 0; const size = new ResizeObserver(() => { clearTimeout(timer); timer = window.setTimeout(() => { const h = height(); if (Math.abs(h - last) > 8) { last = h; pictures.tell("size", { height: h }) } }, 120) }); size.observe(node)
  let shown = false
  const off = loop(() => {
    const p = d.pair; if (!p) { if (shown) { shown = false; over.style.visibility = "hidden" } return false }
    shown = true; over.style.visibility = "visible"; const { g, w, h } = fitCanvas(over); if (!w) return false; const gap = Math.round(w * 0.006), half = (w - gap) / 2; g.fillStyle = ink("background"); g.fillRect(0, 0, w, h)
    ;[p.a, p.b].forEach((b, i) => { const x = i * (half + gap); g.fillStyle = ink("muted"); g.fillRect(x, 0, half, h); if (!b) return; const k = Math.max(half / b.width, h / b.height), sw = half / k, sh = h / k; g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, x, 0, half, h); if (i !== p.active) { g.fillStyle = ink("overlay"); g.fillRect(x, 0, half, h) } }); return false
  })
  let t0 = 0; const speed = new Speed()
  hold(node, { slack: 6, down(e) { if ((e.target as Element).closest("button")) return false; t0 = d.grab(); return undefined }, move(dx, _dy, e) { speed.add(e.clientX, e.clientY); d.drag(t0 + (dx / node.clientWidth) * 14, 4) }, up(v, moved) { if (moved) return d.let((v.x / node.clientWidth) * 14); d.let(0); if (d.sel?.kind === "layer") return d.select(null); d.play() } })
  return () => { off(); size.disconnect(); clearTimeout(timer); film.remove(); over.remove() }
}
/** The time, written sixty times a second without asking the rest of the page. */
export const clock = (t: number, parts = true) => { const s = Math.max(0, t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(Math.floor(s % 60)).padStart(2, "0"); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${r}${parts ? `.${Math.floor((s % 1) * 10)}` : ""}` }
export const ticking = (d: Desk, node: HTMLElement) => { const off = loop(() => { const x = clock(d.peek ?? d.time); if (node.textContent !== x) node.textContent = x; return false }); return off }

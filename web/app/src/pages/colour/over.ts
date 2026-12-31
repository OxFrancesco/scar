// What lies over the picture on this page: the window's handles, the still that's compared with it, and a press that picks a colour.
import { loop } from "../../page/feel.ts"
import { el } from "../kit.ts"
import { tasted } from "./curves.ts"
import type { Gallery } from "./gallery.ts"
import type { Grader } from "./grader.ts"
import { pickOf, widened } from "./picks.ts"
import { windowHands } from "./windows.ts"

export const over = (g: Grader, gallery: Gallery) => {
  const picture = document.querySelector<HTMLElement>(".picture .canvas"); if (!picture) return () => {}
  const sheet = el("canvas", "still"), line = el("i", "wipe"), catcher = el("div", "catch"), all = el("div", "over", sheet, line, catcher); picture.append(all); const hands = windowHands(g, all)
  let drawn: ImageBitmap | undefined
  const show = () => {
    const b = gallery.wipe === null ? undefined : gallery.picture, x = gallery.wipe ?? 0; sheet.hidden = line.hidden = !b
    if (b && b !== drawn) { sheet.width = b.width; sheet.height = b.height; sheet.getContext("2d")!.drawImage(b, 0, 0); drawn = b }
    if (b) { sheet.style.clipPath = gallery.turned ? `inset(0 0 0 ${x * 100}%)` : `inset(0 ${100 - x * 100}% 0 0)`; line.style.left = `${x * 100}%` }
    catcher.dataset.does = g.tool === "pick" || g.tool === "curve" ? "taste" : b && g.tool !== "window" ? "wipe" : ""
  }
  // Every colour under the finger widens the pick, one question at a time, and the last one always counts.
  let held = false, asking = false, next: readonly [number, number] | undefined, fresh = true, turn = 0
  const h = g.hand<readonly [number, number, number]>((n, c) => ({ ...n, pick: fresh || !n.pick ? { ...pickOf(c), ...(n.pick?.invert ? { invert: true } : {}) } : widened(n.pick, c) }))
  const ask = async (p: readonly [number, number]) => { if (asking) { next = p; return } asking = true; const mine = turn, c = await g.taste(...p); asking = false; if (c && mine === turn) { if (g.tool === "curve") return tasted?.(c); h.live(c); fresh = false; if (!held) h.done() } const n = next; next = undefined; if (n) void ask(n) }
  const at = (e: PointerEvent) => { const r = catcher.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))] as const }
  catcher.onpointerdown = (e) => { if (e.button) return; e.stopPropagation(); held = true; catcher.setPointerCapture(e.pointerId); if (catcher.dataset.does === "wipe") { gallery.wipe = at(e)[0]; show() } else { turn++; next = undefined; fresh = !e.shiftKey; void ask(at(e)) } }
  catcher.onpointermove = (e) => { if (!held) return; if (catcher.dataset.does === "wipe") { gallery.wipe = at(e)[0]; show() } else if (g.tool === "pick") void ask(at(e)) }
  const end = () => { held = false; if (g.tool === "pick" && !asking) h.done() }; catcher.onpointerup = end; catcher.onpointercancel = end
  const offs = [g.on(show), gallery.on(show), loop(() => { g.move(); return false }, true)]
  return () => { for (const off of offs) off(); hands(); all.remove() }
}

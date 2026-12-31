// Footage that's dragged out of the media pool or the source viewer. Over the film's picture it can be let go on one of the seven edits, over the timeline on the
// place where it should go, and over a bin to lie in there.
import { seen } from "../../page/looking.ts"
import { el, icon } from "../kit.ts"
import type { Where } from "../../page/cutter.ts"
import type { Room } from "../room.ts"
import { type How, NAMES, brings } from "./place.ts"
import { takeOf, use } from "./stock.ts"

const HOWS: ReadonlyArray<How> = ["overwrite", "insert", "replace", "fill", "top", "ripple", "append"]
/** Starts to carry files. `from` is the canvas they're shown on, and `bin` what to do when they're let go over a bin. */
export const carry = (room: Room, e: PointerEvent, srcs: ReadonlyArray<string>, from: HTMLCanvasElement, bin?: (id: string) => void) => {
  const film = document.querySelector<HTMLElement>(".app .stage .picture"), ghost = el("div", "hauled"), cv = el("canvas"), files = brings(srcs.flatMap((n) => takeOf(room, n) ?? [])), pad = el("div", "edits"); let how: How | undefined, at: { readonly how: How; readonly where: Where } | undefined, into: HTMLElement | null = null
  cv.width = from.width; cv.height = from.height; if (from.width) cv.getContext("2d")!.drawImage(from, 0, 0); ghost.append(cv); if (srcs.length > 1) ghost.append(el("span", "num", String(srcs.length)))
  const cells = HOWS.map((h) => { const c = el("div", h === "overwrite" ? "wide-one" : "", icon(h), el("span", "", NAMES[h])); c.dataset.how = h; return c }); pad.append(...cells); document.body.append(pad, ghost)
  const lay = () => { const r = film?.getBoundingClientRect(); if (r) Object.assign(pad.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }); return r }
  const move = (m: PointerEvent) => {
    const { clientX: x, clientY: y } = m, r = lay(); ghost.style.transform = `translate(${x + 10}px, ${y + 10}px)`; into?.classList.remove("into"); into = null; how = undefined; at = undefined
    const inside = !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; pad.classList.toggle("on", inside)
    if (inside) { const c = cells.find((c) => { const q = c.getBoundingClientRect(); return x >= q.left && x <= q.right && y >= q.top && y <= q.bottom }); how = (c?.dataset.how as How | undefined) ?? "overwrite" }
    for (const c of cells) c.classList.toggle("on", c.dataset.how === how)
    // In Resolve, Shift with Command makes room instead of covering what's there.
    const push = m.shiftKey && (m.metaKey || m.ctrlKey), where = seen.tracks?.aimed(inside ? -1 : x, y, files, push); if (where) at = { how: push ? "insert" : "overwrite", where }
    if (!inside && !at && bin) { into = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-bin]") ?? null; into?.classList.add("into") }
  }
  const done = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", done); removeEventListener("keydown", key, true); into?.classList.remove("into"); seen.tracks?.aimed(-1, -1); for (const x of [pad, ghost]) x.remove() }
  const up = () => { const h = how, a = at, b = into; done(); if (h) use(room, h, srcs); else if (a) use(room, a.how, srcs, a.where); else if (b) bin?.(b.dataset.bin!) }
  const key = (k: KeyboardEvent) => { if (k.key === "Escape") { k.stopPropagation(); done() } }
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", done); addEventListener("keydown", key, true); move(e)
}
/** Starts `begin` once the pointer has gone a little way with the button held, so a click stays a click. */
export const draggable = (node: HTMLElement, begin: (e: PointerEvent) => void) => {
  node.addEventListener("pointerdown", (e) => {
    if (e.button || (e.target as Element).closest("input, button")) return; const x = e.clientX, y = e.clientY
    const mv = (m: PointerEvent) => { if (Math.hypot(m.clientX - x, m.clientY - y) < 6) return; end(); begin(m) }, end = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", end); removeEventListener("pointercancel", end) }
    addEventListener("pointermove", mv); addEventListener("pointerup", end); addEventListener("pointercancel", end)
  })
}

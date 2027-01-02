// The tiles of the Effects and Titles tabs: a small sample each, made from the person's own footage once it comes into view. It moves while the pointer is on
// it, and it's dragged onto the timeline or put in with a double click.
import { empty } from "../../ui/scenes.ts"
import { Effect } from "effect"
import { buzz, calm } from "../../page/feel.ts"
import { seen } from "../../page/looking.ts"
import type { Json, Piece } from "../../page/view.ts"
import { pieceAt } from "../../page/view.ts"
import { el } from "../kit.ts"
import type { Room } from "../room.ts"

export const SIZE = [1920, 1080] as const
const WIDTH = 256
/** A film of its own and the moments of it that make a sample. `still` is the one that stands while nobody looks. */
export interface Sample { readonly film: Json; readonly times: ReadonlyArray<number>; readonly still: number; readonly seconds: number }
/** A moment of the person's own film, held for `seconds`, as a clip. It plays so slowly that one picture is enough. */
export const held = (p: Piece | undefined, seconds: number, part = 0.5): Json => {
  if (!p?.clip.src) return { duration: seconds, color: typeof p?.clip.json.color === "string" ? p.clip.json.color : "#3a3d45" }
  const { src, focus, crop } = p.clip.json, more = { ...(focus ? { focus } : {}), ...(crop ? { crop } : {}) }; if (p.clip.json.duration !== undefined) return { src, duration: seconds, ...more }
  const long = seconds * 0.05, at = Math.max(0, Math.min(p.from + (p.to - p.from) * part, p.to - long)); return { src, in: at, out: at + long, speed: 0.05, ...more }
}

/** What's under the pointer while a tile is dragged: where it would go, and what letting go does. */
export interface Drop { readonly box: DOMRect; readonly put: () => boolean | void | Promise<unknown> }
export type Under = NonNullable<ReturnType<NonNullable<typeof seen.line | typeof seen.tracks>["under"]>>
export interface Tile {
  readonly name: string; readonly also?: string | undefined
  readonly sample: () => Sample
  /** How long it lasts on the timeline, for something new. */
  readonly seconds?: () => number
  /** A double click, or Enter. */
  readonly use: () => boolean | void | Promise<unknown>
  /** Over the timeline, or over the picture when there's nothing under it. */
  readonly over: (u: Under | undefined, picture: DOMRect | undefined) => Drop | undefined
}

/** The tiles of a tab in groups under a search. `about` changes when the samples should show other footage. */
export const tiles = (room: Room, node: HTMLElement, search: string, groups: ReadonlyArray<readonly [string, ReadonlyArray<Tile>]>, about: () => string) => {
  const d = room.desk, field = el("input", "find"); field.type = "search"; field.placeholder = search; field.ariaLabel = search; field.autocomplete = "off"; field.onkeydown = (e) => { if (e.key !== "Escape") e.stopPropagation(); else { field.value = ""; sift(); field.blur() } }
  const none = empty("search", "Nothing matches."), ends: Array<() => void> = []; none.hidden = true
  const inView = new IntersectionObserver((all) => { for (const e of all) { const t = by.get(e.target); if (t) { t.near = e.isIntersecting; if (t.near) t.fresh() } } }, { root: node.closest(".slot"), rootMargin: "120px" }), by = new Map<Element, { near: boolean; readonly fresh: () => void }>()
  const make = (t: Tile) => {
    const c = el("canvas"), b = el("button", "tile", c, el("span", "", t.name)); b.type = "button"; b.title = t.name; c.width = WIDTH; c.height = Math.round(WIDTH * SIZE[1] / SIZE[0] / 2) * 2
    let still: ImageBitmap | undefined, strip: ImageBitmap | undefined, had = "", frame = 0, on = false, asking: AbortController | undefined
    const paint = (from: ImageBitmap, i: number) => { const w = c.width; c.getContext("2d")!.drawImage(from, i * w, 0, w, c.height, 0, 0, w, c.height) }
    const ask = async (all: boolean) => { asking?.abort(); const mine = asking = new AbortController(), s = t.sample(); try { return await Effect.runPromise(room.pictures.ask("sample", { text: JSON.stringify(s.film), times: all ? s.times : [s.times[s.still]!], width: WIDTH }), { signal: mine.signal }) } catch { return null } finally { if (asking === mine) asking = undefined } }
    const own = { near: false, fresh: () => { const now = about(); if (had === now || !own.near) return; had = now; strip?.close(); strip = undefined; void ask(false).then((x) => { if (!x) { had = ""; return } still?.close(); still = x; b.classList.add("on"); if (!on) paint(x, 0) }) } }
    by.set(b, own); inView.observe(b)
    const move = async () => {
      if (on) return; on = true
      if (!strip) { const x = await ask(true); if (!x) return; strip = x } if (!on) return
      const s = t.sample(), t0 = performance.now(), run = () => { if (!on || !strip) return; paint(strip, Math.floor((performance.now() - t0) / 1000 / s.seconds * s.times.length) % s.times.length); frame = requestAnimationFrame(run) }; run()
    }
    const rest = () => { on = false; cancelAnimationFrame(frame); if (still) paint(still, 0); if (strip && ++strips > 12) { strips = 0; strip.close(); strip = undefined } }
    b.onpointerenter = () => { if (!calm()) void move() }; b.onpointerleave = rest; b.onfocus = () => { if (b.matches(":focus-visible") && !calm()) void move() }; b.onblur = rest
    b.ondblclick = () => void t.use(); b.onkeydown = (e) => { if (e.key !== "Enter") return; e.preventDefault(); e.stopPropagation(); void t.use() }
    // Under a thumb the list scrolls, and a tap is enough.
    if (node.closest(".kit")) { b.onclick = () => { void t.use(); buzz(8) }; b.ondblclick = null; ends.push(() => { on = false; asking?.abort(); cancelAnimationFrame(frame); still?.close(); strip?.close() }); return { b, words: `${t.name} ${t.also ?? ""}`.toLowerCase() } }
    // Dragged: the sample follows the hand from where it was taken, and what it would go to is outlined.
    b.onpointerdown = (e) => {
      if (e.button) return; const x0 = e.clientX, y0 = e.clientY, r = c.getBoundingClientRect(); let ghost: HTMLElement | undefined, mark: HTMLElement | undefined, drop: Drop | undefined; b.setPointerCapture(e.pointerId)
      const over = (m: PointerEvent) => { const p = document.querySelector(".picture")?.getBoundingClientRect(), inside = p && m.clientX >= p.left && m.clientX <= p.right && m.clientY >= p.top && m.clientY <= p.bottom, u = inside ? undefined : (seen.tracks ?? seen.line)?.under(m.clientX, m.clientY, t.seconds?.()); return u || inside ? t.over(u, inside ? p : undefined) : undefined }
      const go = (m: PointerEvent) => {
        if (!ghost) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; rest(); const copy = el("canvas"); copy.width = c.width; copy.height = c.height; copy.getContext("2d")!.drawImage(c, 0, 0); ghost = el("div", "carried", copy); Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }); mark = el("i", "drop"); document.body.append(mark, ghost) }
        ghost.style.transform = `translate(${m.clientX - x0}px, ${m.clientY - y0}px)`; const was = drop; drop = over(m); ghost.classList.toggle("can", !!drop); if (drop && !was) buzz(4)
        if (mark) { mark.hidden = !drop; if (drop) Object.assign(mark.style, { left: `${drop.box.left}px`, top: `${drop.box.top}px`, width: `${drop.box.width}px`, height: `${drop.box.height}px` }) }
      }
      const end = (put: boolean) => { b.onpointermove = b.onpointerup = b.onpointercancel = null; removeEventListener("keydown", key, true); mark?.remove(); const g = ghost; if (!g) return; if (put && drop) { g.classList.add("gone"); setTimeout(() => g.remove(), 140); void drop.put(); buzz(8) } else { g.classList.add("home"); g.style.transform = ""; setTimeout(() => g.remove(), 220) } }
      const key = (k: KeyboardEvent) => { if (k.key === "Escape" && ghost) { k.preventDefault(); k.stopImmediatePropagation(); end(false) } }; addEventListener("keydown", key, true); b.onpointermove = go; b.onpointerup = () => end(true); b.onpointercancel = () => end(false)
    }
    ends.push(() => { on = false; asking?.abort(); cancelAnimationFrame(frame); still?.close(); strip?.close() })
    return { b, words: `${t.name} ${t.also ?? ""}`.toLowerCase() }
  }
  let strips = 0
  const all = groups.map(([name, list]) => { const own = list.map(make); return { own, part: el("section", "part", groups.length > 1 && el("h2", "", name), el("div", "tiles", ...own.map((x) => x.b))) } })
  const sift = () => { const q = field.value.trim().toLowerCase().split(/\s+/); let any = false; for (const g of all) { let some = false; for (const x of g.own) { const yes = q.every((w) => x.words.includes(w)); x.b.hidden = !yes; some ||= yes } g.part.hidden = !some; any ||= some } none.hidden = any }
  field.oninput = sift; node.append(el("div", "finding", field), none, ...all.map((g) => g.part))
  const off = d.on((k) => { if (k !== "live" && !d.busy) for (const x of by.values()) if (x.near) x.fresh() })
  return () => { off(); inView.disconnect(); for (const f of ends) f() }
}
/** The piece whose footage samples show: the chosen clip, or the one at the playhead. */
export const footageOf = (room: Room) => { const d = room.desk, c = d.chosen; return (c && d.view.pieces.find((p) => p.clip.id === c.id)) ?? pieceAt(d.view, d.time) }

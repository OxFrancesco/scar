// Subclips: a part of a file that lies in the media pool as if it was a file of its own. Alt+B makes one out of what's between In and Out in the source viewer,
// out of a file that's chosen in the pool, or out of the clip that's chosen in the timeline.
import { step } from "../../../../core/core.ts"
import { typedTime } from "../../page/asks.ts"
import { timecode } from "../../page/tracks.ts"
import { type Sub, binsOf, subclip, subOf } from "../../services/Pool.ts"
import { button, el } from "../kit.ts"
import type { Room } from "../room.ts"
import { change, itemOf, kindOf, stock, takeOf } from "./stock.ts"

/** Asks for a name and a part of the file, and gives back what was said. */
const ask = (title: string, s: Sub, long: number, fps: number, done: (s: Sub) => void) => {
  const box = el("form", "asking middle"), from = document.activeElement as HTMLElement | null, field = (label: string, value: string) => { const i = el("input", "field"); i.value = value; i.ariaLabel = label; i.autocomplete = "off"; return { i, row: el("label", "asked", el("span", "", label), i) } }
  const name = field("Name", s.name), a = field("Start", timecode(Math.round(s.start * fps), fps)), b = field("End", timecode(Math.round(s.end * fps), fps)), all = el("input"), close = () => { removeEventListener("pointerdown", away, true); box.remove(); from?.focus?.({ preventScroll: true }) }, away = (e: PointerEvent) => { if (!box.contains(e.target as Node)) close() }
  all.type = "checkbox"; all.checked = s.start <= 0 && s.end >= long - 1e-3; const both = () => { a.i.disabled = b.i.disabled = all.checked }; all.onchange = both; both(); name.row.classList.add("long"); box.role = "dialog"; box.ariaLabel = title
  box.append(name.row, a.row, b.row, el("label", "asked check", el("span", "", "All of the file"), all), el("div", "ask-ends", button("Cancel", close), button(title, () => box.requestSubmit(), { kind: "secondary" })))
  box.onsubmit = (e) => {
    e.preventDefault(); const at = (i: HTMLInputElement, was: number) => { const f = typedTime(i.value, fps, 0); return f === undefined || i.value === timecode(Math.round(was * fps), fps) ? was : f / fps }, start = all.checked ? 0 : Math.max(0, at(a.i, s.start)), end = all.checked ? long : Math.min(long, at(b.i, s.end))
    if (end - start < 1 / fps) { b.i.focus(); b.i.select(); return } close(); done({ ...s, name: name.i.value.trim() || s.name, start, end })
  }
  box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); close() } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); box.requestSubmit() } e.stopPropagation() }; document.body.append(box); addEventListener("pointerdown", away, true); name.i.focus(); name.i.select()
}
const facts = (room: Room, src: string) => { const f = room.pool.known(src)?.facts; return { long: f?.seconds ?? 0, fps: f?.kind === "video" ? Math.min(60, Math.max(1, Math.round(f.fps ?? 30))) : 30 } }
const round = (x: number) => Math.round(x * 1e4) / 1e4

/** Makes one out of whatever is in the hand. False when there's nothing that could be. */
export const makeSub = (room: Room): boolean => {
  const d = room.desk, s = stock(d), take = (src: string | undefined) => src && kindOf(room, src) !== "picture" ? takeOf(room, src) : undefined; let part = s.source ? take(s.open) : undefined
  if (!part) { const k = d.cutter, mine = k.cut.things.filter((t) => t.src && t.rate > 0 && (k.picked.size ? k.picked.has(t.key) : k.frame >= t.start && k.frame < t.start + t.len)), t = mine.find((x) => x.kind === "clip" || x.kind === "layer") ?? mine[0]; if (s.chosen.length === 1 && !k.picked.size) part = take(s.chosen[0]); else if (t && room.pool.known(t.src)) part = { src: t.src, kind: "video", in: t.from, out: t.to, seconds: 0, sound: false } }
  if (!part) return false; const { src, in: start, out: end } = part, { long, fps } = facts(room, src), bin = itemOf(d, src)?.bin ?? "master"
  ask("Make Subclip", { of: src, name: `${(itemOf(d, src)?.name ?? src).replace(/\.\w+$/, "")} Subclip`, start, end }, long, fps, (sub) => { const made = subclip(binsOf(d.view.doc), { ...sub, start: round(sub.start), end: round(sub.end) }, bin); if (d.edit([step.set("bins", made.bins)])) change(d, { chosen: [made.id], from: "pool" }) }); return true
}
/** Another name or another part of the file for one that's there. */
export const editSub = (room: Room, id: string) => {
  const d = room.desk, s = subOf(d.view.doc, id); if (!s) return; const { long, fps } = facts(room, s.of)
  ask("Change", s, long, fps, (sub) => {
    // What was marked in it is counted from its start, so it's forgotten when that moves.
    const { in: _i, out: _o, split: _s, ...rest } = sub, next = { ...(sub.start === s.start && sub.end === s.end ? sub : rest), start: round(sub.start), end: round(sub.end) }; d.edit([step.set("bins", binsOf(d.view.doc).map((b) => b.subclips?.[id] ? { ...b, subclips: { ...b.subclips, [id]: next } } : b))])
    if (stock(d).open === id) change(d, { open: undefined, source: false })
  })
}

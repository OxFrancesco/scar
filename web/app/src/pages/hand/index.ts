// The editor on a small screen: a bar of tools under the thumb that changes with what's chosen, and panels over the timeline. `panels.ts` has what's in them.
import { step } from "../../../../core/core.ts"
import * as C from "../../page/cut.ts"
import type { Desk } from "../../page/desk.ts"
import { buzz, calm, hold } from "../../page/feel.ts"
import type { Icon } from "../../ui/icons.ts"
import { handles } from "../edit/handles.ts"
import { addKey } from "../edit/parts/key.ts"
import { type Dial, chosenOf, keyHere, keyed, setting } from "../edit/parts/moving.ts"
import { targetOf } from "../edit/fx.ts"
import { button, el, follow, icon } from "../kit.ts"
import type { Room } from "../room.ts"
import { PANELS, type Panel, type PanelId, withSound } from "./panels.ts"

/** What only the page around it can do. */
export interface Around { readonly captions: boolean; readonly words: boolean; readonly cuts: boolean | undefined; readonly open: (sheet: "add" | "captions" | "words" | "sound") => void; readonly act: (what: "Split" | "Erase" | "Title" | "Hear" | "Done") => void; readonly toggleCuts: () => void }
interface Tool { readonly id: string; readonly icon: Icon; readonly label: string; readonly run?: () => void; readonly panel?: PanelId; readonly on?: boolean; readonly off?: boolean; readonly remove?: boolean }

const open = (id: PanelId, i: Icon, label = PANELS[id].name): Tool => ({ id, icon: i, label, panel: id })
const toolsOf = (room: Room, a: Around): ReadonlyArray<Tool> => {
  const d = room.desk, s = d.sel, split: Tool = { id: "split", icon: "split", label: "Split", run: () => a.act("Split") }, bin = (off = false): Tool => ({ id: "bin", icon: "bin", label: "Delete", remove: true, off, run: () => a.act("Erase") }), said = (good: boolean, what: string) => { if (good) buzz(8); else if (d.refused) room.say(what, d.refused) }
  const twice: Tool = { id: "twice", icon: "copy", label: "Duplicate", run: () => {
    withSound(d); const things = d.cutter.things.filter((t) => d.cutter.picked.has(t.key)); if (!things.length || !d.cutter.copy()) return; d.seek(Math.max(...things.map(C.end)) / d.view.fps); said(d.cutter.paste(things.some((t) => t.kind === "clip")), "Couldn't duplicate this item")
  } }
  if (s?.kind === "words") return [{ id: "cut", icon: "cut", label: "Cut", run: () => a.act("Erase") }, { id: "title", icon: "title", label: "Title", run: () => a.act("Title") }, { id: "hear", icon: "play", label: "Listen", run: () => a.act("Hear") }]
  if (s?.kind === "cut") return [{ id: "restore", icon: "restore", label: "Restore", run: () => a.act("Erase") }, { id: "hear", icon: "play", label: "Listen", run: () => a.act("Hear") }]
  if (s?.kind === "music") return [split, open("volume", "volume"), twice, bin()]
  if (s?.kind === "layer") {
    const l = d.layer(s.id), t = String(l?.json.type), film = t === "video" || t === "image"; if (t === "captions") return [open("edit", "edit", "Style"), { id: "captions", icon: "captions", label: "Captions", run: () => a.open("captions") }, bin()]
    const key: Tool = { id: "screen", icon: "screen", label: "Green screen", panel: "screen", run: () => { const x = targetOf(d); if (x?.footage && !x.json.key) void addKey(room, x) } }
    return [...(film ? [] : [open("edit", "edit")]), split, open("inout", "animate"), open("move", "move"), ...(film ? [open("crop", "crop"), open("adjust", "adjust"), open("filters", "filters"), ...(t === "video" ? [open("volume", "volume")] : []), key] : []), open("effects", "effects"), open("blend", "blend"), open("mask", "mask"), twice, bin()]
  }
  if (s?.kind === "clip") {
    const c = d.chosen, film = !!c?.src, f = c && d.facts.get(c.src), flips = String(c?.json.flip ?? ""), mirrored = flips === "across" || flips === "both"
    return [split, ...(film && f?.kind === "video" ? [open("speed", "speed")] : []), ...(f?.sound ? [open("volume", "volume")] : []), open("effects", "effects"), open("adjust", "adjust"), open("filters", "filters"), open("crop", "crop"), open("move", "move"),
      { id: "mirror", icon: "across", label: "Mirror", on: mirrored, run: () => { const x = d.chosen; if (x) d.edit([step.set(`${x.address}.flip`, mirrored ? flips === "both" ? "down" : null : flips === "down" ? "both" : "across")]) } },
      open("blend", "blend"), open("mask", "mask"), ...(film ? [{ id: "screen", icon: "screen", label: "Green screen", panel: "screen", run: () => { const x = targetOf(d); if (x?.footage && !x.json.key) void addKey(room, x) } } satisfies Tool, open("replace", "replace")] : []), twice,
      ...(film && f?.kind === "video" ? [open("slip", "slip"), { id: "freeze", icon: "freeze", label: "Freeze", run: () => said(withSound(d).freeze(), "Couldn't freeze this frame") } satisfies Tool] : []), ...(f?.sound ? [{ id: "detach", icon: "detach", label: "Detach audio", run: () => said(withSound(d).link(), "Couldn't detach audio") } satisfies Tool] : []),
      ...(d.view.clips.length > 1 ? [open("cross", "cross")] : []), bin(d.view.clips.length < 2)]
  }
  return [{ id: "add", icon: "add", label: "Add", run: () => a.open("add") }, open("text", "title"), { id: "sound", icon: "music", label: "Audio", run: () => a.open("sound") }, open("voice", "voice"), ...(a.captions ? [{ id: "captions", icon: "captions", label: "Captions", run: () => a.open("captions") } satisfies Tool] : a.words ? [{ id: "words", icon: "captions", label: "Captions", run: () => a.open("words") } satisfies Tool] : []),
    split, open("overlay", "top"), open("stickers", "smile"), open("adjust", "adjust"), open("filters", "filters"), open("effects", "effects"), ...(d.view.clips.length > 1 ? [open("cross", "cross")] : []), open("shape", "shape"), ...(a.cuts === undefined ? [] : [{ id: "cuts", icon: "cut", label: "Cut words", on: a.cuts, run: a.toggleCuts } satisfies Tool])]
}

export const hand = (room: Room, node: HTMLElement, a: Around) => {
  const d = room.desk, app = node.closest<HTMLElement>(".app")!, back = button("Done", () => a.act("Done"), { icon: "back", only: true }), strip = el("div", "strip"); back.classList.add("leave"); node.append(back, strip); strip.role = "toolbar"; strip.ariaLabel = "Tools"
  let shown: { readonly id: PanelId; readonly key: string; readonly close: () => void } | undefined, drawn = "", kind = ""
  const keyOf = () => { const s = d.sel; return s ? `${s.kind} ${"id" in s ? s.id : ""}` : "" }

  let rolled = -1e3; strip.addEventListener("scroll", () => { rolled = performance.now() }, { passive: true })

  // ---- a panel comes up over the timeline, and goes down again by its tick or by a pull
  const close = () => { const s = shown; shown = undefined; s?.close(); delete app.dataset.panel; draw() }
  const show = (id: PanelId) => {
    if (shown?.id === id) return close(); shown?.close(); const p: Panel = PANELS[id], box = el("section", "kit"), body = el("div", "kit-body"), tabs = p.tabs.map(([name], i) => { const b = el("button", "", name); b.type = "button"; b.onclick = () => turn(i); return b }), head = el("div", "kit-head", p.tabs.length > 1 ? el("div", "kit-tabs", ...tabs) : el("h2", "", p.name), button("Done", close, { icon: "done", only: true })); let off = () => {}
    box.ariaLabel = p.name; box.append(head, body); app.append(box)
    const turn = (i: number) => { d.putBack(); off(); body.replaceChildren(); body.scrollTop = 0; tabs.forEach((b, k) => b.toggleAttribute("aria-current", k === i)); const at = el("div", "kit-in"); body.append(at); off = p.tabs[i]![1](room, at) }; turn(0)
    let gone = false, pulled = 0; const leave = () => { if (gone) return; gone = true; d.putBack(); off(); box.style.transform = ""; box.classList.remove("up"); const end = () => box.remove(); if (calm()) end(); else { box.addEventListener("transitionend", end, { once: true }); setTimeout(end, 320) } }
    hold(head, { slack: 6, down: (e) => !(e.target as Element).closest("button"), move: (_x, y) => { pulled = y; box.style.transition = "none"; box.style.transform = `translateY(${y > 0 ? y : y * 0.15}px)` }, up: (v, moved) => { box.style.transition = ""; box.style.transform = ""; if (moved && (v.y > 500 || pulled > box.clientHeight * 0.35 && v.y > -200)) close(); pulled = 0 } })
    box.getBoundingClientRect(); box.classList.add("up"); app.dataset.panel = id; shown = { id, key: p.own ? keyOf() : "", close: leave }; draw()
  }

  const press = (t: Tool) => { t.run?.(); if (t.panel) show(t.panel) }
  const draw = () => {
    const all = toolsOf(room, a), now = JSON.stringify([all.map((t) => [t.id, t.label, t.on, t.off]), shown?.id]); back.hidden = !d.sel; if (now === drawn) return; drawn = now
    strip.replaceChildren(...all.map((t) => { const b = el("button", `act${t.remove ? " del" : ""}`, icon(t.icon), el("span", "", t.label)); b.type = "button"; b.disabled = !!t.off; if (t.on !== undefined) b.ariaPressed = String(t.on); if (t.panel) b.ariaExpanded = String(shown?.id === t.panel); b.dataset.tool = t.id; tapped(b, () => press(t), () => performance.now() - rolled > 90); return b }))
  }
  // A layer can be moved on the picture itself. A clip fills it, and there a finger scrubs.
  let free: (() => void) | undefined; const loose = () => { const on = d.sel?.kind === "layer" && d.layer(d.sel.id)?.kind !== "captions" || shown?.id === "move" || shown?.id === "mask"; if (on && !free) free = handles(d, node); else if (!on && free) { free(); free = undefined } }
  const fingers = pinch(d, app), edit = () => { const s = d.sel; if (s?.kind === "layer" && shown?.id !== "edit") show(d.layer(s.id)?.json.type === "image" || d.layer(s.id)?.json.type === "video" ? "move" : "edit") }; app.addEventListener("scar-edit", edit)
  const off = follow(d, () => { const k = d.sel?.kind ?? ""; if (shown?.key && shown.key !== keyOf()) close(); draw(); loose(); if (k !== kind) { kind = k; strip.scrollLeft = 0 } })
  return () => { app.removeEventListener("scar-edit", edit); fingers(); off(); free?.(); shown?.close(); shown = undefined; delete app.dataset.panel; for (const b of app.querySelectorAll(".kit")) b.remove() }
}

/** A tap, as soon as the finger lifts. Browsers leave out the click when one comes right after a flick, and people are faster than that. */
/** Whether this touch was answered already. Its click can come to another button, as the bar is drawn again in between. */
let answered = false
const tapped = (b: HTMLButtonElement, run: () => void, may: () => boolean) => {
  let at: { readonly id: number; readonly x: number; readonly y: number } | undefined
  b.onpointerdown = (e) => { answered = false; at = e.pointerType === "touch" && may() ? { id: e.pointerId, x: e.clientX, y: e.clientY } : undefined }; b.onpointercancel = () => { at = undefined }
  b.onpointerup = (e) => { const a = at; at = undefined; if (!a || a.id !== e.pointerId || b.disabled || Math.hypot(e.clientX - a.x, e.clientY - a.y) > 12) return; answered = true; run() }
  b.onclick = () => { if (answered) answered = false; else run() }
}

/** Two fingers on the picture make what's chosen larger or smaller, turn it, and carry it along. */
const pinch = (d: Desk, app: HTMLElement) => {
  const at = new Map<number, { x: number; y: number }>(); let held: { readonly far: number; readonly turn: number; readonly x: number; readonly y: number; readonly was: Readonly<Record<Dial, number>>; readonly k: number } | undefined
  const two = () => { const [a, b] = [...at.values()] as [{ x: number; y: number }, { x: number; y: number }]; return { far: Math.hypot(b.x - a.x, b.y - a.y), turn: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  const down = (e: PointerEvent) => {
    const pic = (e.target as Element).closest<HTMLElement>(".picture"); if (!pic || e.pointerType === "mouse") return; at.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (at.size !== 2) return
    const c = chosenOf(d), a = d.core.answer; if (!c || !a) return; e.stopPropagation(); d.putBack(); held = { ...two(), was: { ...c.pose.values }, k: a.width / pic.clientWidth }; d.begin()
  }
  const move = (e: PointerEvent) => {
    if (!at.has(e.pointerId)) return; at.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!held) return; e.stopPropagation(); const c = chosenOf(d); if (!c || at.size < 2) return
    const n = two(), turn = ((n.turn - held.turn + 540) % 360) - 180; let r = held.was.rotation + turn; const q = Math.round(r / 90) * 90; if (Math.abs(r - q) < 4) r = q
    d.live(setting(d, c, { scale: Math.min(20, Math.max(0.05, held.was.scale * n.far / Math.max(20, held.far))), rotation: Math.round(r * 10) / 10, x: held.was.x + (n.x - held.x) * held.k, y: held.was.y + (n.y - held.y) * held.k }))
  }
  const up = (e: PointerEvent) => { if (!at.delete(e.pointerId) || !held) return; e.stopPropagation(); if (at.size < 2) { held = undefined; if (d.busy) d.commit() } }
  app.addEventListener("pointerdown", down, true); app.addEventListener("pointermove", move, true); app.addEventListener("pointerup", up, true); app.addEventListener("pointercancel", up, true)
  return () => { app.removeEventListener("pointerdown", down, true); app.removeEventListener("pointermove", move, true); app.removeEventListener("pointerup", up, true); app.removeEventListener("pointercancel", up, true) }
}

/** The diamond beside play: where, how large and how solid it is at this moment, all at once. */
const BEAT: ReadonlyArray<Dial> = ["x", "y", "scale", "rotation", "opacity"]; let beats = 0
export const diamond = (d: Desk, node: HTMLElement) => {
  const b = button("Add keyframe", () => { const c = chosenOf(d); if (!c) return; const on = BEAT.every((k) => keyHere(d, c, k) >= 0), together = `beat ${++beats}`; for (const k of BEAT) { const x = chosenOf(d); if (!x) return; const s = keyed(d, x, k, !on); if (s.length) d.edit(s, { together }) } buzz(8) }, { icon: "key", only: true }); node.append(b)
  const show = () => { const c = chosenOf(d), on = !!c && BEAT.every((k) => keyHere(d, c, k) >= 0); b.hidden = !c; b.ariaPressed = String(on); b.ariaLabel = on ? "Remove keyframe" : "Add keyframe"; b.classList.toggle("keyed", on) }, off = follow(d, show), time = d.on((k) => { if (k === "time") show() }); return () => { off(); time(); b.remove() }
}

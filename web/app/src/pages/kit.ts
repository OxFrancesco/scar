// Controls for the pages of the studio, in the design system's look. A page draws itself with these, outside of the app's own view, because what a hand
// turns has to follow it at the screen's rate. Everything a control changes goes through `Desk`: one drag is one change to undo.
import type { Step } from "../../../core/core.ts"
import type { Desk } from "../page/desk.ts"
import { type Icon, iconText } from "../ui/icons.ts"

type Child = Node | string | null | undefined | false
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Child[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); if (className) e.className = className
  for (const c of children) if (c) e.append(c)
  return e
}
export const icon = (name: Icon) => { const s = el("span", "contents"); s.innerHTML = iconText(name); return s }

/** A control: its element, how to show another value, and whether it can be used. */
export interface Control<A> { readonly el: HTMLElement; readonly set: (v: A) => void; readonly off: (off: boolean) => void }
/** What a control does with a value. `live` comes many times while it's held, `done` once at the end. */
export interface Hand<A> { readonly live: (v: A) => void; readonly done: () => void }

/** Ties a control to the timeline: `steps` says what a value changes. */
export const hand = <A>(desk: Desk, steps: (v: A) => ReadonlyArray<Step>): Hand<A> => ({
  live: (v) => { const all = steps(v); if (!all.length) return; if (!desk.busy) desk.begin(); desk.live(all) },
  done: () => { if (desk.busy) desk.commit() },
})
/** Calls `f` now and whenever the timeline or what's chosen changes. */
export const follow = (desk: Desk, f: () => void) => { f(); return desk.on((k) => { if (k === "edit" || k === "live" || k === "sel" || k === "open") f() }) }

export const button = (label: string, press: () => void, o: { icon?: Icon; kind?: "default" | "secondary" | "ghost"; only?: boolean } = {}) => {
  const b = el("button", `btn ${o.kind ?? "ghost"}${o.only ? " icon" : o.kind === "default" ? "" : " sm"}`, o.icon && icon(o.icon), !o.only && el("span", "", label)); b.type = "button"
  if (o.only) { b.ariaLabel = label; b.title = label }
  b.onclick = press; return b
}
/** A part of a panel under its name. */
export const section = (name: string, ...children: Child[]) => el("section", "part", el("h2", "", name), ...children)

export interface Range { readonly min: number; readonly max: number; readonly step?: number; /** Where a double click puts it. */ readonly rest?: number; readonly digits?: number; readonly unit?: string; /** How far a pixel of dragging goes. The whole range takes 300 when left out. */ readonly per?: number }
const fit = (v: number, r: Range) => { const s = r.step ?? 0.01; return +Math.min(r.max, Math.max(r.min, Math.round(v / s) * s)).toFixed(6) }
const says = (v: number, r: Range) => `${v.toFixed(r.digits ?? Math.max(0, -Math.floor(Math.log10(r.step ?? 0.01))))}${r.unit ?? ""}`

/** A number that's dragged sideways, typed after a click, moved with the arrow keys, and put back with a double click. Shift goes ten times finer. */
export const number = (label: string, r: Range, h: Hand<number>): Control<number> => {
  const input = el("input", "num"); input.type = "text"; input.inputMode = "decimal"; input.ariaLabel = label; input.autocomplete = "off"
  const box = el("label", "number", el("span", "", label), input); let now = r.rest ?? r.min, from = 0, x = 0, held = false, moved = false
  const show = (v: number) => { now = v; if (document.activeElement !== input || held) input.value = says(v, r) }
  const put = (v: number) => { const n = fit(v, r); if (n !== now) { show(n); h.live(n) } }
  box.onpointerdown = (e) => { if (e.button || input.disabled || document.activeElement === input) return; e.preventDefault(); held = true; moved = false; from = now; x = e.clientX; box.setPointerCapture(e.pointerId) }
  box.onpointermove = (e) => { if (!held) return; const d = e.clientX - x; if (!moved && Math.abs(d) < 3) return; moved = true; put(from + d * (r.per ?? (r.max - r.min) / 300) / (e.shiftKey ? 10 : 1)) }
  const end = () => { if (!held) return; held = false; if (moved) h.done(); else { input.focus(); input.select() } }; box.onpointerup = end; box.onpointercancel = end
  // A click on a label goes to its field, and one that ends a drag mustn't: the next key would type into it.
  box.onclick = (e) => { if (moved) { e.preventDefault(); moved = false } }
  box.ondblclick = () => { if (r.rest === undefined) return; input.blur(); put(r.rest); h.done() }
  let wrote = false; input.oninput = () => { wrote = true }
  // What stands there is rounded, so it only counts when somebody wrote it.
  const typed = () => { if (!wrote) { input.value = says(now, r); return } wrote = false; const v = parseFloat(input.value.replace(",", ".")); if (Number.isFinite(v)) { put(v); h.done() } input.value = says(now, r) }
  input.onblur = typed
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") input.blur(); else if (e.key === "Escape") { wrote = false; input.blur() } else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); put(now + (e.key === "ArrowUp" ? 1 : -1) * (r.step ?? 0.01) * (e.shiftKey ? 10 : 1)); input.value = says(now, r); wrote = false; h.done() } }
  show(now); return { el: box, set: show, off: (o) => { input.disabled = o; box.classList.toggle("off", o) } }
}
/** The same as a rail, for what's found by eye. With `rest` in the middle it fills from there. */
export const slider = (label: string, r: Range, h: Hand<number>): Control<number> => {
  const input = el("input"), out = el("span", "num"), box = el("label", "slide", el("span", "", label), out, input); input.type = "range"; input.min = String(r.min); input.max = String(r.max); input.step = String(r.step ?? 0.01); input.ariaLabel = label
  const at = (v: number) => 100 * (v - r.min) / (r.max - r.min), show = (v: number) => { input.value = String(v); out.textContent = says(v, r); const a = at(r.rest ?? r.min), b = at(v); box.style.setProperty("--from", `${Math.min(a, b)}%`); box.style.setProperty("--to", `${Math.max(a, b)}%`) }
  // The browser says nothing about a change when a value ends where it began.
  let on = false; const end = () => { if (on) { on = false; h.done() } }; input.oninput = () => { const v = +input.value; on = true; show(v); h.live(v) }; input.onchange = input.onpointerup = input.onpointercancel = input.onblur = end; input.onkeydown = (e) => { if (e.key !== "Escape") e.stopPropagation() }
  input.ondblclick = () => { if (r.rest !== undefined) { show(r.rest); h.live(r.rest); h.done() } }
  show(r.rest ?? r.min); return { el: box, set: (v) => { if (document.activeElement !== input || +input.value !== v) show(v) }, off: (o) => { input.disabled = o; box.classList.toggle("off", o) } }
}
export const toggle = (label: string, h: Hand<boolean>): Control<boolean> => {
  const b = el("button", "switch", el("span")), box = el("label", "row", el("span", "", label), b); b.type = "button"; b.role = "switch"; b.ariaLabel = label
  const show = (on: boolean) => { b.ariaChecked = String(on) }; b.onclick = () => { const on = b.ariaChecked !== "true"; show(on); h.live(on); h.done() }
  show(false); return { el: box, set: show, off: (o) => { b.disabled = o } }
}
/** One of a few, side by side. */
export const choose = <A extends string>(label: string, items: ReadonlyArray<readonly [A, string]>, h: Hand<A>): Control<A> => {
  const all = items.map(([v, name]) => { const b = el("button", "", name); b.type = "button"; b.role = "radio"; b.onclick = () => { show(v); h.live(v); h.done() }; return [v, b] as const }), box = el("div", "pick", ...all.map(([, b]) => b)); box.role = "radiogroup"; box.ariaLabel = label
  const show = (v: A) => { for (const [k, b] of all) b.ariaChecked = String(k === v) }; return { el: box, set: show, off: (o) => { for (const [, b] of all) b.disabled = o } }
}
/** One of many, in the computer's own list. */
export const menu = <A extends string>(label: string, items: ReadonlyArray<readonly [A, string]>, h: Hand<A>): Control<A> => {
  const s = el("select", "menu", ...items.map(([v, name]) => { const o = el("option", "", name); o.value = v; return o })); s.ariaLabel = label; s.onchange = () => { h.live(s.value as A); h.done() }
  return { el: el("label", "row", el("span", "", label), s), set: (v) => { s.value = v }, off: (o) => { s.disabled = o } }
}
/** What stands where nothing is chosen. */
export const nothing = (words: string) => el("p", "nothing", words)

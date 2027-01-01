// More controls for the Edit page, in the way of `kit.ts`: a colour, a line of text, and a list of settings drawn from their description.
import type { Desk } from "../../page/desk.ts"
import type { Json } from "../../page/view.ts"
import { type Control, type Hand, choose, el, hand, menu, slider, toggle } from "../kit.ts"
import type { Param } from "./fx.ts"
import type { Step } from "../../../../core/core.ts"

/** #rrggbb of a colour in any way CSS writes it. */
export const hex = (c: string) => { const g = document.createElement("canvas").getContext("2d")!; g.fillStyle = "#000"; g.fillStyle = c; return /^#/.test(String(g.fillStyle)) ? String(g.fillStyle) : "#000000" }
/** A colour, in the computer's own chooser. */
export const well = (label: string, h: Hand<string>): Control<string> => {
  const i = el("input", "well"), out = el("span", "num"), box = el("label", "row colour", el("span", "", label), out, i); i.type = "color"; i.ariaLabel = label
  const show = (v: string) => { i.value = hex(v); out.textContent = i.value }
  i.oninput = () => { out.textContent = i.value; h.live(i.value) }; i.onchange = () => h.done()
  return { el: box, set: (v) => { if (document.activeElement !== i || i.value !== hex(v)) show(v) }, off: (o) => { i.disabled = o } }
}
/** Words. What's typed in one go is one change. With `long` it takes several lines. */
export const words = (label: string, h: Hand<string>, long = false): Control<string> => {
  const i = el(long ? "textarea" : "input", "words-in") as HTMLInputElement | HTMLTextAreaElement, box = el("label", "field-in", el("span", "", label), i); i.ariaLabel = label; i.autocomplete = "off"; i.spellcheck = true
  const fit = () => { if (long) { i.style.height = "0"; i.style.height = `${i.scrollHeight + 2}px` } }
  i.oninput = () => { fit(); h.live(i.value) }; i.onblur = () => h.done(); i.onkeydown = ((e: KeyboardEvent) => { e.stopPropagation(); if (e.key === "Escape" || e.key === "Enter" && !long) i.blur() }) as never
  return { el: box, set: (v) => { if (i.value !== v && document.activeElement !== i) { i.value = v; fit() } }, off: (o) => { i.disabled = o } }
}
const said = (p: Param, j: Json) => { const v = j[p.k]; return p.kind === "slide" ? typeof v === "number" ? v : p.rest : p.kind === "on" ? v === true : typeof v === "string" ? v : p.rest }
/** One control for each setting. `at` says what a value changes, and null puts a setting back to what it usually is. */
export const settings = (d: Desk, params: ReadonlyArray<Param>, at: (k: string, v: unknown) => ReadonlyArray<Step>): { readonly els: ReadonlyArray<HTMLElement>; readonly set: (j: Json) => void } => {
  const all = params.map((p): { els: HTMLElement[]; set: (j: Json) => void } => {
    const to = <A>(f: (v: A) => unknown = (v) => v) => hand<A>(d, (v) => at(p.k, f(v)))
    if (p.kind === "slide") { const c = slider(p.name, p, to<number>((v) => v === p.rest ? null : v)); return { els: [c.el], set: (j) => c.set(said(p, j) as number) } }
    if (p.kind === "on") { const c = toggle(p.name, to<boolean>((v) => v || null)); return { els: [c.el], set: (j) => c.set(said(p, j) as boolean) } }
    if (p.kind === "pick") { const c = (p.items.length > 4 ? menu : choose)(p.name, p.items, to<string>((v) => v === p.rest ? null : v)); return { els: [p.items.length > 4 ? c.el : el("div", "named", el("span", "", p.name), c.el)], set: (j) => c.set(said(p, j) as string) } }
    const c = well(p.name, to<string>()); if (!p.none) return { els: [c.el], set: (j) => c.set(said(p, j) as string) }
    const which = choose<"none" | "one">(p.name, [["none", p.none], ["one", "Custom colour"]], to<"none" | "one">((v) => v === "none" ? null : p.rest))
    return { els: [el("div", "named", el("span", "", p.name), which.el), c.el], set: (j) => { const own = typeof j[p.k] === "string"; which.set(own ? "one" : "none"); c.el.hidden = !own; c.set(said(p, j) as string) } }
  })
  return { els: all.flatMap((x) => x.els), set: (j) => { for (const x of all) x.set(j) } }
}

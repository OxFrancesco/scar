// The inspector's part for words: what a text layer says and how its letters look. Captions share the letters.
import { step } from "../../../../../core/core.ts"
import { type Control, choose, el, follow, hand, menu, number } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { fold } from "./dial.ts"
import { chosenOf } from "./moving.ts"

let pen: CanvasRenderingContext2D | null | undefined
/** Any colour that CSS knows as #rrggbb and how solid it is. */
const read = (css: unknown): readonly [string, number] => {
  pen ??= document.createElement("canvas").getContext("2d"); if (!pen || typeof css !== "string") return ["#ffffff", 1]
  pen.fillStyle = "#ffffff"; pen.fillStyle = css; const s = String(pen.fillStyle), m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(s)
  return m ? [`#${[m[1], m[2], m[3]].map((x) => (+x!).toString(16).padStart(2, "0")).join("")}`, m[4] === undefined ? 1 : +m[4]] : [s, 1]
}
const write = (rgb: string, a: number) => a >= 1 ? rgb : `${rgb}${Math.round(a * 255).toString(16).padStart(2, "0")}`

export const letters: Fill = ({ desk: d }, node) => {
  const words = el("textarea", "field words"); words.ariaLabel = "Text"; words.rows = 2; words.spellcheck = false; let typed = 0
  const set = (k: string, v: unknown) => { const c = chosenOf(d); return c ? [step.set(`${c.address}.${k}`, v)] : [] }
  words.oninput = () => { const c = chosenOf(d); if (c) d.edit(set("text", words.value || " "), { together: `text ${c.id} ${typed}` }) }
  words.onblur = () => { typed++ }; words.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Escape") words.blur() }
  interface Own { readonly k: string; readonly only?: "text"; readonly control: Control<never>; readonly show: () => void }
  const all: Own[] = [], use = <A,>(k: string, control: Control<A>, now: (json: Record<string, unknown>) => A, only?: "text") => { all.push({ k, control: control as unknown as Control<never>, ...(only ? { only } : {}), show: () => { const c = chosenOf(d); if (c) control.set(now(c.json)) } }); return control.el }
  const count = (k: string, name: string, rest: (() => number) | number, r: { min: number; max: number; step?: number; digits?: number; per?: number }, only?: "text") => { const other = () => typeof rest === "number" ? rest : rest(); return use(k, number(name, { step: 1, digits: 0, per: 1, ...r }, hand(d, (v) => set(k, v))), (j) => typeof j[k] === "number" ? j[k] as number : other(), only) }
  /** A colour and how solid it is. With `none` it can be left out, as a plate can. */
  const colour = (k: string, name: string, usual: string, none: boolean, only?: "text") => {
    const pick = el("input", "swatch"), solid = el("input", "num"), off = el("button", "btn ghost sm", "None"), h = hand<string | null>(d, (v) => set(k, v)); pick.type = "color"; pick.ariaLabel = name; solid.type = "text"; solid.inputMode = "numeric"; solid.ariaLabel = `${name}, how solid`; off.type = "button"
    let a = 1; const put = () => h.live(write(pick.value, a)); pick.oninput = put; pick.onchange = () => h.done()
    solid.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") solid.blur() }; solid.onblur = () => { const v = parseFloat(solid.value); if (Number.isFinite(v) && Math.round(a * 100) !== Math.round(v)) { a = Math.min(100, Math.max(0, v)) / 100; put(); h.done() } solid.value = `${Math.round(a * 100)}%` }
    off.onclick = () => { h.live(null); h.done() }
    return use<string | undefined>(k, { el: el("div", "row colour", el("span", "", name), el("div", "pair", none && off, solid, pick)), off: () => {}, set: (v) => { const [rgb, x] = read(v ?? usual); if (document.activeElement !== solid) { a = x; solid.value = `${Math.round(x * 100)}%` } if (pick.value !== rgb) pick.value = rgb; off.hidden = v === undefined; solid.hidden = none && v === undefined; pick.classList.toggle("empty", none && v === undefined) } }, (j) => j[k] as string | undefined, only)
  }
  const short = () => { const a = d.core.answer; return a ? Math.min(a.width, a.height) / 13 : 80 }, size = () => { const c = chosenOf(d), v = c?.json.size; return typeof v === "number" ? v : short() }
  const fonts = () => Object.keys((d.view.doc as { fonts?: Record<string, unknown> }).fonts ?? {}), font = el("div"); let named = "?"
  const text = fold("Text", true, undefined, words, font, count("size", "Size", short, { min: 1, max: 2000 }), use("weight", menu("Weight", [["400", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra bold"], ["900", "Black"]], hand(d, (v) => set("weight", v === "700" ? null : +v))), (j) => String(Math.min(900, Math.max(400, Math.round((typeof j.weight === "number" ? j.weight : 700) / 100) * 100))) as "700"),
    colour("color", "Colour", "#ffffff", false), use("align", choose("Alignment", [["left", "Left"], ["center", "Middle"], ["right", "Right"]], hand(d, (v) => set("align", v === "center" ? null : v))), (j) => (j.align ?? "center") as "center", "text"),
    count("lineHeight", "Line height", 1.15, { min: 0.1, max: 10, step: 0.01, digits: 2, per: 0.005 }), count("letterSpacing", "Letter spacing", 0, { min: -1000, max: 1000, step: 0.5, digits: 1, per: 0.25 }, "text"))
  const edges = fold("Outline and shadow", false, undefined, count("outline", "Outline", 0, { min: 0, max: 200, per: 0.25 }), colour("outlineColor", "Outline colour", "#000000", false), count("shadow", "Shadow", 0, { min: 0, max: 200, per: 0.5 }))
  const plate = fold("Plate", false, undefined, colour("background", "Colour", "#000000", true, "text"), count("padding", "Padding", () => { const c = chosenOf(d); return c?.json.background ? size() * 0.35 : 0 }, { min: 0, max: 2000 }, "text"), count("radius", "Corners", 0, { min: 0, max: 20000 }, "text"))
  const body = el("div", "", text.el, edges.el, plate.el); node.append(body); let id = ""
  const show = () => {
    const c = chosenOf(d), on = c?.kind === "text" || c?.kind === "captions"; body.hidden = !on; if (!c || !on) return; const own = c.kind === "text"
    words.hidden = !own; plate.el.hidden = !own; const said = String(c.json.text ?? ""); if (document.activeElement !== words && words.value !== said) words.value = said === " " ? "" : said
    // Fonts that the timeline names. Without any, all text is in the usual one and there's nothing to choose.
    const list = fonts().join("\n"); if (list !== named) { named = list; font.replaceChildren(); if (list) font.append(use("font", menu("Font", [["", "Usual"], ...fonts().map((f) => [f, f] as const)], hand(d, (v) => set("font", v || null))), (j) => String(j.font ?? ""))) }
    for (const x of all) { x.control.el.hidden = !!x.only && !own; x.show() }
    if (c.id !== id) { id = c.id; if (c.json.outline || c.json.shadow) edges.unfold(); if (c.json.background) plate.unfold() }
  }
  return follow(d, show)
}

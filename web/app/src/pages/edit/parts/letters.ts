// The inspector's part for how the letters of captions look. Text and titles have theirs in titles.ts.
import { step } from "../../../../../core/core.ts"
import { type Control, el, follow, hand, menu, number } from "../../kit.ts"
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
  const set = (k: string, v: unknown) => { const c = chosenOf(d); return c ? [step.set(`${c.address}.${k}`, v)] : [] }, all: Array<(json: Record<string, unknown>) => void> = []
  const use = <A,>(control: Control<A>, now: (json: Record<string, unknown>) => A) => { all.push((j) => control.set(now(j))); return control.el }
  const count = (k: string, name: string, rest: () => number, r: { min: number; max: number; step?: number; digits?: number; per?: number }) => use(number(name, { step: 1, digits: 0, per: 1, ...r }, hand(d, (v) => set(k, v))), (j) => typeof j[k] === "number" ? j[k] as number : rest())
  /** A colour and how solid it is. With `none` it can be left out, as a plate can. */
  const colour = (k: string, name: string, usual: string, none = false) => {
    const pick = el("input", "swatch"), solid = el("input", "num"), off = el("button", "btn ghost sm", "None"), h = hand<string | null>(d, (v) => set(k, v)); pick.type = "color"; pick.ariaLabel = name; solid.type = "text"; solid.inputMode = "numeric"; solid.ariaLabel = `${name}, How Solid`; off.type = "button"; off.ariaLabel = `No ${name}`
    let a = 1; const put = () => h.live(write(pick.value, a)); pick.oninput = put; pick.onchange = () => h.done()
    solid.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") solid.blur() }; solid.onblur = () => { const v = parseFloat(solid.value); if (Number.isFinite(v) && Math.round(a * 100) !== Math.round(v)) { a = Math.min(100, Math.max(0, v)) / 100; put(); h.done() } solid.value = `${Math.round(a * 100)}%` }
    off.onclick = () => { h.live(null); h.done() }
    return use<string | undefined>({ el: el("div", "row tinted", el("span", "", name), el("div", "pair", none && off, solid, pick)), off: () => {}, set: (v) => { const [rgb, x] = read(v ?? usual); if (document.activeElement !== solid) { a = x; solid.value = `${Math.round(x * 100)}%` } if (pick.value !== rgb) pick.value = rgb; off.hidden = v === undefined; solid.hidden = none && v === undefined; pick.classList.toggle("empty", none && v === undefined) } }, (j) => j[k] as string | undefined)
  }
  const short = () => { const a = d.core.answer; return a ? Math.min(a.width, a.height) / 13 : 80 }, own = <A,>(k: string, rest: A) => (c: Record<string, unknown>) => (c[k] ?? rest) as A
  const part = fold("Captions", true, undefined, count("size", "Size", short, { min: 1, max: 2000 }), use(menu("Weight", [["400", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra Bold"], ["900", "Black"]], hand(d, (v) => set("weight", v === "700" ? null : +v))), (j) => String(Math.min(900, Math.max(400, Math.round(own("weight", 700)(j) / 100) * 100))) as "700"),
    colour("color", "Letters", "#ffffff"), colour("active", "Word Being Said", "#ffd400", true), colour("plate", "Plate Behind It", "#e8654f", true), count("lines", "Lines at a Time", () => 1, { min: 1, max: 6, per: 0.05 }), count("outline", "Outline", () => 0, { min: 0, max: 200, per: 0.25 }), colour("outlineColor", "Outline Colour", "#000000"), count("shadow", "Shadow", () => 0, { min: 0, max: 200, per: 0.5 }))
  node.append(part.el)
  return follow(d, () => { const c = chosenOf(d), on = c?.kind === "captions"; node.hidden = !on; if (c && on) for (const f of all) f(c.json) })
}

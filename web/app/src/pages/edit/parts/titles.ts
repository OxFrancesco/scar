// The inspector's part for text and titles: the words, the colours, the font and the size.
import { step } from "../../../../../core/core.ts"
import type { Json } from "../../../page/view.ts"
import { type Hand, el, follow, hand, section, slider } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import type { Param } from "../fx.ts"
import { TITLES, read, write } from "../titles.ts"
import { settings, well, words } from "../well.ts"

const PLACES = [["top", "Top"], ["center", "Centre"], ["off-center", "Below the Middle"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"], ["top-left", "Top Left"], ["top-right", "Top Right"], ["bottom-left", "Bottom Left"], ["bottom-right", "Bottom Right"]] as const
const text = (short: number): ReadonlyArray<Param> => [
  { kind: "slide", k: "size", name: "Size", min: 8, max: Math.round(short / 2), rest: Math.round(short / 13), step: 1, unit: " px" }, { kind: "slide", k: "weight", name: "Weight", min: 100, max: 900, rest: 700, step: 100 }, { kind: "slide", k: "letterSpacing", name: "Letter Spacing", min: -10, max: 40, rest: 0, step: 0.5, unit: " px" }, { kind: "slide", k: "lineHeight", name: "Line Height", min: 0.8, max: 2, rest: 1.15 },
  { kind: "pick", k: "align", name: "Align", rest: "center", items: [["left", "Left"], ["center", "Centre"], ["right", "Right"]] }, { kind: "pick", k: "at", name: "Place", rest: "center", items: PLACES }, { kind: "colour", k: "color", name: "Text", rest: "#ffffff" }, { kind: "colour", k: "background", name: "Plate", rest: "#111214", none: "None" }, { kind: "slide", k: "outline", name: "Outline", min: 0, max: 30, rest: 0, step: 1, unit: " px" }, { kind: "colour", k: "outlineColor", name: "Outline Colour", rest: "#000000" }, { kind: "slide", k: "radius", name: "Plate Corners", min: 0, max: 200, rest: 0, step: 1, unit: " px" }, { kind: "slide", k: "shadow", name: "Shadow", min: 0, max: 60, rest: 0, step: 1, unit: " px" },
]
export const titles: Fill = (room, node) => {
  const d = room.desk; let shown = "", refresh = (_: Json) => {}
  const draw = () => {
    const l = d.sel?.kind === "layer" ? d.layer(d.sel.id) : undefined, page = l?.json.type === "html" && typeof l.json.html === "string" ? read(l.json.html) : undefined, plain = l?.json.type === "text"
    const key = l && (plain || page) ? `${l.id} ${page ? `${page.type} ${page.fields.length}` : "text"}` : ""
    if (key === shown) { if (key) refresh(l!.json); return }
    shown = key; node.replaceChildren(); if (!l || !key) return
    const a = d.core.answer!, now = () => d.layer(l.id)?.json ?? l.json, change = (c: Parameters<typeof write>[1]) => [step.set(`${l.address}.html`, write(String(now().html), c))]
    // A font is known once its name is whole, so it's tried when the field is left, and what was there stays when it can't be had.
    let typed: string | undefined; const list = el("datalist"); list.id = "fonts-here"; for (const f of new Set([...Object.keys((d.view.doc as unknown as { fonts?: Json }).fonts ?? {}), "Inter"])) { const o = el("option"); o.value = f; list.append(o) }
    const take: Hand<string> = { live: (v) => { typed = v }, done: () => {
      if (typed === undefined) return; const v = typed.trim(), was = String(now().font ?? ""); typed = undefined; if (v === was || v === "Inter" && !was) { font.set(was || "Inter"); return }
      void (async () => { const set = () => d.edit([step.set(`${l.address}.font`, v && v !== "Inter" ? v : null)]); if (set() || await room.bring?.(d.wants) && set()) return; const why = d.refused; font.set(was || "Inter"); room.say(`${v} can't be used`, why) })()
    } }, font = words("Font", take); font.el.querySelector("input")!.setAttribute("list", list.id); font.el.append(list)
    if (plain) {
      const say = words("Words", hand<string>(d, (v) => [step.set(`${l.address}.text`, v || " ")]), true), s = settings(d, text(Math.min(a.width, a.height)), (k, v) => [step.set(`${l.address}.${k}`, v)])
      node.append(section("Title", say.el, font.el, ...s.els)); refresh = (j) => { say.set(String(j.text ?? "")); font.set(String(j.font ?? "Inter")); s.set(j) }
    } else {
      const fields = page!.fields.map((f, i) => words(f.name, hand<string>(d, (v) => change({ field: i, text: v })), f.long)), colours = page!.colours.map((c) => well(c.name, hand<string>(d, (v) => change({ variable: c.variable, value: v })))), size = slider("Size", { min: 0.4, max: 2.5, step: 0.01, rest: 1 }, hand<number>(d, (v) => change({ size: v })))
      node.append(section(TITLES.find((t) => t.type === page!.type)?.name ?? "Title", ...fields.map((f) => f.el), font.el, size.el, ...colours.map((c) => c.el)))
      refresh = (j) => { const p = read(String(j.html)); if (!p) return; p.fields.forEach((f, i) => fields[i]?.set(f.text)); p.colours.forEach((c, i) => colours[i]?.set(c.value)); size.set(p.size); font.set(String(j.font ?? "Inter")) }
    }
    refresh(l.json)
  }
  return follow(d, draw)
}

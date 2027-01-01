// The inspector's part for effects: a list in the order they're laid, each with its settings. A row is dragged by its grip to another place.
import { step } from "../../../../../core/core.ts"
import { calm } from "../../../page/feel.ts"
import type { Json } from "../../../page/view.ts"
import { button, el, follow, hand, section, toggle } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { EFFECTS, effectsOf, targetOf } from "../fx.ts"
import { settings } from "../well.ts"

/** Which ones were folded by hand, until the page is closed. */
const folded = new Set<string>()
export const effects: Fill = (room, node) => {
  const d = room.desk; let shown = "", refresh = (_: ReadonlyArray<Json>) => {}
  const draw = () => {
    const t = targetOf(d), list = t ? effectsOf(t.json) : [], key = t && list.length ? `${t.kind} ${t.id} ${list.map((e) => e.type).join()}` : ""
    if (key === shown) { if (key) refresh(list); return }
    shown = key; node.replaceChildren(); if (!t || !key) return
    const put = (all: ReadonlyArray<Json>) => { const now = targetOf(d); if (now) d.edit([step.set(`${now.address}.effects`, all.length ? all : null)]) }, own = () => effectsOf(targetOf(d)?.json ?? {})
    const rows = list.map((e, i) => {
      const what = EFFECTS.find((x) => x.type === e.type), name = what?.name ?? String(e.type), id = `${t.id} ${i} ${e.type}`, at = `${t.address}.effects[${i}]`
      const s = settings(d, what?.params ?? [], (k, v) => [step.set(`${at}.${k}`, v)]), on = toggle(`Enable ${name}`, hand<boolean>(d, (v) => [step.set(`${at}.on`, v ? null : false)])), body = el("div", "fx-body", ...s.els)
      const grip = button(`Move ${name}`, () => {}, { icon: "grip", only: true }), fold = el("button", "fx-name", name), row = el("div", "fx", el("div", "fx-head", grip, fold, button(`Reset ${name}`, () => put(own().map((x, k) => k === i ? { type: x.type, ...(x.on === false ? { on: false } : {}) } : x)), { icon: "undo", only: true }), button(`Remove ${name}`, () => put(own().filter((_, k) => k !== i)), { icon: "bin", only: true }), on.el), body)
      grip.classList.add("fx-grip"); fold.type = "button"; const open = (o: boolean) => { fold.ariaExpanded = String(o); body.hidden = !o; if (o) folded.delete(id); else folded.add(id) }; fold.onclick = () => open(!!body.hidden); open(!folded.has(id))
      grip.onkeydown = (k) => { const to = k.key === "ArrowUp" ? i - 1 : k.key === "ArrowDown" ? i + 1 : -1; if (to < 0 || to >= own().length) return; k.preventDefault(); k.stopPropagation(); put(moved(own(), i, to)); (node.querySelectorAll(".fx-grip")[to] as HTMLElement | undefined)?.focus() }
      return { row, grip, set: (j: Json) => { s.set(j); on.set(j.on !== false); row.classList.toggle("off", j.on === false) } }
    })
    // While one is held, it follows the hand and the others make room.
    rows.forEach(({ row, grip }, i) => {
      grip.onpointerdown = (e) => {
        if (e.button || rows.length < 2) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); const boxes = rows.map((r) => r.row.getBoundingClientRect()), mine = boxes[i]!, y0 = e.clientY; let to = i; row.classList.add("held")
        grip.onpointermove = (m) => {
          const by = Math.min(Math.max(m.clientY - y0, boxes[0]!.top - mine.top), boxes.at(-1)!.bottom - mine.bottom), top = mine.top + by, bottom = mine.bottom + by; row.style.transform = `translateY(${by}px)`
          to = i; for (let k = 0; k < boxes.length; k++) { const mid = (boxes[k]!.top + boxes[k]!.bottom) / 2; if (k < i && top < mid) { to = k; break } if (k > i && bottom > mid) to = k }
          rows.forEach((r, k) => { if (k !== i) r.row.style.transform = k > i && k <= to ? `translateY(${-mine.height}px)` : k < i && k >= to ? `translateY(${mine.height}px)` : "" })
        }
        const end = () => { grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; for (const r of rows) { r.row.style.transition = "none"; r.row.style.transform = "" } row.classList.remove("held"); requestAnimationFrame(() => { for (const r of rows) r.row.style.transition = "" }); if (to !== i) { shown = ""; put(moved(own(), i, to)) } }
        grip.onpointerup = end; grip.onpointercancel = () => { to = i; end() }
      }
    })
    const all = section("Effects", el("div", `fx-list${calm() ? " calm" : ""}`, ...rows.map((r) => r.row))); node.append(all)
    refresh = (l) => rows.forEach((r, i) => { const j = l[i]; if (j) r.set(j) }); refresh(list)
  }
  return follow(d, draw)
}
const moved = <A>(all: ReadonlyArray<A>, from: number, to: number) => { const o = [...all], [x] = o.splice(from, 1); o.splice(to, 0, x!); return o }

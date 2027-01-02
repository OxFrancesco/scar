// The nodes of the grade, in the order they work, and what holds for the whole of the open one.
import { empty } from "../../ui/scenes.ts"
import { hold } from "../../page/feel.ts"
import { button, el, menu, nothing, slider, toggle } from "../kit.ts"
import { type CommandId, written } from "../commands.ts"
import { bare, type Grader, type Node } from "./grader.ts"

const titled = (name: string, c: CommandId) => `${name}  ${written(c)}`
const lutName = (x: string) => x.replace(/^.*[\\/]/, "").replace(/\.cube$/i, "").replace(/(^|-)([a-z])/g, (_, d: string, c: string) => `${d ? " " : ""}${c.toUpperCase()}`).replace(/ (And) /g, " and ")
/** What a node does, in a few words, for one without a name. */
const does = (n: Node) => [n.outside && "Outside", n.pick && "Qualifier", n.window && "Window", n.lut && lutName(n.lut), n.curves && "Curves", (n.lift || n.gamma || n.gain || n.offset) && "Wheels"].filter(Boolean).slice(0, 2).join(", ") || (bare(n) ? "" : "Corrector")

export const nodes = (g: Grader, node: HTMLElement) => {
  const list = el("ol", "nodes"), key = (label: string, c: CommandId, press: () => void) => { const b = button(label, press, { kind: "secondary" }); b.title = titled(label, c); return b }
  const add = el("div", "adds", el("span", "", "Add"), key("Serial", "node.serial", () => g.add({}, "after")), key("Parallel", "node.parallel", () => g.add({ join: "parallel" }, "after")), key("Layer", "node.layer", () => g.add({ join: "layer" }, "after")), key("Outside", "node.outside", () => g.outside()))
  const amount = slider("Amount", { min: 0, max: 1, step: 0.01, rest: 1 }, g.hand((n, v) => ({ ...n, amount: v }))), join = menu<"serial" | "parallel" | "layer">("Type", [["serial", "Serial"], ["parallel", "Parallel"], ["layer", "Layer"]], g.hand((n, v) => { const { join: _, ...rest } = n; return v === "serial" ? rest : { ...rest, join: v } })), outside = toggle("Invert key", g.hand((n, on) => ({ ...n, outside: on })))
  const table = el("span", "of"), without = button("Remove look", () => g.change(({ lut: _, ...n }) => n), { icon: "close", only: true }), look = el("div", "row", el("span", "quiet", "Look"), el("div", "pair", table, without))
  const reset = key("Reset node", "node.reset", () => g.change((n) => n.name ? { name: n.name } : {})), all = key("Reset all", "grade.reset", () => g.put([], 0)), versions = el("select", "menu"), fresh = button("New version", () => g.addVersion(), { icon: "add", only: true }), fewer = button("Delete version", () => g.removeVersion(), { icon: "bin", only: true }), version = el("div", "row", el("span", "quiet", "Version"), el("div", "pair", versions, fresh, fewer)), none = empty("wheels", "Move the playhead onto a clip to grade it."), body = el("div", "contents", el("div", "bar-row", el("h2", "", "Nodes"), (() => { const b = button("Delete node", () => g.remove(), { icon: "bin", only: true }); b.title = titled("Delete node", "node.remove"); return b })()), version, list, add, el("div", "part", amount.el, join.el, outside.el, look), el("div", "adds end", reset, all))
  node.append(none, body); const remove = body.querySelector<HTMLButtonElement>(".bar-row .btn")!
  fresh.title = titled("New version", "grade.version"); versions.ariaLabel = "Version"; versions.onchange = () => { g.useVersion(Number(versions.value)); versions.blur() }; let listed = 0
  let drawn = "", dragged = false
  const row = (n: Node, i: number) => {
    const name = el("input", "title"), eye = button("On", () => { const was = g.index; g.put(g.nodes.map((x, k) => k === i ? { ...x, off: !x.off } : x), was) }, { icon: "eye", only: true }), li = el("li", "", el("span", "num", String(i + 1)), name, eye)
    name.value = n.name ?? ""; name.placeholder = does(n) || "Node"; name.ariaLabel = `Name of node ${i + 1}`; name.spellcheck = false; name.readOnly = true; eye.ariaLabel = `Node ${i + 1}`; eye.ariaPressed = String(!n.off); eye.title = titled(n.off ? "Enable node" : "Disable node", "node.enable")
    li.classList.toggle("off", !!n.off); li.dataset.join = n.join ?? ""
    name.onkeydown = (e) => { if (name.readOnly) { if (e.key === "Enter") { e.preventDefault(); name.readOnly = false; name.select() } return } e.stopPropagation(); if (e.key === "Enter") name.blur(); else if (e.key === "Escape") { name.value = n.name ?? ""; name.blur() } }
    li.ondblclick = (e) => { if ((e.target as Element).closest(".btn")) return; name.readOnly = false; name.focus(); name.select() }; name.onblur = () => { if (name.readOnly) return; name.readOnly = true; const v = name.value.trim(); if (v !== (n.name ?? "")) g.put(g.nodes.map((x, k) => { const { name: _, ...rest } = x; return k !== i ? x : v ? { ...x, name: v } : rest }), i) }; name.onfocus = () => { if (g.index !== i) g.open(i) }
    let to = i
    hold(li, { down: (e) => { if ((e.target as Element).closest(".btn") || !name.readOnly) return false; to = i; if (g.index !== i) g.open(i); return undefined }, move: (_dx, dy) => { dragged = true; li.classList.add("held"); const h = li.offsetHeight + 2; to = Math.min(list.childElementCount - 1, Math.max(0, i + Math.round(dy / h))); li.style.transform = `translateY(${dy}px)`; [...list.children].forEach((c, k) => { if (c !== li) (c as HTMLElement).style.transform = k > i && k <= to ? `translateY(${-h}px)` : k < i && k >= to ? `translateY(${h}px)` : "" }) }, up: (_v, moved) => { dragged = false; if (moved && to !== i) { drawn = ""; g.carry(i, to) } else if (moved) { drawn = ""; g.tell() } } })
    return li
  }
  return g.on(() => {
    const t = g.target, n = g.node; none.hidden = !!t; body.hidden = !t; if (!t || dragged) return
    const now = JSON.stringify([t.who, g.nodes.map((x) => [x.name, x.off, x.join, does(x)])]); if (now !== drawn && !list.querySelector("input:not([readonly])")) { drawn = now; list.replaceChildren(...g.nodes.map(row)) }
    [...list.children].forEach((c, k) => { c.ariaCurrent = k === g.index ? "true" : null })
    const v = g.version; fewer.hidden = v.count < 2; if (listed !== v.count) { listed = v.count; versions.replaceChildren(...Array.from({ length: v.count }, (_, i) => { const o = el("option", "", `Version ${i + 1}`); o.value = String(i); return o })) } versions.value = String(v.at)
    amount.set(n.amount ?? 1); join.set(n.join ?? "serial"); join.off(g.index === 0); outside.set(!!n.outside); outside.el.hidden = !n.pick && !n.window; look.hidden = !n.lut; table.textContent = n.lut ? lutName(n.lut) : ""; reset.disabled = bare(n.name ? { ...n, name: "" } : n); all.disabled = !t.json.grade; remove.disabled = g.nodes.length < 2 && bare(n)
  })
}
export { lutName }

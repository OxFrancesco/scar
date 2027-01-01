// The Colour page: stills and looks on the left, the nodes on the right, and below the picture the clips, the wheels, curves, picks and windows, and the scopes.
import { button, el } from "../kit.ts"
import { command, type CommandId, written } from "../commands.ts"
import type { Fill, Page, Room } from "../room.ts"
import { curves } from "./curves.ts"
import { Gallery, looks, stills } from "./gallery.ts"
import { type Grader, graderOf, type Node, WINDOW } from "./grader.ts"
import { nodes } from "./nodes.ts"
import { over } from "./over.ts"
import { picks } from "./picks.ts"
import { scopes } from "./scopes.ts"
import { strip } from "./strip.ts"
import { wheels } from "./wheels.ts"
import { windows } from "./windows.ts"

type Part = (node: HTMLElement) => () => void
/** Tabs that stay where they were when the page comes back. */
const tabs = (names: ReadonlyArray<string>, state: { at: number }, fill: (i: number) => Part) => {
  const body = el("div", "tab"), row = el("div", "tabs", ...names.map((n, i) => { const b = el("button", "", n); b.type = "button"; b.role = "tab"; b.onclick = () => show(i); return b })); row.role = "tablist"; let off = () => {}
  const show = (i: number) => { off(); body.replaceChildren(); state.at = i; [...row.children].forEach((b, k) => { b.ariaSelected = String(k === i) }); off = fill(i)(body) }
  return { el: el("div", "tabbed", row, body), show, off: () => off() }
}
const beside = { at: 0 }, tool = { at: 0 }, seen = { scopes: true }, galleries = new WeakMap<Grader, Gallery>()
const galleryOf = (g: Grader) => { let x = galleries.get(g); if (!x) galleries.set(g, x = new Gallery(g)); return x }

const left: Fill = (room, node) => { node.classList.add("gallery"); const g = graderOf(room), t = tabs(["Stills", "Looks"], beside, (i) => (n) => i ? looks(g, n) : stills(g, galleryOf(g), n)); node.classList.add("grading"); node.append(t.el); t.show(beside.at); return t.off }
const side: Fill = (room, node) => { node.classList.add("grading"); return nodes(graderOf(room), node) }

/** Resolve's keys of its Color page. */
const keys = (g: Grader, gallery: Gallery, show: (tool: number) => void, scopesOn: () => void) => {
  const windowed = (shape: "round" | "box") => { g.add({ window: { shape, ...WINDOW } }, "after"); show(2) }, mask = (how: "grey" | "mask") => g.show({ mask: g.view.mask === how ? null : how })
  const from = (back: number) => { const t = g.target, all = g.items.filter((x) => x.clip), i = all.findIndex((x) => x.who === t?.who); if (!t || i < back) return false; g.give([t], g.gradeOf(all[i - back])); return true }
  const each = (f: (n: Node) => Node) => g.put(g.nodes.map(f), g.index), step = (by: number) => g.open((g.index + by + g.nodes.length) % g.nodes.length)
  const all: Partial<Record<CommandId, () => boolean | void>> = {
    "node.serial": () => g.add({}, "after"), "node.before": () => g.add({}, "before"), "node.append": () => g.add({}, "end"), "node.parallel": () => g.add({ join: "parallel" }, "after"), "node.layer": () => g.add({ join: "layer" }, "after"), "node.outside": () => g.outside(), "node.window": () => windowed("round"), "node.window.box": () => windowed("box"),
    "node.previous": () => step(-1), "node.next": () => step(1), "node.remove": () => g.remove(), "node.reset": () => g.change((n) => n.name ? { name: n.name } : {}), "grade.reset": () => g.put([], 0), "grade.reset.keep": () => each((n) => ({ ...(n.name ? { name: n.name } : {}), ...(n.join ? { join: n.join } : {}) })),
    "node.enable": () => g.put(g.nodes.map((n, i) => i === g.index ? { ...n, off: !n.off } : n), g.index), "node.enable.all": () => { const on = g.nodes.some((n) => !n.off); each((n) => ({ ...n, off: on })) },
    "grade.highlight": () => mask("grey"), "grade.highlight.mask": () => mask("mask"), "grade.still": () => void gallery.keep(), "grade.wipe": () => void gallery.compare(), "grade.wipe.invert": () => { gallery.turned = !gallery.turned; gallery.tell() }, "grade.still.next": () => void gallery.next(1), "grade.still.previous": () => void gallery.next(-1), "grade.scopes": scopesOn,
    "grade.last": () => from(1), "grade.last.two": () => from(2), "grade.version": () => g.addVersion(), "grade.version.default": () => g.useVersion(0), "grade.version.next": () => g.stepVersion(1), "grade.version.previous": () => g.stepVersion(-1), "grade.copy": () => { g.copied = g.gradeOf(g.target); g.tell() }, "grade.paste": () => { if (!g.copied) return false; paste(g); return true },
  }
  return Object.entries(all).map(([id, f]) => command(id as CommandId, f))
}
const paste = (g: Grader) => { const t = g.target; if (g.copied && t) g.give(g.chosen.size ? g.items.filter((x) => g.chosen.has(x.id)) : [t], g.copied) }

const below: Fill = (room: Room, node) => {
  const g = graderOf(room), gallery = galleryOf(g); node.classList.add("grading")
  const tip = (label: string, c: CommandId, icon: Parameters<typeof button>[2] & object, press: () => void) => { const b = button(label, press, { ...icon, only: true }); b.title = `${label}  ${written(c)}`; return b }
  const plain = tip("Without Grades", "grade.bypass", { icon: "eye" }, () => g.show({ plain: !g.view.plain })), wipe = tip("Compare With the Still", "grade.wipe", { icon: "wipe" }, () => void gallery.compare()), give = button("Use on All Chosen", () => g.give(g.items.filter((x) => g.chosen.has(x.id)), g.gradeOf(g.target)), { kind: "secondary" })
  const clips = el("div", "clips"), panels = el("div", "panels"), a = el("div", "wheeling"), t = tabs(["Curves", "Picked Colours", "Window"], tool, (i) => (n) => [curves, picks, windows][i]!(g, n)), c = el("div", "scoping"); clips.append(el("div", "row-of", give, tip("Keep a Still", "grade.still", { icon: "still" }, () => void gallery.keep()), wipe, plain)); panels.append(a, t.el, c); node.append(clips, panels)
  let offScopes: (() => void) | undefined; const scoped = () => { c.hidden = !seen.scopes; panels.classList.toggle("no-scopes", c.hidden); if (c.hidden) { offScopes?.(); offScopes = undefined; c.replaceChildren() } else offScopes ??= scopes(room, c) }
  const offs = [strip(g, clips), wheels(g, a), over(g, gallery), g.on(() => { plain.ariaPressed = String(g.view.plain); give.hidden = g.chosen.size < 2 }), gallery.on(() => { wipe.ariaPressed = String(gallery.wipe !== null); wipe.disabled = !gallery.all.length }), ...keys(g, gallery, t.show, () => { seen.scopes = !seen.scopes; scoped() })]
  t.show(tool.at); scoped(); return () => { for (const off of offs) off(); t.off(); offScopes?.(); g.leave() }
}
export const colour: Page = { id: "colour", name: "Colour", left, side, below }

// The Edit page: what can be put into the video on the left, a file by itself beside the film, the timeline below, and on the right everything about what's chosen.
import { type CommandId, run } from "../commands.ts"
import { el, follow } from "../kit.ts"
import type { Fill, Page } from "../room.ts"
import { PARTS } from "./parts/index.ts"
import { source } from "./source.ts"
import { TABS } from "./tabs/index.ts"

/** Tabs beside the picture. The one that was open last stays open. A video with words has them there too, first of all: that tab only makes room for the text. */
let open = ""
const TEXT = "Text", shows = new Set<(name: string) => void>()
/** Goes to a tab, now or when the page opens. */
export const showTab = (name: string) => { open = name; for (const f of shows) f(name) }
let asked = false
/** Does what only the Media tab can do, from whichever tab is open. */
export const inMedia = (id: CommandId) => () => { if (asked) return false; asked = true; try { showTab("Media"); return run(id) } finally { asked = false } }
const left: Fill = (room, node) => {
  const body = el("div", "tab"), row = el("div", "tabs"); let off = () => {}, now = "", names = ""; row.role = "tablist"
  const all = () => [...(room.desk.view.words.length ? [TEXT] : []), ...TABS.map((t) => t.name)]
  const show = (name: string) => {
    const n = all().includes(name) ? name : all()[0] ?? ""; for (const b of row.children) b.ariaSelected = String((b as HTMLElement).dataset.tab === n)
    if (n === now) return; off(); body.replaceChildren(); now = n; node.toggleAttribute("data-text", n === TEXT); off = TABS.find((t) => t.name === n)?.fill(room, body) ?? (() => {})
  }
  const lay = () => { const k = all().join(); if (k === names) return; names = k; row.replaceChildren(...all().map((n) => { const b = el("button", "", n); b.type = "button"; b.role = "tab"; b.dataset.tab = n; b.onclick = () => showTab(n); return b })); row.hidden = all().length < 2; show(open) }
  node.append(row, body); lay(); shows.add(show); const end = room.desk.on((k) => { if (k === "open" || k === "edit") lay() })
  return () => { shows.delete(show); end(); off(); node.removeAttribute("data-text") }
}
/** The inspector. Each part decides by itself whether it has anything to say about what's chosen, and hides otherwise. */
const side: Fill = (room, node) => {
  const d = room.desk, shut = el("p", "nothing"), offs = PARTS.map((fill) => { const own = el("div", "inspect"); node.append(own); return fill(room, own) }); node.prepend(shut)
  // What's on a locked track is shown, and can't be changed.
  const look = () => { const s = d.sel, i = s?.kind === "clip" ? d.clip(s.id)?.index : s?.kind === "layer" ? d.layer(s.id)?.index : s?.kind === "music" ? d.view.sounds.findIndex((x) => x.address === (s.id ?? d.view.music?.address)) : undefined, on = i !== undefined && i >= 0 && d.cutter.isShut(s!.kind === "clip" ? "clips" : s!.kind === "layer" ? "layers" : "audio", i); shut.hidden = !on; if (on) shut.textContent = "Its track is locked."; for (const x of node.querySelectorAll<HTMLElement>(":scope > .inspect")) x.inert = on }
  offs.push(follow(d, look)); return () => { for (const off of offs) off(); shut.remove() }
}

export const edit: Page = { id: "edit", name: "Edit", ...(TABS.length ? { left } : {}), source, ...(PARTS.length ? { side } : {}) }

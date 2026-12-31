// The Edit page: what can be put into the video on the left, the timeline below, and on the right everything about what's chosen.
import { el } from "../kit.ts"
import type { Fill, Page } from "../room.ts"
import { PARTS } from "./parts/index.ts"
import { TABS } from "./tabs/index.ts"

/** Tabs beside the picture. The one that was open last stays open. */
let open = 0
const left: Fill = (room, node) => {
  const body = el("div", "tab"), row = el("div", "tabs", ...TABS.map((t, i) => { const b = el("button", "", t.name); b.type = "button"; b.role = "tab"; b.onclick = () => show(i); return b })); row.role = "tablist"
  let off = () => {}
  const show = (i: number) => { off(); body.replaceChildren(); open = i; [...row.children].forEach((b, k) => { b.ariaSelected = String(k === i) }); off = TABS[i]?.fill(room, body) ?? (() => {}) }
  node.append(...(TABS.length > 1 ? [row] : []), body); show(Math.min(open, TABS.length - 1)); return () => off()
}
/** The inspector. Each part decides by itself whether it has anything to say about what's chosen, and hides otherwise. */
const side: Fill = (room, node) => { const offs = PARTS.map((fill) => { const own = el("div", "inspect"); node.append(own); return fill(room, own) }); return () => { for (const off of offs) off() } }

export const edit: Page = { id: "edit", name: "Edit", ...(TABS.length ? { left } : {}), ...(PARTS.length ? { side } : {}) }

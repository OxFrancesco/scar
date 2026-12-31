// A short list of things to do, where the pointer is or under a button. It opens at once, and Escape or a press beside it closes it.
import { type Icon } from "../ui/icons.ts"
import { el, icon } from "./kit.ts"

export interface Choice { readonly label: string; readonly icon?: Icon; readonly keys?: string; readonly remove?: boolean; readonly off?: boolean; readonly run: () => void }
export const choices = (x: number, y: number, all: ReadonlyArray<Choice | "line">, label = "") => {
  const box = el("div", "choices-at"), from = document.activeElement as HTMLElement | null; box.role = "menu"; box.popover = "auto"; if (label) box.ariaLabel = label
  for (const c of all) {
    if (c === "line") { box.append(el("hr")); continue }
    const b = el("button", c.remove ? "del" : "", c.icon ? icon(c.icon) : null, el("span", "", c.label), c.keys ? el("kbd", "num", c.keys) : null); b.type = "button"; b.role = "menuitem"; b.disabled = !!c.off; b.onclick = () => { box.hidePopover(); c.run() }; box.append(b)
  }
  const items = () => [...box.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")]
  box.onkeydown = (e) => { const l = items(), i = l.indexOf(document.activeElement as HTMLButtonElement); if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); l[(i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length]?.focus() } e.stopPropagation() }
  box.addEventListener("toggle", (e) => { if ((e as ToggleEvent).newState === "closed") { const mine = !document.activeElement || document.activeElement === document.body || box.contains(document.activeElement); box.remove(); if (mine) from?.focus?.({ preventScroll: true }) } })
  document.body.append(box); box.showPopover(); const r = box.getBoundingClientRect(); box.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`; box.style.top = `${Math.max(8, y + r.height > innerHeight - 8 ? y - r.height : y)}px`; items()[0]?.focus({ preventScroll: true })
}
/** The same under a button. */
export const under = (b: HTMLElement, all: ReadonlyArray<Choice | "line">) => { const r = b.getBoundingClientRect(); choices(r.left, r.bottom + 4, all, b.ariaLabel ?? b.textContent ?? "") }

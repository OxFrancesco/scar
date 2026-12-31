// A row of the inspector for a value that can move: drag or type it, set and find its keys, and put it back.
import type { Desk } from "../../../page/desk.ts"
import type { Step } from "../../../../../core/core.ts"
import { type Range, button, el, hand, number } from "../../kit.ts"
import { type Chosen, type Dial, NAMES, RESTS, chosenOf, goKey, keyHere, keyed, keysOf, movesOf, nextKey, resetting, setting, touched } from "./moving.ts"

export interface Row { readonly el: HTMLElement; readonly show: (c: Chosen) => void }
/** Shows it only when it does something. It keeps its place, so nothing jumps. */
export const quietly = (b: HTMLButtonElement, off: boolean) => { if (b.disabled !== off) b.disabled = off }

/** `from` and `to` turn the value into what's shown and back. */
export const dial = (d: Desk, k: Dial, r: Omit<Range, "rest">, o: { readonly name?: string; readonly also?: (c: Chosen, v: number) => Partial<Record<Dial, number>> } = {}): Row => {
  const name = o.name ?? NAMES[k], now = (f: (c: Chosen) => void) => { const c = chosenOf(d); if (c) f(c) }
  const n = number(name, { ...r, rest: RESTS[k] }, hand(d, (v) => { const c = chosenOf(d); touched.dial = k; return c ? setting(d, c, { [k]: v, ...o.also?.(c, v) }) : [] }))
  const before = button(`${name}, key before`, () => now((c) => void goKey(d, c, -1, [k])), { icon: "back", only: true }), after = button(`${name}, next key`, () => now((c) => void goKey(d, c, 1, [k])), { icon: "next", only: true })
  const key = button(`${name}, key`, () => now((c) => { touched.dial = k; d.edit(keyed(d, c, k)) }), { icon: "key", only: true }), reset = button(`Reset ${name.toLowerCase()}`, () => now((c) => void d.edit(resetting(c, [k]))), { icon: "reset", only: true })
  key.classList.add("keyed")
  return { el: el("div", "dial", n.el, el("div", "keying", before, key, after), reset), show: (c) => {
    n.set(c.pose.values[k]); const has = keysOf(c, k).length > 0; key.ariaPressed = String(keyHere(d, c, k) >= 0); key.classList.toggle("has", has)
    quietly(before, !has || nextKey(d, c, -1, [k]) === undefined); quietly(after, !has || nextKey(d, c, 1, [k]) === undefined); quietly(reset, movesOf(c)[k] === undefined)
  } }
}

const shut = new Map<string, boolean>()
/** A part of the inspector that opens and closes by its name. `reset` puts all of it back. */
export const fold = (name: string, open: boolean, reset: { readonly on: (c: Chosen) => boolean; readonly steps: (c: Chosen) => ReadonlyArray<Step>; readonly desk: Desk } | undefined, ...children: ReadonlyArray<HTMLElement>) => {
  const title = el("button", "", name), body = el("div", "rows", ...children), back = reset && button(`Reset ${name.toLowerCase()}`, () => { const c = chosenOf(reset.desk); if (c) reset.desk.edit(reset.steps(c)) }, { icon: "reset", only: true }), box = el("section", "part fold", el("h2", "", title, back)); title.type = "button"
  const set = (o: boolean) => { title.ariaExpanded = String(o); body.hidden = !o }; title.onclick = () => { const o = title.ariaExpanded !== "true"; shut.set(name, !o); set(o) }
  box.append(body); set(shut.has(name) ? !shut.get(name) : open)
  return { el: box, body, open: () => title.ariaExpanded === "true", unfold: () => { shut.set(name, false); set(true) }, show: (c: Chosen) => { if (back) quietly(back, !reset!.on(c)) } }
}

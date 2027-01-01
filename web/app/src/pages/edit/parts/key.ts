// The green screen: its colour picked from the picture, how much goes, and clean edges.
import { Effect } from "effect"
import { step } from "../../../../../core/core.ts"
import { button, el, follow, hand, section, toggle } from "../../kit.ts"
import type { Fill, Room } from "../../room.ts"
import { KEY, type Target, targetOf } from "../fx.ts"
import { settings, well } from "../well.ts"

const REST = "#00c853", hexOf = (c: readonly number[]) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`
const colourAt = (room: Room, x: number, y: number) => Effect.runPromise(room.pictures.ask("colour", { x, y })).catch(() => null)
/** Looks along the edges of the picture for a screen, and starts with its colour. */
export const addKey = async (room: Room, t: Target) => {
  const all = await Promise.all([[0.03, 0.06], [0.97, 0.06], [0.03, 0.4], [0.97, 0.4], [0.3, 0.04], [0.7, 0.04]].map(([x, y]) => colourAt(room, x!, y!))), strong = (c: readonly number[]) => (Math.max(c[1]!, c[2]!) - Math.max(c[0]!, Math.min(c[1]!, c[2]!))) / 255
  // The one in the middle of those that are green or blue: neither the lightest corner nor the darkest.
  const found = all.filter((c): c is readonly [number, number, number] => !!c && strong(c) > 0.12).sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]), c = found[found.length >> 1]
  return room.desk.edit([step.set(`${t.address}.key`, { color: c ? hexOf(c) : REST })], { sel: { kind: t.kind, id: t.id } })
}

export const key: Fill = (room, node) => {
  const d = room.desk; let shown = "", refresh = () => {}, stop = () => {}
  /** The next click on the picture says the colour. The picture shows as it was filmed until then. */
  const pick = (t: Target, press: HTMLElement) => {
    stop(); const stage = document.querySelector<HTMLElement>(".picture"), film = stage?.querySelector("canvas.film"); if (!stage || !film) return
    const over = el("div", "picking"), ring = el("i"); over.append(ring); stage.append(over); press.ariaPressed = "true"; room.pictures.tell("bare", { on: true }); let busy = false, next: PointerEvent | undefined, colour: string | undefined
    const at = (e: PointerEvent) => { const r = film.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const }
    const look = async (e: PointerEvent) => { const [x, y] = at(e); ring.style.transform = `translate(${x * stage.clientWidth}px, ${y * stage.clientHeight}px)`; if (busy) { next = e; return } busy = true; const c = await colourAt(room, x, y); busy = false; if (c) { colour = hexOf(c); ring.style.setProperty("--picked", colour); ring.classList.add("on") } if (next) { const n = next; next = undefined; void look(n) } }
    const keys = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); stop() } }
    stop = () => { stop = () => {}; over.remove(); press.ariaPressed = "false"; removeEventListener("keydown", keys, true); room.pictures.tell("bare", { on: false }) }
    addEventListener("keydown", keys, true); over.onpointermove = (e) => void look(e)
    over.onpointerdown = (e) => { e.stopPropagation(); e.preventDefault(); void colourAt(room, ...at(e)).then((c) => { stop(); if (c) d.edit([step.set(`${t.address}.key.color`, hexOf(c))]) }) }
  }
  const draw = () => {
    const t = targetOf(d), k = t?.json.key as Record<string, unknown> | undefined, id = t && k ? `${t.kind} ${t.id}` : ""
    if (id === shown) { if (id) refresh(); return }
    shown = id; stop(); node.replaceChildren(); if (!t || !k) return
    const at = `${t.address}.key`, now = () => (targetOf(d)?.json.key ?? {}) as Record<string, unknown>
    const colour = well("Key colour", hand<string>(d, (v) => [step.set(`${at}.color`, v)])), s = settings(d, KEY, (n, v) => [step.set(`${at}.${n}`, v)]), mask = toggle("Show mask", hand<boolean>(d, (v) => [step.set(`${at}.view`, v ? "mask" : null)])), on = toggle("Enable green screen", hand<boolean>(d, (v) => [step.set(`${at}.on`, v ? null : false)]))
    const from = button("Pick from viewer", () => { if (from.ariaPressed === "true") stop(); else pick(t, from) }, { kind: "secondary" })
    const head = el("div", "fx-head", el("h2", "", "Green screen"), button("Reset green screen", () => d.edit([step.set(at, { color: now().color ?? REST })]), { icon: "undo", only: true }), button("Remove green screen", () => d.edit([step.set(at, null)]), { icon: "bin", only: true }), on.el), body = el("div", "fx-body", colour.el, from, ...s.els, mask.el), all = section("", head, body); all.querySelector("h2:empty")?.remove(); node.append(all)
    refresh = () => { const j = now(); colour.set(String(j.color ?? REST)); s.set(j); mask.set(j.view === "mask"); on.set(j.on !== false); all.classList.toggle("off", j.on === false) }; refresh()
  }
  const off = follow(d, draw); return () => { stop(); off() }
}

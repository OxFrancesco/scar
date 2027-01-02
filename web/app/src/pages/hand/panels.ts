// What opens over the timeline on a small screen: one thing at a time, large enough for a thumb, with the picture in sight. Most of it is what the wide
// pages have, laid out again. `index.ts` has the bar that opens these.
import { step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { loop, wake } from "../../page/feel.ts"
import { clock } from "../../page/picture.ts"
import { itemsOf } from "../../services/Pool.ts"
import { curves } from "../colour/curves.ts"
import { looks } from "../colour/gallery.ts"
import { type Grader, REST, graderOf } from "../colour/grader.ts"
import { VALUES, wheels } from "../colour/wheels.ts"
import { effects as chosenEffects } from "../edit/parts/effects.ts"
import { key } from "../edit/parts/key.ts"
import { letters } from "../edit/parts/letters.ts"
import { type Dial, chosenOf, mode, setting } from "../edit/parts/moving.ts"
import { sound } from "../edit/parts/sound.ts"
import { titles as words } from "../edit/parts/titles.ts"
import { BLENDS, type Mask, maskOf } from "../edit/parts/transform.ts"
import { transition } from "../edit/parts/transition.ts"
import { thumb, use } from "../edit/stock.ts"
import { effectsOf } from "../edit/tabs/effects.ts"
import { titles } from "../edit/tabs/titles.ts"
import { type Hand, button, choose, el, follow, hand, icon, menu, nothing, number, slider, toggle } from "../kit.ts"
import type { Fill, Room } from "../room.ts"
import { Recorder } from "../sound/record.ts"
import { stateOf } from "../sound/state.ts"

export interface Panel { readonly name: string; readonly tabs: ReadonlyArray<readonly [string, Fill]>; /** It's about what's chosen, and goes with that. */ readonly own?: boolean }
const all = (...fills: ReadonlyArray<Fill>): Fill => (room, node) => { const offs = fills.map((f) => { const at = el("div"); node.append(at); return f(room, at) }); return () => { for (const f of offs) f() } }
const graded = (f: (g: Grader, node: HTMLElement) => () => void, look = ""): Fill => (room, node) => { const at = el("div", look); node.append(at); return f(graderOf(room), at) }

// ---- where things are, by sliders
interface Move { readonly k: Dial; readonly name: string; readonly min: number; readonly max: number; readonly step: number; readonly rest: number; readonly digits: number; readonly unit?: string; /** The numbers on the slider are so many times smaller than those in the timeline. */ readonly by?: (d: Desk) => number }
const wide = (d: Desk) => (d.core.answer?.width ?? 100) / 100, tall = (d: Desk) => (d.core.answer?.height ?? 100) / 100
const moves = (list: ReadonlyArray<Move>): Fill => ({ desk: d }, node) => {
  const own = list.map((m) => ({ m, c: slider(m.name, m, hand<number>(d, (v) => { const c = chosenOf(d); return c ? setting(d, c, { [m.k]: v * (m.by?.(d) ?? 1) }) : [] })) })); node.append(...own.map((x) => x.c.el))
  const show = () => { const c = chosenOf(d); for (const { m, c: s } of own) { s.off(!c); if (c) s.set(c.pose.values[m.k] / (m.by?.(d) ?? 1)) } }, off = follow(d, show), time = d.on((k) => { if (k === "time") show() }); return () => { off(); time() }
}
const MOVE: ReadonlyArray<Move> = [
  { k: "scale", name: "Scale", min: 0.1, max: 4, step: 0.01, rest: 1, digits: 2 }, { k: "rotation", name: "Rotation", min: -180, max: 180, step: 1, rest: 0, digits: 0, unit: "°" },
  { k: "x", name: "Left and right", min: -100, max: 100, step: 0.5, rest: 0, digits: 0, unit: "%", by: wide }, { k: "y", name: "Up and down", min: -100, max: 100, step: 0.5, rest: 0, digits: 0, unit: "%", by: tall },
]
const CROP: ReadonlyArray<Move> = ([["cropTop", "Top", tall], ["cropBottom", "Bottom", tall], ["cropLeft", "Left", wide], ["cropRight", "Right", wide]] as const).map(([k, name, by]) => ({ k, name, min: 0, max: 90, step: 0.5, rest: 0, digits: 0, unit: "%", by }))
const blend: Fill = (room, node) => {
  const d = room.desk, mode = menu("Blend", BLENDS, hand<string>(d, (v) => { const c = chosenOf(d); return c ? [step.set(`${c.address}.blend`, v === "normal" ? null : v)] : [] })), at = el("div"); node.append(at, mode.el)
  const off = moves([{ k: "opacity", name: "Opacity", min: 0, max: 100, step: 1, rest: 100, digits: 0, unit: "%", by: () => 0.01 }])(room, at), shown = follow(d, () => { const c = chosenOf(d); mode.el.hidden = c?.list !== "layers"; mode.set((c?.json.blend ?? "normal") as never) }); return () => { off(); shown() }
}

/** What of it shows. Where that is and how large comes from the handles on the picture. */
const mask: Fill = ({ desk: d }, node) => {
  const put = (next: (m: Mask) => Mask | null) => { const c = chosenOf(d), m = c && maskOf(c); return c && m ? [step.set(`${c.address}.mask`, next(m))] : [] }, without = (m: Mask, k: keyof Mask) => { const { [k]: _, ...rest } = m; return rest as Mask }
  const shape = choose("Shape", [["none", "None"], ["rectangle", "Rectangle"], ["ellipse", "Ellipse"]], hand<string>(d, (v) => { const c = chosenOf(d); if (!c) return []; const { points: _, radius: _r, ...rest } = maskOf(c) ?? {} as Mask; return [step.set(`${c.address}.mask`, v === "none" ? null : { ...rest, shape: v })] }))
  const long = (d.core.answer?.height ?? 1080) / 4, round = slider("Corners", { min: 0, max: long, step: 1, rest: 0, digits: 0, unit: " px" }, hand<number>(d, (v) => put((m) => v ? { ...m, radius: v } : without(m, "radius")))), soft = slider("Softness", { min: 0, max: long, step: 1, rest: 0, digits: 0, unit: " px" }, hand<number>(d, (v) => put((m) => v ? { ...m, soft: v } : without(m, "soft"))))
  const invert = toggle("Invert", hand<boolean>(d, (v) => put((m) => v ? { ...m, invert: true } : without(m, "invert")))); node.append(shape.el, round.el, soft.el, invert.el)
  const off = follow(d, () => { const c = chosenOf(d), m = c && maskOf(c), was = mode.is; mode.is = m ? "mask" : "move"; if (was !== mode.is) queueMicrotask(() => d.tell("sel")); shape.set((m?.shape ?? "none") as never); round.el.hidden = m?.shape !== "rectangle"; for (const x of [soft, invert]) x.el.hidden = !m; round.set(m?.radius ?? 0); soft.set(m?.soft ?? 0); invert.set(!!m?.invert) })
  return () => { off(); mode.is = "move"; d.tell("sel") }
}

// ---- colour
const values = (ids: ReadonlyArray<string>) => graded((g, node) => {
  const own = VALUES.filter((v) => ids.includes(v.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map((v) => ({ id: v.id, c: slider(v.name === "Temp" ? "Temperature" : v.name, { min: v.id === "exposure" ? -3 : v.min, max: v.id === "exposure" ? 3 : v.id === "contrast" || v.id === "saturation" ? 2 : v.max, step: v.step, rest: REST[v.id], digits: v.step >= 1 ? 0 : 2 }, g.hand((n, x: number) => ({ ...n, [v.id]: x }))) }))
  const none = nothing("Move the playhead onto a clip to grade it."), box = el("div", "", ...own.map((x) => x.c.el)); node.append(none, box)
  return g.on(() => { none.hidden = !!g.target; box.hidden = !g.target; for (const { id, c } of own) c.set(g.node[id] ?? REST[id]) })
})
/** The same grade on every clip. */
const everywhere = graded((g, node) => { const b = button("Apply to all clips", () => { const t = g.target; if (t) g.give(g.items.filter((x) => x.clip), g.gradeOf(t)) }, { kind: "secondary" }); node.append(b); return g.on(() => { b.hidden = !g.target || g.items.filter((x) => x.clip).length < 2 }) })
const filters = graded((g, node) => {
  const much = slider("Strength", { min: 0, max: 100, step: 1, rest: 100, digits: 0, unit: "%" }, g.hand((n, v: number) => ({ ...n, amount: v / 100 }))), grid = el("div"); node.append(much.el, grid)
  const off = looks(g, grid), shown = g.on(() => { much.el.hidden = !g.node.lut; much.set((g.node.amount ?? 1) * 100) }); return () => { off(); shown() }
})

// ---- time
/** A clip is chosen with the sound it was filmed with, as by a press on a wide timeline. */
export const withSound = (d: Desk) => { if (d.cutter.picked.size) d.cutter.pick([...d.cutter.picked]); return d.cutter }
const RATES = [0.25, 0.5, 1, 1.5, 2, 4]
const speed: Fill = ({ desk: d }, node) => {
  // A change moves everything after it, so the timeline gets it when the finger lifts.
  let want = 1; const go = (v: number) => { const c = d.chosen; if (c && Math.abs(v - rate()) > 1e-3 && !withSound(d).speed(v, true)) show() }, rate = () => typeof d.chosen?.json.speed === "number" ? d.chosen.json.speed : 1
  const s = slider("Speed", { min: 0.25, max: 4, step: 0.05, rest: 1, digits: 2, unit: "×" }, { live: (v) => { want = v }, done: () => go(want) }), few = el("div", "few", ...RATES.map((r) => { const b = button(`${r}×`, () => go(r), { kind: "secondary" }); b.dataset.rate = String(r); return b })); node.append(s.el, few)
  const show = () => { const r = rate(); s.set(r); for (const b of few.querySelectorAll("button")) b.ariaPressed = String(+b.dataset.rate! === r) }; return follow(d, show)
}
/** Other footage in the same place, as far as the file has any. */
const slip: Fill = ({ desk: d }, node) => {
  const now = () => { const c = d.chosen; if (!c?.src) return undefined; const long = d.facts.get(c.src)?.seconds, out = Number.isFinite(c.out) ? c.out : long; return long && out ? { c, room: long - (out - c.in), long: out - c.in } : undefined }, round = (x: number) => Math.round(x * 1000) / 1000
  let box: HTMLElement | undefined, had = ""; const none = nothing("This clip already shows all of its file."); node.append(none); let show = (_: number) => {}
  return follow(d, () => {
    const n = now(), key = n && n.room > 0.04 ? `${n.c.id} ${n.room.toFixed(2)}` : ""; none.hidden = !!key
    if (key !== had) { had = key; box?.remove(); box = undefined; if (n && key) { const s = slider("Starts at", { min: 0, max: round(n.room), step: 0.01, rest: 0, digits: 2, unit: " s" }, hand<number>(d, (v) => { const x = now(); return x ? [step.set(`${x.c.address}.in`, round(v)), step.set(`${x.c.address}.out`, round(v + x.long))] : [] })); node.append(box = s.el); show = s.set } }
    if (n && key) show(n.c.in)
  })
}

// ---- pictures, sound and stickers
const SHAPES = [["9:16", 9, 16], ["4:5", 4, 5], ["1:1", 1, 1], ["16:9", 16, 9]] as const
const shape: Fill = ({ desk: d }, node) => {
  const set: Hand<string> = { live: (v) => { const s = SHAPES.find(([n]) => n === v), a = d.core.answer; if (!s || !a) return; const short = Math.min(a.width, a.height), [, w, h] = s, k = short / Math.min(w, h), even = (x: number) => 2 * Math.round(x / 2); d.edit([step.set("size", [even(w * k), even(h * k)])]) }, done: () => {} }
  const c = choose("Shape", SHAPES.map(([n]) => [n, n] as const), set); c.el.classList.add("shapes"); c.el.querySelectorAll("button").forEach((b, i) => { const f = el("i"); f.style.aspectRatio = `${SHAPES[i]![1]} / ${SHAPES[i]![2]}`; b.prepend(f) }); node.append(c.el)
  return follow(d, () => { const a = d.core.answer; if (a) c.set((SHAPES.find(([, w, h]) => Math.abs(a.width / a.height - w / h) < 0.01)?.[0] ?? "") as never) })
}
const STICKERS = [..."😀😂🥹😍🤩😎🥳😭😱🤯🙄😴👍👏🙌🙏💪👀🫶❤️🔥✨⭐💯🎉🎬📸🎧🎯💡✅❌❗❓➡️⬇️📍🚀🌍☀️🌙🌈🍕☕🍿🏆💰🛒".matchAll(/\p{Emoji}\ufe0f?/gu)].map(([x]) => x)
const stickers: Fill = (room, node) => {
  const d = room.desk, grid = el("div", "stickers", ...STICKERS.map((x) => { const b = el("button", "", x); b.type = "button"; b.onclick = () => void put(x); return b })); node.append(grid)
  const put = async (x: string) => {
    if (!await d.letters()) return room.say("Font failed to load", "Check the connection and try again."); const a = d.core.answer; if (!a) return; const s = Math.round(Math.min(a.width, a.height) * 0.28)
    if (!d.cutter.put({ type: "html", html: `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:${Math.round(s * 0.78)}px;line-height:1">${x}</div>`, box: [Math.round((a.width - s) / 2), Math.round((a.height - s) / 2), s, s] }, d.time, 3)) room.say("The sticker can't be added", d.refused)
  }; return () => {}
}
/** The project's files. A tap puts one over the picture, or in place of the chosen clip. */
const media = (how: "top" | "replace"): Fill => (room, node) => {
  const d = room.desk, grid = el("div", "tiles"), none = nothing("Imported clips appear here."), cells = new Map<string, { el: HTMLElement; cv: HTMLCanvasElement }>(), bring = button("Import", () => room.pool.choose("master"), { icon: "bring", kind: "secondary" }); node.append(bring, none, grid)
  const take = (src: string) => {
    if (how === "top") return void use(room, "top", [src])
    const c = d.chosen, f = room.pool.known(src)?.facts; if (!c || !f) return; const len = c.out - c.in, long = f.seconds ?? 0
    d.edit([step.set(c.address, f.kind === "picture" ? (({ in: _i, out: _o, speed: _s, struck: _k, ...rest }) => ({ ...rest, src, duration: Math.round((Number.isFinite(len) ? len : 4) * 1000) / 1000 }))(c.json as Record<string, unknown>) : (({ duration: _d, struck: _k, ...rest }) => ({ ...rest, src, in: 0, out: Math.round(Math.min(long, Number.isFinite(len) ? len : long) * 1000) / 1000 }))(c.json as Record<string, unknown>))])
  }
  const fill = () => { const list = itemsOf(d.view.doc).filter((i) => !i.sub && (how === "top" || room.pool.known(i.src)?.facts.kind !== "sound")); none.hidden = !!list.length; for (const i of list) if (!cells.has(i.src)) { const cv = el("canvas"), b = el("button", "tile", cv, el("span", "", i.name)); b.type = "button"; b.onclick = () => take(i.src); cells.set(i.src, { el: b, cv }); grid.append(b) } for (const [src, c] of cells) if (!list.some((i) => i.src === src)) { c.el.remove(); cells.delete(src) } wake() }
  const draw = loop(() => { for (const [src, c] of cells) thumb(room, c.cv, src, Math.min(1, (room.pool.known(src)?.facts.seconds ?? 0) / 2), false); return false }), off = d.on((k) => { if (k === "edit" || k === "files" || k === "open") fill() }); fill(); return () => { off(); draw() }
}
/** Somebody speaks over the video, and can read what they want to say. */
const voice: Fill = (room, node) => {
  const d = room.desk, r = new Recorder(d, stateOf(d), room), go = el("button", "recording"), time = el("b", "num"), text = el("textarea", "script"), pace = number("Reading speed", { min: 1, max: 10, step: 1, rest: 4, digits: 0 }, { live: (v) => { rate = v }, done: () => {} }); let rate = 4, from = 0
  go.type = "button"; text.placeholder = "Script"; text.ariaLabel = "Script"; text.onkeydown = (e) => { if (e.key !== "Escape") e.stopPropagation() }; try { text.value = localStorage.getItem("scar script") ?? "" } catch { /* Private windows have none. */ } text.oninput = () => { try { localStorage.setItem("scar script", text.value) } catch { /* The same. */ } show() }
  const show = () => { const on = r.state === "on"; go.ariaLabel = on ? "Stop" : "Record"; go.ariaPressed = String(on); go.disabled = r.state === "asking"; go.replaceChildren(icon(on ? "stop" : "voice")); text.readOnly = on; text.classList.toggle("read", on); pace.el.hidden = !text.value.trim(); if (on) { from = d.time; text.scrollTop = 0 } wake() }
  go.onclick = () => void r.toggle(); node.append(text, pace.el, el("div", "take", go, time)); pace.set(rate)
  const off = r.on(show), roll = loop(() => { const on = r.state === "on"; time.textContent = clock(on ? d.time - from : 0); if (on) text.scrollTop = Math.max(0, (d.time - from) * rate * 4 - 20); return on }); show(); return () => { off(); roll(); r.close() }
}
const WAYS = [["", "None"], ["fade", "Fade"], ["rise", "Rise"], ["drop", "Drop"], ["left", "Left"], ["right", "Right"], ["pop", "Pop"]] as const
const inOut: Fill = ({ desk: d }, node) => {
  const at = () => d.sel?.kind === "layer" ? d.layer(d.sel.id) : undefined, nameOf = (v: unknown) => typeof v === "string" ? v : v && typeof v === "object" ? String((v as { type?: unknown }).type ?? "") : ""
  const own = (["enter", "exit"] as const).map((k) => ({ k, c: choose(k === "enter" ? "In" : "Out", WAYS, hand<string>(d, (v) => { const l = at(); return l ? [step.set(`${l.address}.${k}`, v || null)] : [] })) })); node.append(...own.flatMap(({ k, c }) => [el("h3", "", k === "enter" ? "In" : "Out"), c.el])); for (const { c } of own) c.el.classList.add("ways")
  return follow(d, () => { const l = at(); for (const { k, c } of own) c.set(nameOf(l?.json[k]) as never) })
}
const volume: Fill = (room, node) => sound(room, node)

export const PANELS = {
  text: { name: "Text", tabs: [["Text", titles]] }, edit: { name: "Edit", tabs: [["Edit", all(words, letters)]], own: true }, inout: { name: "Animation", tabs: [["Animation", inOut]], own: true },
  adjust: { name: "Adjust", tabs: [["Light", all(values(["exposure", "contrast", "highlights", "shadows"]), everywhere)], ["Colour", all(values(["temperature", "tint", "saturation", "hue"]), everywhere)], ["Wheels", graded(wheels, "grading wheeling")], ["Curves", graded(curves, "grading curving")]] },
  filters: { name: "Filters", tabs: [["Filters", all(filters, everywhere)]] }, effects: { name: "Effects", tabs: [["Effects", effectsOf("effects")], ["On this clip", all(chosenEffects, (room, node) => { const n = nothing("Effects you add appear here."); node.append(n); return follow(room.desk, () => { const c = chosenOf(room.desk); n.hidden = !!(c?.json.effects as ReadonlyArray<unknown> | undefined)?.length }) })]] },
  cross: { name: "Transitions", tabs: [["Transitions", effectsOf("transitions")], ["Settings", all(transition, (room, node) => { const n = nothing("Select a clip that comes in with a transition."); node.append(n); return follow(room.desk, () => { n.hidden = !!room.desk.chosen?.json.transition }) })]] }, speed: { name: "Speed", tabs: [["Speed", speed]], own: true }, volume: { name: "Volume", tabs: [["Volume", volume]], own: true }, slip: { name: "Slip", tabs: [["Slip", slip]], own: true },
  move: { name: "Transform", tabs: [["Transform", moves(MOVE)]], own: true }, crop: { name: "Crop", tabs: [["Crop", moves(CROP)]], own: true }, blend: { name: "Opacity", tabs: [["Opacity", blend]], own: true }, mask: { name: "Mask", tabs: [["Mask", mask]], own: true }, screen: { name: "Green screen", tabs: [["Green screen", key]], own: true },
  shape: { name: "Shape", tabs: [["Shape", shape]] }, stickers: { name: "Stickers", tabs: [["Stickers", stickers]] }, overlay: { name: "Overlay", tabs: [["Overlay", media("top")]] }, replace: { name: "Replace", tabs: [["Replace", media("replace")]], own: true }, voice: { name: "Voice", tabs: [["Voice", voice]] },
} satisfies Record<string, Panel>
export type PanelId = keyof typeof PANELS
export type { Room }

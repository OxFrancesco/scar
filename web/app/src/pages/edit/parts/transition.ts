// The inspector's part for how a clip comes in, and Resolve's keys that put a transition on the nearest cut.
import { step } from "../../../../../core/core.ts"
import { button, el, follow, hand, menu, section, slider } from "../../kit.ts"
import { command } from "../../commands.ts"
import type { Fill } from "../../room.ts"
import { EASES, TRANSITIONS, addTransition, cuts, roomAt, transitionOf } from "../fx.ts"

/** The one the keys put in: the last one that was chosen, and a cross dissolve before that. */
let usual = "fade"
export const chose = (type: string) => { usual = type }
export const transition: Fill = (room, node) => {
  const d = room.desk; let shown = "", refresh = () => {}
  const offs = [command("transition", () => d.cutter.transition(undefined, { type: usual })), command("transition.video", () => d.cutter.transition("video", { type: usual }))]
  const draw = () => {
    const c = d.chosen, t = c && transitionOf(c.json), piece = c && cuts(d.view).find((p) => p.clip.id === c.id), way = t && TRANSITIONS.find((w) => w.type === t.type), id = t && piece ? `${c.id} ${t.type} ${roomAt(d.view, piece).toFixed(2)}` : ""
    // While its length is held, the room for it changes, and the slider has to stay in the hand.
    if (id === shown || id && d.busy && shown.startsWith(`${c!.id} ${t!.type} `)) { if (id) refresh(); return }
    shown = id; node.replaceChildren(); if (!c || !t || !piece) return
    // Written out in full, so that a short form such as "fade" can get settings too.
    const now = () => { const x = d.clip(c.id); return x ? transitionOf(x.json) ?? t : t }, set = (k: string, v: unknown) => { const { [k]: _, ...rest } = now(); return [step.set(`${c.address}.transition`, v === null ? rest : { ...rest, [k]: v })] }, most = Math.max(0.1, Math.floor(roomAt(d.view, piece) * d.view.fps) / d.view.fps), one = 1 / d.view.fps
    const type = menu("Type", TRANSITIONS.map((w) => [w.type, w.name] as const), { live: (v) => { chose(v); const p = cuts(d.view).find((p) => p.clip.id === c.id); if (p) addTransition(d, p, v) }, done: () => {} })
    const long = slider("Duration", { min: Math.min(one * 2, most), max: most, step: one, rest: Math.min(1, most), digits: 2, unit: " s" }, d.cutter.hand<number>((base, v) => d.cutter.crossed(base, piece.key, now(), Math.round(v * d.view.fps)))), side = way?.ways && menu("Direction", way.ways, hand<string>(d, (v) => set("direction", v))), ease = menu("Ease", EASES, hand<string>(d, (v) => set("ease", v || null)))
    const head = el("div", "fx-head", el("h2", "", "Transition"), button("Remove transition", () => d.edit([step.set(`${c.address}.transition`, null)]), { icon: "bin", only: true })), all = section("", head, el("div", "fx-body", type.el, long.el, side?.el, ease.el)); all.querySelector("h2:empty")?.remove(); node.append(all)
    refresh = () => { const j = now(); type.set(j.type); long.set(typeof j.duration === "number" ? j.duration : 0.5); side?.set(String(j.direction ?? "from-left")); ease.set(typeof j.ease === "string" ? j.ease as "" : "") }; refresh()
  }
  offs.push(follow(d, draw)); return () => { for (const off of offs) off() }
}

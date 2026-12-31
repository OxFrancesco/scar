// How loud everything together is: as it plays, and measured over the whole video.
import { Effect } from "effect"
import type { Desk } from "../../page/desk.ts"
import { clamp } from "../../page/feel.ts"
import { TARGETS, sound } from "../edit/parts/sound.ts"
import { button, el, menu, section } from "../kit.ts"
import type { Fill, Room } from "../room.ts"
import { meters } from "./state.ts"

const KEY = "scar-loudness", kept = () => { try { const t = localStorage.getItem(KEY); return TARGETS.some(([v]) => v === t) ? t! : "-14" } catch { return "-14" } }
const LOW = -18, HIGH = 9, at = (lu: number) => clamp((lu - LOW) / (HIGH - LOW), 0, 1)
const lufs = (v: number) => v <= -69 ? "" : v.toFixed(1)

const loudness = (room: Room, d: Desk) => {
  let target = kept(), last: Float64Array | undefined, stop: AbortController | undefined
  const bar = (name: string) => { const i = el("i"), n = el("span", "num"); return { i, n, el: el("div", "loud", el("span", "", name), el("div", "track-bar", i, el("b")), n) } }, now = bar("Momentary"), short = bar("Short Term"), row = (name: string) => { const n = el("span", "num"); return { n, el: el("div", "row", el("span", "", name), n) } }, whole = row("Integrated"), range = row("Range"), peak = row("True Peak")
  const to = menu<string>("Target", TARGETS, { live: (v) => { target = v; try { localStorage.setItem(KEY, v) } catch { /* it's asked again next time */ } show(last) }, done: () => {} }); to.set(target)
  const show = (x: Float64Array | undefined) => {
    last = x; const set = (n: HTMLElement, text: string) => { if (n.textContent !== text) n.textContent = text }, t = +target
    for (const [b, v] of [[now, x?.[0] ?? -70], [short, x?.[1] ?? -70]] as const) { b.i.style.transform = `scaleX(${v <= -69 ? 0 : at(v - t).toFixed(4)})`; b.i.classList.toggle("over", v - t > 0.5); set(b.n, lufs(v)) }
    set(whole.n, x && x[2]! > -69 ? `${lufs(x[2]!)} LUFS` : ""); set(range.n, x && x[2]! > -69 ? `${x[3]!.toFixed(1)} LU` : ""); set(peak.n, x && x[4]! > -119 ? `${x[4]!.toFixed(1)} dB` : ""); peak.n.classList.toggle("over", !!x && x[4]! > 0)
  }
  const measure = button("Measure the Whole Video", () => {
    if (stop) { stop.abort(); return } const s = stop = new AbortController(), label = measure.querySelector("span")!
    void Effect.runPromise(room.ears.ask("whole", { plays: d.plays(), seconds: d.view.seconds }, { say: (p) => { label.textContent = `Stop at ${Math.round(p * 100)}%` } }), { signal: s.signal }).then((l) => { if (!d.player.on) show(Float64Array.of(-70, -70, l.whole, l.range, l.peak, l.most)) }, () => {}).finally(() => { stop = undefined; label.textContent = "Measure the Whole Video" })
  }, { kind: "secondary" })
  const m = meters(d, (_, x) => { if (x && d.player.on) show(x) }), part = section("Loudness", to.el, now.el, short.el, whole.el, range.el, peak.el, el("div", "pair", measure, button("Reset", () => { d.player.fresh(); show(undefined) })))
  // Once something changed, the numbers are those of another mix.
  const off = d.on((k) => { if (k === "edit" && !d.player.on) show(undefined) }); show(undefined)
  return { el: part, off: () => { m.off(); off(); stop?.abort() } }
}
export const side: Fill = (room, node) => { const own = el("div", "inspect"), l = loudness(room, room.desk); node.append(own, l.el); const off = sound(room, own); return () => { off(); l.off() } }

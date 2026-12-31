// The window for one strip: its equaliser, with the curve over the sound that's playing and points that are dragged, or its dynamics.
import type { Step } from "../../../../core/core.ts"
import type { Mixer } from "../../../../core/mixer.ts"
import type { Desk } from "../../page/desk.ts"
import { clamp, hold, loop, wake } from "../../page/feel.ts"
import { tableOf } from "../../page/sounding.ts"
import { box, fitCanvas, ink } from "../../page/timeline.ts"
import type { Json } from "../../page/view.ts"
import { button, choose, el, menu, number, toggle } from "../kit.ts"
import { FREQS } from "./strips.ts"
import { type State, deskNow, type Tab, eqOf, jsonOf, meters, mixes, nameOf, numbersOf, set } from "./state.ts"

type Kind = "bell" | "low-shelf" | "high-shelf" | "notch" | "high-pass" | "low-pass"
interface Band { readonly on?: boolean; readonly type: Kind; readonly freq: number; readonly gain?: number; readonly q?: number; readonly slope?: number }
/** How the six stand before anybody touches them, as in Resolve: the outer two are off. */
const START: ReadonlyArray<Band> = [{ on: false, type: "high-pass", freq: 80, slope: 12 }, { type: "low-shelf", freq: 120, gain: 0 }, { type: "bell", freq: 500, gain: 0, q: 1 }, { type: "bell", freq: 2000, gain: 0, q: 1 }, { type: "high-shelf", freq: 8000, gain: 0 }, { on: false, type: "low-pass", freq: 16000, slope: 12 }]
const KINDS: ReadonlyArray<readonly [Kind, string]> = [["bell", "Bell"], ["low-shelf", "Low Shelf"], ["high-shelf", "High Shelf"], ["notch", "Notch"], ["high-pass", "High Pass"], ["low-pass", "Low Pass"]]
const passes = (k: Kind) => k === "high-pass" || k === "low-pass", lifts = (k: Kind) => k === "bell" || k.endsWith("shelf"), narrows = (k: Kind) => k === "bell" || k === "notch"
const SPAN = 24, LOW = 20, WIDE = Math.log(1000), xOf = (hz: number) => Math.log(hz / LOW) / WIDE, hzAt = (x: number) => LOW * Math.exp(clamp(x, 0, 1) * WIDE)
const bandsOf = (j: Json): ReadonlyArray<Band> => { const b = ((j.eq as Json | undefined)?.bands ?? []) as ReadonlyArray<Band>; return START.map((s, i) => b[i] ?? (b.length ? { ...s, on: false } : s)) }

const equaliser = (d: Desk, id: string, mixer: () => Mixer | undefined, body: HTMLElement) => {
  const cv = document.createElement("canvas"), bands = () => bandsOf(jsonOf(d, id)), eq = () => (jsonOf(d, id).eq ?? {}) as Json; let held = -1, over = -1
  cv.className = "curve"; cv.tabIndex = 0; cv.role = "img"; cv.ariaLabel = "Curve of the equaliser"
  const put = (all: ReadonlyArray<Band>): ReadonlyArray<Step> => { const { on: _, ...rest } = eq(); return [set(id, "eq", { ...rest, bands: all })] }, one = mixes<readonly [number, Partial<Band>]>(d, ([n, x]) => put(bands().map((b, i) => { if (i !== n) return b; const { on, ...y } = { ...b, ...x }; return on === false ? { on, ...y } : y })))
  const spot = (b: Band, w: number, h: number) => ({ x: xOf(b.freq) * w, y: h / 2 - (lifts(b.type) ? b.gain ?? 0 : 0) / SPAN * h / 2 }), at = (e: MouseEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height } }
  const near = (e: MouseEvent) => { const p = at(e); let best = -1, off = 16; bands().forEach((b, i) => { const s = spot(b, p.w, p.h), r = Math.hypot(s.x - p.x, s.y - p.y); if (r < off) { off = r; best = i } }); return best }
  cv.onpointerdown = (e) => { if (e.button) return; held = near(e); if (held < 0) return; cv.setPointerCapture(e.pointerId); wake() }
  cv.onpointermove = (e) => { if (held < 0) { const o = near(e); if (o !== over) { over = o; cv.style.cursor = o < 0 ? "default" : "grab"; wake() } return } const p = at(e), b = bands()[held]!; one.live([held, { freq: Math.round(hzAt(p.x / p.w)), ...(b.on === false ? { on: true } : {}), ...(lifts(b.type) ? { gain: Math.round(clamp((p.h / 2 - p.y) / (p.h / 2) * SPAN, -20, 20) * 10) / 10 } : {}) }]) }
  cv.onpointerup = cv.onpointercancel = () => { held = -1; one.done(); wake() }; cv.onpointerleave = () => { over = -1; wake() }
  // How narrow a point is goes with the wheel, as in Resolve.
  let still = 0; cv.addEventListener("wheel", (e) => { const n = held >= 0 ? held : near(e), b = bands()[n]; if (!b || !narrows(b.type)) return; e.preventDefault(); one.live([n, { q: Math.round(clamp((b.q ?? 1) * Math.exp(-e.deltaY * 0.002), 0.3, 10.3) * 100) / 100 }]); clearTimeout(still); if (held < 0) still = window.setTimeout(one.done, 250) }, { passive: false })
  cv.ondblclick = (e) => { const n = near(e); if (n >= 0) { const b = bands()[n]!; one.live([n, lifts(b.type) ? { gain: 0 } : { on: b.on === false }]); one.done() } }

  const cells = START.map((_, n) => {
    const h = <A>(k: string) => ({ live: (v: A) => one.live([n, { [k]: v }]), done: one.done }), num = el("button", "letter", String(n + 1)); num.type = "button"; num.title = "On or Off"; num.onclick = () => { one.live([n, { on: bands()[n]!.on === false }]); one.done() }
    const kind = menu<Kind>(`Kind of band ${n + 1}`, KINDS, h("type")), freq = number("Hz", { min: 20, max: 20000, step: 1, digits: 0, rest: START[n]!.freq }, h("freq")), gain = number("dB", { min: -20, max: 20, step: 0.1, digits: 1, rest: 0 }, h("gain")), q = number("Q", { min: 0.3, max: 10.3, step: 0.01, digits: 2, rest: 1 }, h("q")), slope = menu<string>("Slope", [["6", "6 dB"], ["12", "12 dB"], ["18", "18 dB"], ["24", "24 dB"]], { live: (v) => one.live([n, { slope: +v }]), done: one.done })
    for (const c of [freq, gain, q]) { const i = c.el.querySelector("input")!; i.ariaLabel = `${i.ariaLabel} of band ${n + 1}` }
    const node = el("div", "band", el("div", "row", num, kind.el), freq.el, gain.el, q.el, slope.el)
    return { node, show: () => { const b = bands()[n]!; num.ariaPressed = String(b.on !== false); num.ariaLabel = `Band ${n + 1}`; node.classList.toggle("off", b.on === false); kind.set(b.type); freq.set(b.freq); gain.set(b.gain ?? 0); q.set(b.q ?? 1); slope.set(String(b.slope ?? 12)); gain.el.hidden = !lifts(b.type); q.el.hidden = !narrows(b.type); slope.el.hidden = !passes(b.type) } }
  })
  body.append(cv, el("div", "bands", ...cells.map((c) => c.node)))
  const bins = new Float32Array(2048), draw = () => {
    const { g, w, h } = fitCanvas(cv); if (!w) return d.player.on; const n = numbersOf(deskNow(d), id), m = mixer(); g.lineWidth = 1; g.font = '500 10px "IBM Plex Mono", monospace'; g.textBaseline = "alphabetic"
    for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const x = Math.round(xOf(hz) * w) + 0.5; g.strokeStyle = ink("border"); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillStyle = ink("meta-foreground"); g.textAlign = "left"; g.fillText(hz < 1000 ? String(hz) : `${hz / 1000}k`, x + 4, h - 5) }
    for (const db of [-12, 0, 12]) { const y = Math.round(h / 2 - db / SPAN * h / 2) + 0.5; g.strokeStyle = ink(db ? "border" : "input"); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); if (db) { g.textAlign = "right"; g.fillText(`${db > 0 ? "+" : ""}${db}`, w - 5, y - 4) } }
    if (d.player.pitches(bins)) { const each = (d.player.sound?.sampleRate ?? 48000) / 2 / bins.length; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 2) { const a = hzAt(x / w) / each, b = Math.max(a + 1, hzAt((x + 2) / w) / each); let v = -100; for (let i = Math.floor(a); i < b && i < bins.length; i++) if (bins[i]! > v) v = bins[i]!; g.lineTo(x, h - clamp((v + 100) / 90, 0, 1) * h) } g.lineTo(w, h); g.closePath(); g.fillStyle = ink("muted-foreground"); g.globalAlpha = 0.22; g.fill(); g.globalAlpha = 1 }
    if (m && n) { const on = n[3] !== 0, c = m.curve(eqOf(n), FREQS); g.strokeStyle = ink(on ? "foreground" : "input"); g.lineWidth = 2; g.lineJoin = "round"; g.beginPath(); c.forEach((v, i) => { const x = i / (c.length - 1) * w, y = clamp(h / 2 - v / SPAN * h / 2, -4, h + 4); if (i) g.lineTo(x, y); else g.moveTo(x, y) }); g.stroke() }
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = '600 11px "Inter Variable", sans-serif'; bands().forEach((b, i) => { const s = spot(b, w, h), on = i === held || i === over; g.beginPath(); g.arc(s.x, s.y, on ? 12 : 10, 0, 7); g.fillStyle = ink(b.on === false ? "secondary" : "foreground"); g.fill(); g.strokeStyle = ink("background"); g.lineWidth = 2; g.stroke(); g.fillStyle = ink(b.on === false ? "muted-foreground" : "background"); g.fillText(String(i + 1), s.x, s.y + 0.5) })
    return d.player.on
  }
  const end = loop(draw, true), size = new ResizeObserver(() => wake()); size.observe(cv); d.player.tap(tableOf(d).strips.indexOf(id))
  return { show: () => { for (const c of cells) c.show(); wake() }, off: () => { end(); size.disconnect(); d.player.tap(-1) } }
}

interface Knob { readonly k: string; readonly name: string; readonly min: number; readonly max: number; readonly step: number; readonly rest: number; readonly unit: string }
const knob = (k: string, name: string, min: number, max: number, step: number, rest: number, unit: string): Knob => ({ k, name, min, max, step, rest, unit })
const PARTS: ReadonlyArray<{ readonly k: "gate" | "deesser" | "compressor" | "limiter"; readonly name: string; readonly less: "gate" | "hiss" | "press" | "limit"; readonly knobs: ReadonlyArray<Knob> }> = [
  { k: "gate", name: "Gate", less: "gate", knobs: [knob("threshold", "Threshold", -80, 0, 0.5, -35, " dB"), knob("range", "Range", 0, 80, 0.5, 18, " dB"), knob("attack", "Attack", 0, 100, 0.1, 1.4, " ms"), knob("hold", "Hold", 0, 4000, 1, 0, " ms"), knob("release", "Release", 5, 4000, 1, 93, " ms")] },
  { k: "deesser", name: "De-esser", less: "hiss", knobs: [knob("freq", "Above", 1000, 16000, 50, 6000, " Hz"), knob("threshold", "Threshold", -80, 0, 0.5, -30, " dB"), knob("range", "Range", 0, 30, 0.5, 8, " dB")] },
  { k: "compressor", name: "Compressor", less: "press", knobs: [knob("threshold", "Threshold", -60, 0, 0.5, -15, " dB"), knob("ratio", "Ratio", 1, 20, 0.1, 2, ":1"), knob("knee", "Knee", 0, 30, 0.5, 0, " dB"), knob("attack", "Attack", 0, 100, 0.1, 1.4, " ms"), knob("release", "Release", 5, 4000, 1, 93, " ms"), knob("gain", "Make-up", -20, 30, 0.1, 0, " dB")] },
  { k: "limiter", name: "Limiter", less: "limit", knobs: [knob("ceiling", "Ceiling", -30, 0, 0.1, -1, " dB"), knob("release", "Release", 5, 2000, 1, 100, " ms")] },
]
const dynamics = (d: Desk, id: string, body: HTMLElement) => {
  const now = (k: string) => jsonOf(d, id)[k] as Json | undefined, mine = PARTS.filter((p) => p.k !== "limiter" || id === "main")
  const cells = mine.map((p) => {
    const on = toggle(p.name, mixes<boolean>(d, (v) => { const { on: _, ...rest } = now(p.k) ?? {}; return [set(id, p.k, v ? rest : Object.keys(rest).length ? { on: false, ...rest } : null)] })), bar = el("i"), took = el("span", "num")
    const knobs = p.knobs.map((x) => [x, number(x.name, { min: x.min, max: x.max, step: x.step, digits: x.step < 1 ? 1 : 0, rest: x.rest, unit: x.unit }, mixes<number>(d, (v) => { const { [x.k]: _, ...rest } = now(p.k) ?? {}; return [set(id, p.k, v === x.rest ? rest : { ...rest, [x.k]: v })] }))] as const)
    const node = el("section", "part", on.el, el("div", "less", el("div", "", bar), took), ...knobs.map(([, c]) => c.el)); node.ariaLabel = p.name
    return { p, node, bar, took, show: () => { const j = now(p.k), works = !!j && j.on !== false; on.set(works); for (const [x, c] of knobs) { c.set(typeof j?.[x.k] === "number" ? j[x.k] as number : x.rest); c.off(!works) } } }
  })
  body.append(el("div", "dynamics", ...cells.map((c) => c.node)))
  const m = meters(d, (all) => { const s = all.get(id); for (const c of cells) { const v = s?.[c.p.less] ?? 0; c.bar.style.transform = `scaleX(${clamp(-v / 24, 0, 1).toFixed(3)})`; const text = v < -0.05 ? `${v.toFixed(1)} dB` : ""; if (c.took.textContent !== text) c.took.textContent = text } })
  return { show: () => { for (const c of cells) c.show() }, off: m.off }
}

/** Opens and closes the window as the page's state says. It floats over the picture and can be moved by its top. */
export const deskWindow = (d: Desk, s: State, mixer: () => Mixer | undefined) => {
  let node: HTMLElement | undefined, off = () => {}, show = () => {}, had = "", place = { x: 0, y: 0 }
  const shut = () => { s.open = null; s.tell() }, keys = (e: KeyboardEvent) => { if (e.key === "Escape" && node && !(e.target as HTMLElement).closest?.("input, select")) { e.stopImmediatePropagation(); shut() } }
  const sync = () => {
    const key = s.open ? `${s.open.strip} ${s.open.tab}` : ""; if (key === had) { show(); return } had = key; off(); off = () => {}; show = () => {}; const was = node; node = undefined; was?.remove(); if (!s.open) return
    const { strip: id, tab } = s.open; if (!numbersOf(deskNow(d), id)) { s.open = null; had = ""; return }
    const body = el("div", "inside"), tabs = choose<Tab>("Part", [["eq", "Equaliser"], ["dynamics", "Dynamics"]], { live: (t) => { s.open = { strip: id, tab: t }; s.tell() }, done: () => {} }); tabs.set(tab)
    const top = el("header", "", el("b", "", nameOf(d, id)), tabs.el), n = node = el("div", "desk-window", top, body); n.role = "dialog"; n.ariaLabel = nameOf(d, id); document.body.append(n)
    if (tab === "eq") { const on = toggle("On", mixes<boolean>(d, (v) => { const { on: _, ...rest } = (jsonOf(d, id).eq ?? {}) as Json; return [set(id, "eq", v ? { ...rest, bands: rest.bands ?? START } : { on: false, ...rest })] })), reset = button("Reset", () => { const h = mixes<void>(d, () => [set(id, "eq", null)]); h.live(); h.done() }); top.append(on.el, reset); const e = equaliser(d, id, mixer, body); off = e.off; show = () => { on.set(numbersOf(deskNow(d), id)?.[3] === 1); e.show() } }
    else { const y = dynamics(d, id, body); off = y.off; show = y.show }
    top.append(button("Close", shut, { icon: "close", only: true })); show()
    const put = (x: number, y: number) => { place = { x: clamp(x, 8, Math.max(8, innerWidth - n.offsetWidth - 8)), y: clamp(y, 8, Math.max(8, innerHeight - n.offsetHeight - 8)) }; n.style.transform = `translate(${place.x}px, ${place.y}px)` }
    put(place.x || (innerWidth - n.offsetWidth) / 2, place.y || Math.max(64, innerHeight - n.offsetHeight - 330)); let from = place
    hold(top, { slack: 3, down: (e) => { if ((e.target as HTMLElement).closest("button, input, label, .pick")) return false; from = place; return undefined }, move: (x, y) => put(from.x + x, from.y + y), up: () => {} })
  }
  addEventListener("keydown", keys, true); const offs = [s.on(sync), d.on((k) => { if (k === "edit" || k === "live" || k === "open") sync() })]; sync()
  return () => { for (const f of offs) f(); removeEventListener("keydown", keys, true); off(); node?.remove(); s.open = null }
}

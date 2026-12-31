// The mixer: a strip for every track and one for everything together, each with its equaliser, dynamics, pan, fader and a meter that moves while it plays.
import type { Mixer } from "../../../../core/mixer.ts"
import type { Desk } from "../../page/desk.ts"
import { clamp, wake } from "../../page/feel.ts"
import { HUSH, tableOf, toDb, written } from "../../page/sounding.ts"
import { fitCanvas, ink } from "../../page/timeline.ts"
import { gain } from "../../page/view.ts"
import { el } from "../kit.ts"
import { type Seen, type State, deskNow, type Tab, eqOf, jsonOf, meters, mix, mixes, nameOf, numbersOf, set } from "./state.ts"

const TOP = 10, MARKS = [10, 0, -10, -20, -40]
/** How high a level stands, 0 to 1. The steps get smaller further down, as on a real desk. */
export const height = (db: number) => clamp((db - HUSH) / (TOP - HUSH), 0, 1) ** 1.6
const under = (h: number) => { const db = HUSH + clamp(h, 0, 1) ** (1 / 1.6) * (TOP - HUSH); return h < 0.004 ? HUSH : db }
const said = (db: number) => db <= HUSH ? "-∞" : db.toFixed(1), panned = (p: number) => Math.abs(p) < 0.005 ? "C" : `${p < 0 ? "L" : "R"}${Math.round(Math.abs(p) * 100)}`
export const FREQS = Float64Array.from({ length: 160 }, (_, i) => 20 * 1000 ** (i / 159))

interface Strip { readonly el: HTMLElement; readonly show: () => void; readonly meter: (s: Seen | undefined) => void }
const strip = (d: Desk, s: State, id: string, mixer: () => Mixer | undefined, open: (tab: Tab) => void): Strip => {
  const main = id === "main", name = () => nameOf(d, id), curve = document.createElement("canvas"), eq = el("button", "mini", curve), less = el("i"), dyn = el("button", "dyn", el("span", "", "Dynamics"), less)
  eq.type = dyn.type = "button"; eq.title = "Equaliser"; dyn.title = "Dynamics"; eq.onclick = () => open("eq"); dyn.onclick = () => open("dynamics")
  // Pan: pulled sideways, back to the middle with a double press.
  const dot = el("i"), side = el("span", "num"), pan = el("div", "pan", el("div", "rail", dot), side); pan.tabIndex = 0; pan.role = "slider"; let p = 0
  const pans = mixes<number>(d, (v) => [set(id, "pan", Math.abs(v) < 0.005 ? null : Math.round(v * 100) / 100)]), drag = (e: PointerEvent, node: HTMLElement, move: (dx: number, dy: number, fine: boolean) => void, done: () => void) => { if (e.button) return; e.preventDefault(); node.focus({ preventScroll: true }); node.setPointerCapture(e.pointerId); const x = e.clientX, y = e.clientY; node.onpointermove = (m) => move(m.clientX - x, m.clientY - y, m.shiftKey); node.onpointerup = node.onpointercancel = () => { node.onpointermove = node.onpointerup = node.onpointercancel = null; done() } }
  pan.onpointerdown = (e) => { const from = p; drag(e, pan, (dx, _dy, fine) => { const v = clamp(from + dx / (fine ? 400 : 40), -1, 1); pans.live(Math.abs(v) < 0.04 ? 0 : v) }, pans.done) }; pan.ondblclick = () => { pans.live(0); pans.done() }
  pan.onkeydown = (e) => { const by = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0; if (!by) return; e.preventDefault(); e.stopPropagation(); pans.live(clamp(p + by, -1, 1)); pans.done() }
  // The fader, in dB. Shift goes finer, and a double press puts it back to 0.
  const knob = el("b"), slot = el("div", "slot-rail"), fader = el("div", "fader", slot, knob), l = el("i"), r = el("i"), meter = el("div", "vu", el("span", "", l), el("span", "", r)), marks = el("div", "marks", ...MARKS.map((m) => { const x = el("span", "", String(m)); x.style.bottom = `${height(m) * 100}%`; return x }))
  fader.tabIndex = 0; fader.role = "slider"; fader.ariaValueMin = String(HUSH); fader.ariaValueMax = String(TOP); let db = 0
  const volumes = mixes<number>(d, (v) => [set(id, "volume", Math.abs(v) < 0.05 ? null : written(v))])
  fader.onpointerdown = (e) => { const from = height(db), tall = fader.clientHeight, exact = db; drag(e, fader, (_dx, dy, fine) => { const v = fine ? exact - dy * 0.05 : under(from - dy / tall); volumes.live(Math.abs(v) < 0.25 && !fine ? 0 : clamp(v, HUSH, TOP)) }, volumes.done) }; fader.ondblclick = () => { volumes.live(0); volumes.done() }
  fader.onkeydown = (e) => { const by = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (!by || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); e.stopPropagation(); volumes.live(clamp(db + by * (e.shiftKey ? 0.1 : 1), HUSH, TOP)); volumes.done() }
  const value = el("input", "num"); value.type = "text"; value.inputMode = "decimal"; value.autocomplete = "off"; value.onfocus = () => value.select()
  value.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") value.blur(); else if (e.key === "Escape") { value.value = said(db); value.blur() } }; value.onblur = () => { const v = parseFloat(value.value.replace(",", ".")); if (Number.isFinite(v) && Math.abs(v - db) > 0.049) { volumes.live(clamp(v, HUSH, 20)); volumes.done() } value.value = said(db) }
  const most = el("button", "most num"); most.type = "button"; most.title = "Highest Peak"; let peak: Seen | undefined; most.onclick = () => { if (peak) peak.most = -120; most.textContent = "" }
  const letter = (text: string, label: string, press: () => void) => { const b = el("button", "letter", text); b.type = "button"; b.title = label; b.onclick = (e) => { e.stopPropagation(); press() }; return b }
  const arm = letter("R", "Record On", () => { s.armed = s.armed === id ? "" : id; s.tell() }), solo = letter("S", "Solo", () => mix(d, set(id, "solo", jsonOf(d, id).solo ? null : true))), mute = letter("M", "Mute", () => mix(d, set(id, "mute", jsonOf(d, id).mute ? null : true))), title = el("span", "name")
  const node = el("section", `strip${main ? " main" : ""}`, el("div", "", title, eq, dyn, pan, el("div", "letters", !main && id.startsWith("A") && arm, !main && solo, mute)), el("div", "", most, el("div", "level", marks, fader, meter), value)); node.dataset.track = id
  node.onpointerdown = () => { if (s.track !== id && !main) { s.track = id; s.tell() } }
  let drawn = "", tall = 0; const size = new ResizeObserver(() => { tall = fader.clientHeight; show() }); size.observe(fader)
  const show = () => {
    const n = numbersOf(deskNow(d), id); if (!n) return; const j = jsonOf(d, id), who = name(); title.textContent = who; node.ariaLabel = who; node.ariaCurrent = String(s.track === id)
    db = Math.max(HUSH, toDb(gain(j.volume, 1))); p = n[1]!; knob.style.transform = `translateY(${-height(db) * tall}px)`; fader.ariaLabel = `Volume of ${who}`; fader.ariaValueNow = db.toFixed(1); fader.ariaValueText = `${said(db)} dB`; if (document.activeElement !== value) value.value = said(db); value.ariaLabel = `Volume of ${who} in dB`
    dot.style.transform = `translateX(${p * 18}px)`; side.textContent = panned(p); pan.ariaLabel = `Pan of ${who}`; pan.ariaValueNow = p.toFixed(2); pan.ariaValueMin = "-1"; pan.ariaValueMax = "1"; pan.ariaValueText = panned(p)
    for (const [b, on, what] of [[arm, s.armed === id, "Record On"], [solo, !!j.solo, "Solo"], [mute, !!j.mute, "Mute"]] as const) { b.ariaPressed = String(on); b.ariaLabel = `${what} ${who}` }
    eq.ariaLabel = `Equaliser of ${who}`; dyn.ariaLabel = `Dynamics of ${who}`; eq.classList.toggle("on", n[3] !== 0); dyn.classList.toggle("on", n[34] !== 0 || n[40] !== 0 || n[44] !== 0 || n[51] !== 0)
    const m = mixer(), key = `${[...eqOf(n)].join()} ${!!m} ${ink("foreground")} ${tall}`; if (key === drawn) return; drawn = key
    const { g, w, h } = fitCanvas(curve); if (!w) { drawn = ""; return } g.strokeStyle = ink("border"); g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); if (!m || !n[3]) return
    const c = m.curve(eqOf(n), FREQS); g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; g.beginPath(); c.forEach((v, i) => { const x = i / (c.length - 1) * w, y = clamp(h / 2 - v / 20 * h / 2, 1, h - 1); if (i) g.lineTo(x, y); else g.moveTo(x, y) }); g.stroke()
  }
  return { el: node, show, meter: (m) => { peak = m; const cut = (v: number) => `inset(${((1 - height(v)) * 100).toFixed(2)}% 0 0 0)`; l.style.clipPath = cut(m?.l ?? -120); r.style.clipPath = cut(m?.r ?? -120); const text = m && m.most > -90 ? m.most.toFixed(1) : ""; if (most.textContent !== text) most.textContent = text; most.classList.toggle("over", !!m && m.most > 0); less.style.transform = `scaleX(${m ? clamp(-(m.gate + m.hiss + m.press + m.limit) / 20, 0, 1).toFixed(3) : 0})` } }
}

/** Every strip, side by side. */
export const strips = (d: Desk, s: State, mixer: () => Mixer | undefined) => {
  const row = el("div", "strips"); let all: ReadonlyArray<readonly [string, Strip]> = [], had = ""
  const show = () => { const ids = tableOf(d).strips, key = ids.join(); if (key !== had) { had = key; all = ids.map((id) => [id, strip(d, s, id, mixer, (tab) => { s.open = s.open?.strip === id && s.open.tab === tab ? null : { strip: id, tab }; s.tell() })] as const); row.replaceChildren(...all.map(([, x]) => x.el)) } for (const [, x] of all) x.show() }
  const m = meters(d, (seen) => { for (const [id, x] of all) x.meter(seen.get(id)) }), size = new ResizeObserver(() => show()); size.observe(row); const offs = [d.on((k) => { if (k !== "time" && k !== "files") show() }), s.on(show), m.off, () => size.disconnect()]; show(); wake()
  return { el: row, show, close: () => { for (const f of offs) f() } }
}

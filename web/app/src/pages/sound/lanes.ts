// The tracks of sound, one under another with tall waves. The playhead stands still and the video runs under it, as in the Edit page's timeline. The volume
// line can be pulled, Alt and a press puts a key on it, and the corners of a sound pull its fades, whose middle bends them.
import { empty } from "../../ui/scenes.ts"
import { step, type Step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { Glide, buzz, clamp, loop, wake } from "../../page/feel.ts"
import { type Item, addKey, choose, chosenItem, dbAt, drawLine, drawWave, dropKey, fadeAt, itemsOf, lineY, moveKey, onlyOf, pull, tableOf, toDb } from "../../page/sounding.ts"
import { box, fitCanvas, ink } from "../../page/timeline.ts"
import { gain } from "../../page/view.ts"
import { button, el, icon } from "../kit.ts"
import type { Recorder } from "./record.ts"
import { jsonOf, mix, nameOf, set, type State } from "./state.ts"

const RULER = 24, PAD = 3, MIN = 2, MAX = 900, FONT = '"Inter Variable", sans-serif'
type Grip = { readonly k: "key"; readonly item: Item; readonly n: number } | { readonly k: "up" | "down" | "upbend" | "downbend" | "line" | "in" | "out" | "body"; readonly item: Item } | { readonly k: "none"; readonly strip: number }
const round = (x: number) => Math.round(x * 1000) / 1000, num = (v: unknown, o: number) => typeof v === "number" ? v : o

export class Lanes {
  readonly el = el("div", "sounding"); private readonly heads = el("div", "heads"); private readonly cv = document.createElement("canvas"); private readonly ruler = document.createElement("canvas")
  private readonly pps = new Glide(80); private W = 1; private hover: Grip = { k: "none", strip: -1 }; private said = ""; private readonly ends: Array<() => void> = []; private before = 0
  constructor(private readonly d: Desk, private readonly s: State, private readonly recorder: Recorder) {
    this.cv.className = "waves"; this.ruler.className = "ruler"; const press = button("Record", () => void recorder.toggle(), { icon: "record", only: true })
    const silent = empty("sound", "This video has no sound."); silent.classList.add("silent"); this.el.append(el("div", "corner", press), this.ruler, this.heads, this.cv, silent)
    const hush = () => { const none = !itemsOf(d).length; if (silent.hidden === none) silent.hidden = !none }; hush(); this.ends.push(d.on((k) => { if (k !== "time") hush() }))
    const show = () => { const on = recorder.state !== "off"; press.ariaPressed = String(on); press.ariaLabel = press.title = on ? "Stop recording" : "Record"; press.replaceChildren(icon(on ? "stop" : "record")); press.classList.toggle("del", on) }
    this.ends.push(recorder.on(() => { show(); wake() }), s.on(() => this.head()), d.on((k) => { if (k !== "time") this.head() })); show(); this.head(); this.touch(); d.shows = () => [this.at(0), this.at(this.W)]
    const size = new ResizeObserver(() => wake()); size.observe(this.el); this.ends.push(() => size.disconnect())
    this.ends.push(loop((dt) => { const busy = this.pps.step(dt); this.draw(); return busy || recorder.state === "on" }))
  }
  close() { this.d.shows = undefined; for (const f of this.ends) f(); this.el.remove() }
  get strips() { return tableOf(this.d).strips.slice(0, -1) }
  private pos(t: number) { return this.W / 2 + (t - this.d.now) * this.pps.x }
  private at(x: number) { return this.d.now + (x - this.W / 2) / this.pps.x }
  private top(strip: number) { return strip * this.s.tall }

  // ---- looking closer
  zoom(by: number) { this.pps.aim(clamp(this.pps.to * by, MIN, MAX)); wake() }
  /** The whole video, and back to where it was. */
  fit() { const all = clamp((this.W - 24) / Math.max(0.5, this.d.view.seconds) , MIN, MAX), to = Math.abs(this.pps.to - all) < 0.5 && this.before ? this.before : all; if (to === all) { this.before = this.pps.to; this.d.glide(this.d.view.seconds / 2) } this.pps.aim(to); wake() }
  tall(to: number) { this.s.tall = clamp(Math.round(to), 44, 220); this.s.tell() }
  private smart: { pps: number; tall: number } | null = null
  /** Closer to the chosen track around the playhead, and back. */
  smartZoom() { if (this.smart) { this.pps.aim(this.smart.pps); this.tall(this.smart.tall); this.smart = null } else { this.smart = { pps: this.pps.to, tall: this.s.tall }; this.pps.aim(MAX / 2); this.tall(180) } wake() }

  // ---- the heads
  private head() {
    const d = this.d, s = this.s, key = JSON.stringify([this.strips.map((id) => [id, nameOf(d, id), !!jsonOf(d, id).mute, !!jsonOf(d, id).solo, d.cutter.isLocked(id)]), s.track, s.armed, s.tall]); this.el.style.setProperty("--tall", `${s.tall}px`); wake(); if (key === this.said) return; this.said = key
    this.heads.replaceChildren(...this.strips.map((id) => {
      const j = jsonOf(d, id), name = nameOf(d, id), row = el("div", "head", el("span", "name", name)), letter = (text: string, label: string, on: boolean, press: () => void) => { const b = el("button", "letter", text); b.type = "button"; b.ariaLabel = `${label} ${name}`; b.title = label; b.ariaPressed = String(on); b.onclick = (e) => { e.stopPropagation(); press() }; return b }
      const shut = d.cutter.isLocked(id), lock = letter("", shut ? "Unlock" : "Lock", shut, () => void d.cutter.lock(id)); lock.append(icon(shut ? "lock" : "open"))
      row.append(el("div", "letters", id.startsWith("A") && letter("R", "Arm for record", s.armed === id, () => { s.armed = s.armed === id ? "" : id; s.tell() }), letter("S", "Solo", !!j.solo, () => mix(d, set(id, "solo", j.solo ? null : true))), letter("M", "Mute", !!j.mute, () => mix(d, set(id, "mute", j.mute ? null : true))), lock))
      row.dataset.track = id; row.ariaCurrent = String(s.track === id); row.onclick = () => { s.track = s.track === id ? "" : id; s.tell() }; return row
    }))
  }

  // ---- the hand
  /** The places on a sound that can be held. */
  private grips(i: Item) { const top = this.top(i.strip) + PAD, tall = this.s.tall - PAD * 2, a = this.pos(i.start), b = this.pos(i.end), up = a + i.up * this.pps.x, down = b - i.down * this.pps.x; return { top, tall, a, b, up: { x: up, y: top + 7 }, down: { x: down, y: top + 7 }, upbend: { x: (a + up) / 2, y: top + tall * (1 - fadeAt(i, i.start + i.up / 2)) }, downbend: { x: (b + down) / 2, y: top + tall * (1 - fadeAt(i, i.end - i.down / 2)) } } }
  private hit(x: number, y: number): Grip {
    const strip = Math.floor(y / this.s.tall), t = this.at(x); if (this.d.cutter.isLocked(this.strips[strip] ?? "")) return { k: "none", strip }; const mine = itemsOf(this.d).filter((i) => i.strip === strip && x >= this.pos(i.start) - 6 && x <= this.pos(i.end) + 6), chosen = chosenItem(this.d), item = mine.find((i) => i.key === chosen?.key) ?? mine.reverse()[0]; if (!item) return { k: "none", strip }
    const p = this.grips(item), near = (q: { x: number; y: number }, r = 8) => Math.hypot(x - q.x, y - q.y) <= r, wide = p.b - p.a > 36
    for (let n = 0; n < item.levels.length; n++) { const kt = item.levels[n]!.t + item.zero; if (near({ x: this.pos(kt), y: lineY(item, kt, p.top, p.tall) })) return { k: "key", item, n } }
    if (wide) { if (near(p.up, 9) && item.json.loop !== undefined || near(p.up, 9)) return { k: "up", item }; if (near(p.down, 9)) return { k: "down", item }; if (item.up * this.pps.x > 24 && near(p.upbend)) return { k: "upbend", item }; if (item.down * this.pps.x > 24 && near(p.downbend)) return { k: "downbend", item } }
    if (item.kind === "audio" && wide) { if (x - p.a < 6) return { k: "in", item }; if (p.b - x < 6) return { k: "out", item } }
    if (x > p.a && x < p.b && Math.abs(y - lineY(item, t, p.top, p.tall)) < 5) return { k: "line", item }
    return x >= p.a && x <= p.b ? { k: "body", item } : { k: "none", strip }
  }
  /** What the Range tool takes between two places: whole frames, on the sound of the clips and the audio tracks. */
  private ranged(x0: number, y0: number, x1: number, y1: number) { const d = this.d, fps = d.view.fps, f = (x: number) => clamp(Math.round(this.at(x) * fps), 0, d.cutter.total), n = (y: number) => clamp(Math.floor(y / this.s.tall), 0, this.strips.length - 1), [a, b] = [f(Math.min(x0, x1)), f(Math.max(x0, x1))], [p, q] = [n(Math.min(y0, y1)), n(Math.max(y0, y1))]; return { a, b, tracks: this.strips.slice(p, q + 1).filter((t) => t[0] !== "V" && !d.cutter.isLocked(t)) } }
  private static readonly CURSOR: Record<Grip["k"], string> = { key: "move", up: "ew-resize", down: "ew-resize", upbend: "ns-resize", downbend: "ns-resize", line: "ns-resize", in: "ew-resize", out: "ew-resize", body: "default", none: "grab" }
  private touch() {
    const cv = this.cv, d = this.d; let g: Grip = { k: "none", strip: -1 }, x0 = 0, y0 = 0, now0 = 0, mode: "" | "wait" | "pan" | "held" | "range" = "", speed: Array<{ t: number; x: number }> = [], track = ""
    const at = (e: MouseEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }, live = (steps: ReadonlyArray<Step>) => { if (!steps.length) return; if (!d.busy) d.begin("sound", onlyOf(chosenItem(d))); d.live(steps) }
    cv.onpointerdown = (e) => {
      if (e.button) return; cv.setPointerCapture(e.pointerId); const p = at(e); x0 = p.x; y0 = p.y; now0 = d.now; if (d.cutter.tool === "range") { mode = "range"; d.cutter.pickRange(undefined); return } g = this.hit(p.x, p.y); mode = "wait"; speed = [{ t: performance.now(), x: p.x }]
      if (g.k !== "none") { track = g.item.track; if (chosenItem(d)?.key !== g.item.key) choose(d, g.item); if (this.s.track !== track) { this.s.track = track; this.s.tell() } if (g.k === "line" && e.altKey) { const t = this.at(p.x), steps = addKey(g.item, t); if (steps.length) { live(steps); buzz(6); const i = chosenItem(d), n = i?.levels.findIndex((k) => Math.abs(k.t + i.zero - t) < 0.02) ?? -1; if (i && n >= 0) { g = { k: "key", item: i, n }; mode = "held" } } } }
    }
    cv.onpointermove = (e) => {
      const p = at(e), dx = p.x - x0, dy = p.y - y0; if (mode === "range") { d.cutter.pickRange(Math.abs(dx) < 3 ? undefined : this.ranged(x0 + (now0 - d.now) * this.pps.x, y0, p.x, p.y)); return wake() } if (!mode) { if (d.cutter.tool === "range") { cv.style.cursor = "crosshair"; return } const h = this.hit(p.x, p.y); if (JSON.stringify([h.k, "item" in h ? h.item.key : ""]) !== JSON.stringify([this.hover.k, "item" in this.hover ? this.hover.item.key : ""])) { this.hover = h; cv.style.cursor = Lanes.CURSOR[h.k]; wake() } return }
      if (mode === "wait") { if (Math.hypot(dx, dy) < 3) return; if (g.k === "none" || g.k === "body" && g.item.kind !== "audio") { mode = "pan"; now0 = d.grab() } else mode = "held" }
      if (mode === "pan") { speed.push({ t: performance.now(), x: p.x }); if (speed.length > 6) speed.shift(); d.drag(now0 - dx / this.pps.x, this.W / this.pps.x); return }
      if (g.k === "none") return; const i = g.item, fine = e.shiftKey ? 0.2 : 1, tall = this.s.tall - PAD * 2, sec = dx / this.pps.x, per = (dbAt(1) - dbAt(0.1)) / 0.9 / tall
      if (g.k === "line") live(pull(i, this.at(x0), -dy * fine * per))
      else if (g.k === "key") live(moveKey(i, g.n, i.levels[g.n]!.t + i.zero + sec, i.levels[g.n]!.db - dy * fine * per))
      else if (g.k === "up") live([step.set(`${i.address}.fadeIn`, round(clamp(i.up + sec, 0, i.long - i.down)))])
      else if (g.k === "down") live([step.set(`${i.address}.fadeOut`, round(clamp(i.down - sec, 0, i.long - i.up)))])
      else if (g.k === "upbend") live([step.set(`${i.address}.fadeInCurve`, round(clamp(num(i.json.fadeInCurve, 0) - dy / tall * 2, -1, 1)))])
      else if (g.k === "downbend") live([step.set(`${i.address}.fadeOutCurve`, round(clamp(num(i.json.fadeOutCurve, 0) - dy / tall * 2, -1, 1)))])
      else if (g.k === "body") { const to = this.strips[Math.floor(p.y / this.s.tall)]; live(moved(d, i, sec, to && d.cutter.isLocked(to) ? undefined : to)) }
      else live(trimmed(d, i, g.k === "in", sec))
    }
    const up = (e: PointerEvent) => {
      const m = mode; mode = ""; if (m === "range") return wake(); if (m === "pan") { const a = speed[0]!, b = speed[speed.length - 1]!, v = b.t - a.t > 8 && performance.now() - b.t < 60 ? (b.x - a.x) / (b.t - a.t) * 1000 : 0; d.let(-v / this.pps.x) } else if (d.busy) d.commit()
      else if (m === "wait" && g.k === "none" && e.type === "pointerup") { if (d.sel) d.select(null); else d.glide(this.at(x0)) }
      wake()
    }
    cv.onpointerup = up; cv.onpointercancel = up; cv.onpointerleave = () => { this.hover = { k: "none", strip: -1 }; wake() }
    // Back to how it is without the setting, as a double press does in Resolve.
    cv.ondblclick = (e) => { if (d.cutter.tool === "range") return; const p = at(e), h = this.hit(p.x, p.y); if (h.k === "none" || h.k === "body") return; const i = h.item, a = i.address; live(h.k === "key" ? dropKey(i, h.n) : h.k === "up" ? [step.set(`${a}.fadeIn`, i.kind === "layer" ? 0 : null)] : h.k === "down" ? [step.set(`${a}.fadeOut`, i.kind === "layer" ? 0 : null)] : h.k === "upbend" ? [step.set(`${a}.fadeInCurve`, null)] : h.k === "downbend" ? [step.set(`${a}.fadeOutCurve`, null)] : h.k === "line" ? [step.set(`${a}.volume`, i.kind === "layer" ? 1 : null), step.set(`${a}.levels`, null)] : []); if (d.busy) d.commit() }
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); this.pps.jump(clamp(this.pps.x * Math.exp(-e.deltaY * 0.004), MIN, MAX)); wake() }
      else if (e.shiftKey) { e.preventDefault(); this.tall(this.s.tall * Math.exp(-(e.deltaY || e.deltaX) * 0.003)) }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); d.seek(d.time + e.deltaX / this.pps.x) }
    }
    this.el.addEventListener("wheel", wheel, { passive: false })
    this.ruler.onpointerdown = (e) => { this.ruler.setPointerCapture(e.pointerId); const from = d.grab(), x = e.clientX; let far = false; this.ruler.onpointermove = (m) => { far ||= Math.abs(m.clientX - x) > 3; if (far) d.drag(from - (m.clientX - x) / this.pps.x, this.W / this.pps.x) }; this.ruler.onpointerup = () => { this.ruler.onpointermove = this.ruler.onpointerup = null; d.let(0); if (!far) d.glide(this.at(x - this.ruler.getBoundingClientRect().left)) } }
  }

  // ---- drawing
  private draw() {
    const d = this.d, rows = this.strips, tall = this.s.tall; this.cv.style.height = `${rows.length * tall}px`
    const { g, w, h } = fitCanvas(this.cv); if (!w || !h) return; this.W = w; const chosen = chosenItem(d)?.key, table = tableOf(d), z = this.pps.x, x = (t: number) => this.pos(t), sorted = [...itemsOf(d)].sort((a, b) => +(a.key === chosen) - +(b.key === chosen))
    g.strokeStyle = ink("border"); g.lineWidth = 1; for (let i = 1; i <= rows.length; i++) { g.beginPath(); g.moveTo(0, i * tall - 0.5); g.lineTo(w, i * tall - 0.5); g.stroke() }
    if (this.s.track) { const i = rows.indexOf(this.s.track); if (i >= 0) { g.fillStyle = ink("muted"); g.fillRect(0, i * tall, w, tall - 1) } }
    for (const i of sorted) {
      const p = this.grips(i), on = i.key === chosen, heard = table.numbers[i.strip * 54 + 2] !== 0 && !i.json.off; if (p.b < -10 || p.a > w + 10) continue
      const a = p.a + 0.5, n = Math.max(3, p.b - p.a - 1); g.save(); g.globalAlpha = heard ? 1 : 0.4; box(g, a, p.top + 0.5, n, p.tall - 1); g.fillStyle = ink(on ? "accent" : "card"); g.fill(); g.strokeStyle = ink(on ? "muted-foreground" : "border"); g.lineWidth = 1; g.stroke(); g.clip()
      g.fillStyle = ink("meta-foreground"); g.globalAlpha *= 0.7; drawWave(g, i, d.levels.get(i.src), x, z, p.top + 1, p.tall - 2, w); g.globalAlpha = heard ? 1 : 0.4
      if (n > 40) { g.font = `500 11px ${FONT}`; g.textBaseline = "alphabetic"; g.textAlign = "left"; const from = Math.max(p.a, 0) + (Math.max(p.a, 0) === p.a && i.up * z < 30 ? 18 : 8), text = i.name; if (from + 20 < p.b) { g.fillStyle = ink("muted-foreground"); g.fillText(text, from, p.top + p.tall - 8, Math.max(10, p.b - from - 8)) } }
      const fade = (from: number, to: number) => { g.beginPath(); for (let k = 0; k <= 24; k++) { const t = from + (to - from) * k / 24, y = p.top + p.tall * (1 - fadeAt(i, clamp(t, i.start, i.end))); if (k) g.lineTo(x(t), y); else g.moveTo(x(t), y) } g.strokeStyle = ink("muted-foreground"); g.lineWidth = 1; g.stroke() }
      if (i.up > 0) fade(i.start, i.start + i.up); if (i.down > 0) fade(i.end - i.down, i.end)
      drawLine(g, i, x, p.top, p.tall, w, ink(on ? "foreground" : "muted-foreground"), ink("background"), true)
      const over = this.hover.k !== "none" && this.hover.item.key === i.key
      if ((on || over) && n > 36) { const dot = (q: { x: number; y: number }, r = 4) => { g.beginPath(); g.arc(q.x, q.y, r, 0, 7); g.fillStyle = ink("background"); g.fill(); g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; g.stroke() }; dot({ x: Math.max(p.up.x, p.a + 7), y: p.up.y }); dot({ x: Math.min(p.down.x, p.b - 7), y: p.down.y }); if (i.up * z > 24) dot(p.upbend, 3); if (i.down * z > 24) dot(p.downbend, 3) }
      g.restore()
    }
    const r = this.recorder.now(); if (r) { const i = rows.indexOf(r.track), a = this.pos(r.from), b = this.pos(r.to); if (i >= 0 && b > a) { const top = i * tall + PAD; g.save(); box(g, a, top, Math.max(3, b - a), tall - PAD * 2); g.fillStyle = ink("card"); g.fill(); g.strokeStyle = ink("destructive"); g.stroke(); g.clip(); g.fillStyle = ink("destructive"); for (let p = Math.max(0, Math.floor(a)); p < Math.min(w, b); p += 2) { const v = r.level(this.at(p) - r.from) * (tall - PAD * 2) / 2; g.fillRect(p, top + (tall - PAD * 2) / 2 - Math.max(0.5, v), 1.4, Math.max(1, v * 2)) } g.restore() } }
    const taken = d.cutter.range; if (taken) { const fps = d.view.fps, a = this.pos(taken.a / fps), b = this.pos(taken.b / fps); for (const t of taken.tracks) { const i = rows.indexOf(t); if (i < 0) continue; g.fillStyle = ink("overlay"); g.globalAlpha = 0.5; g.fillRect(a, i * tall, b - a, tall - 1); g.globalAlpha = 1; g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; g.strokeRect(a + 0.75, i * tall + 0.75, Math.max(1, b - a - 1.5), tall - 2.5) } }
    g.fillStyle = ink("foreground"); g.fillRect(w / 2 - 1, 0, 2, h); this.drawRuler(z)
    // What's under the hand while it's pulled, in dB.
    if (this.d.busy) { const c = chosenItem(d); if (c && this.hover.k !== "none" && ["line", "key"].includes(this.hover.k)) { const db = this.hover.k === "key" ? c.levels[Math.min(this.hover.n, c.levels.length - 1)]?.db ?? 0 : toDb(gain(c.json.volume, c.kind === "layer" ? 0 : 1)), text = db <= -60 ? "Silent" : `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`; g.font = '500 12px "IBM Plex Mono", monospace'; const n = g.measureText(text).width + 16, px = clamp(this.pos(Math.max(c.start, Math.min(d.now, c.end))) + 10, 4, w - n - 4), y = this.top(c.strip) + 8; box(g, px, y, n, 22, 6); g.fillStyle = ink("foreground"); g.fill(); g.fillStyle = ink("background"); g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(text, px + 8, y + 11.5) } }
  }
  private drawRuler(z: number) {
    const { g, w, h } = fitCanvas(this.ruler); if (!w) return; const by = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((k) => k * z > 70) ?? 1200; g.font = '500 11px "IBM Plex Mono", monospace'; g.fillStyle = ink("meta-foreground"); g.textBaseline = "middle"; g.textAlign = "center"
    for (let k = Math.max(0, Math.floor(this.at(-40) / by)); k * by <= Math.min(this.d.view.seconds + 1e-6, this.at(w + 40)); k++) { const t = k * by, p = this.pos(t); if (Math.abs(p - w / 2) < 28) continue; g.fillText(`${Math.floor(t / 60)}:${(t % 60).toFixed(by < 1 ? 1 : 0).padStart(by < 1 ? 4 : 2, "0")}`, p, h / 2) }
    g.fillStyle = ink("foreground"); box(g, w / 2 - 5, h - 12, 10, 12, 4); g.fill()
  }
}

/** Where a piece of audio goes when it's carried by `sec` seconds, and to another track. */
export const moved = (d: Desk, i: Item, sec: number, to?: string): ReadonlyArray<Step> => {
  const j = i.json, by = clamp(sec, -i.start, Math.max(0, d.view.seconds - i.start - 0.05)), track = to && /^A\d/.test(to) ? to : i.track, start = round(num(j.start, 0) + by)
  return [step.set(`${i.address}.start`, start), ...(typeof j.end === "number" ? [step.set(`${i.address}.end`, round(j.end + by))] : []), ...(track !== j.track ? [step.set(`${i.address}.track`, track)] : [])]
}
/** An end of a piece of audio, pulled by `sec` seconds, as far as its file goes. */
export const trimmed = (d: Desk, i: Item, first: boolean, sec: number): ReadonlyArray<Step> => {
  const j = i.json, start = num(j.start, 0), file = d.facts.get(i.src)?.seconds ?? Infinity
  if (first) { const by = clamp(sec, Math.max(-i.from / i.rate, -i.start), i.long - 0.1); return [step.set(`${i.address}.start`, round(start + by)), step.set(`${i.address}.in`, round(i.from + by * i.rate)), ...(typeof j.end === "number" ? [] : [step.set(`${i.address}.end`, round(start + i.long))]), ...(i.levels.length ? [step.set(`${i.address}.levels`, (j.levels as Array<{ t: number }>).map((k) => ({ ...k, t: round(k.t - by) })))] : [])] }
  const long = clamp(i.long + sec, 0.1, Math.min(i.loops ? Infinity : (file - i.from) / i.rate, d.view.seconds - i.start)); return [step.set(`${i.address}.end`, round(start + long))]
}

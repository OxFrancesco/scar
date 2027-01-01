// What a command of the timeline asks for: a speed, a length, a moment to go to, a marker's name and note, and which settings to paste.
import { button, el } from "../pages/kit.ts"
import * as C from "./cut.ts"
import { type Ask, COLOURS } from "./cutter.ts"
import type { Desk } from "./desk.ts"
import { clamp } from "./feel.ts"
import { DOTS, timecode } from "./tracks.ts"

/** Reads a time as Resolve does: pairs of digits from the right are frames, seconds, minutes and hours, a point is a pair of zeros, and + or - counts from `now`. */
export const typedTime = (s: string, fps: number, now: number): number | undefined => {
  const t = s.trim().replace("−", "-"), sign = /^[+-]/.exec(t)?.[0], body = t.replace(/^[+-]/, ""); if (!body || !/^[\d:.;]+$/.test(body)) return undefined
  const pairs = (p: string) => { const o: number[] = []; for (let e = p.length; e > 0; e -= 2) o.unshift(Number(p.slice(Math.max(0, e - 2), e))); return o }, parts = /[:;]/.test(body) ? body.split(/[:;]/).map(Number) : body.split(".").flatMap((p) => p ? pairs(p) : [0])
  if (parts.some((x) => !Number.isFinite(x)) || parts.length > 4) return undefined; const [f = 0, sec = 0, m = 0, h = 0] = [...parts].reverse(), n = Math.round((h * 3600 + m * 60 + sec) * fps + f); return sign === "+" ? now + n : sign === "-" ? now - n : n
}

const NAMES: Record<string, string> = { zoom: "Zoom", look: "Look", volume: "Volume", speed: "Speed", fit: "Fit", focus: "Focus", crop: "Crop", box: "Frame", at: "Position", width: "Width", radius: "Corner radius", color: "Colour", opacity: "Opacity", enter: "Enter transition", exit: "Exit transition", fadeIn: "Fade in", fadeOut: "Fade out", grade: "Grade", move: "Transform", blend: "Blend", mask: "Mask", flip: "Flip", effects: "Effects", key: "Green screen", eq: "Equaliser", compressor: "Compressor", gate: "Gate", duck: "Duck under speech", size: "Font size", font: "Font", weight: "Weight", align: "Alignment", background: "Background", padding: "Padding", outline: "Outline", outlineColor: "Outline colour", shadow: "Shadow", off: "Disabled" }
export const ask = (d: Desk, a: Ask, host: HTMLElement, x: () => number): (() => void) => {
  const k = d.cutter, fps = d.view.fps, close = () => k.set_({ ask: undefined }), field = (label: string, value: string, wide = false) => { const i = el("input", "field"); i.value = value; i.ariaLabel = label; i.autocomplete = "off"; return { i, row: el("label", wide ? "asked long" : "asked", el("span", "", label), i) } }
  const box = el("form", "asking"); box.role = "dialog"; let first: HTMLElement | undefined, enter = () => {}
  if (a.what === "time") { const f = field("Timecode", ""); f.i.placeholder = timecode(k.frame, fps); box.append(f.row); first = f.i; enter = () => { const t = typedTime(f.i.value, fps, k.frame); if (t !== undefined) k.go(clamp(t, 0, k.total)); close() } }
  else if (a.what === "speed" || a.what === "duration") {
    const t = k.cut.things.filter((t) => k.picked.has(t.key)), one = t.find((x) => !C.heard(x)) ?? t[0]; if (!one) { queueMicrotask(close); return () => {} }
    const along = el("input"); along.type = "checkbox"; along.checked = k.tool === "trim"; const row = el("label", "asked check", el("span", "", "Ripple timeline"), along)
    if (a.what === "duration") { const f = field("Duration", timecode(one.len, fps)); box.append(f.row, row); first = f.i; enter = () => { const n = typedTime(f.i.value, fps, one.len); close(); if (n) k.duration(n, along.checked) } }
    else {
      const pct = field("Speed (%)", String(Math.round((one.rate || 1) * 1000) / 10)), long = field("Duration", timecode(one.len, fps)), seconds = one.to - one.from; first = pct.i
      pct.i.oninput = () => { const v = parseFloat(pct.i.value.replace(",", ".")); if (v > 0) long.i.value = timecode(Math.max(1, Math.round(seconds / (v / 100) * fps)), fps) }; long.i.oninput = () => { const n = typedTime(long.i.value, fps, one.len); if (n) pct.i.value = String(Math.round(seconds / (n / fps) * 1000) / 10) }
      box.append(pct.row, long.row, row); enter = () => { const v = parseFloat(pct.i.value.replace(",", ".")); close(); if (v > 0) k.speed(v / 100, along.checked) }
    }
  } else if (a.what === "settings") {
    const all = k.settings; if (!all.length) { queueMicrotask(close); return () => {} } const on = new Set<string>(), checks = all.map((n) => { const c = el("input"); c.type = "checkbox"; c.onchange = () => { if (c.checked) on.add(n); else on.delete(n) }; return el("label", "asked check", el("span", "", NAMES[n] ?? n), c) }); box.append(...checks); first = checks[0]!.querySelector("input")!; enter = () => { close(); if (on.size) k.pasteSettings([...on]) }
  } else if (a.what === "marker") {
    const m = k.markers[a.index]; if (!m) { queueMicrotask(close); return () => {} } const t = m.t, find = () => k.markers.findIndex((x) => x.t === t), turn = `marker ${performance.now()}`, set = (o: Parameters<typeof k.changeMarker>[1]) => { const i = find(); if (i >= 0) k.changeMarker(i, o, turn) }
    const name = field("Name", m.name ?? "", true), note = el("textarea", "field"); note.value = m.note ?? ""; note.ariaLabel = "Note"; note.rows = 3; const long = field("Duration", m.duration ? timecode(Math.round(m.duration * fps), fps) : "0:00:00", true); name.i.oninput = () => set({ name: name.i.value }); note.oninput = () => set({ note: note.value }); long.i.onchange = () => { const n = typedTime(long.i.value, fps, 0); set({ duration: n && n > 1 ? Math.round(n / fps * 1e4) / 1e4 : undefined }) }
    const dots = COLOURS.map((c) => { const b = el("button", "dot"); b.type = "button"; b.role = "radio"; b.ariaLabel = c; b.title = c; b.style.background = DOTS[c]!; b.ariaChecked = String((m.color ?? "blue") === c); b.onclick = () => { for (const x of dots) x.ariaChecked = String(x === b); set({ color: c }) }; return b }), row = el("div", "dots", ...dots); row.role = "radiogroup"; row.ariaLabel = "Colour"
    box.append(name.row, el("label", "asked long", el("span", "", "Note"), note), long.row, row); first = name.i; enter = close
    box.append(el("div", "ask-ends", button("Delete", () => { const i = find(); if (i >= 0) k.removeMarker(i) }), button("Done", () => box.requestSubmit(), { kind: "secondary" })))
  }
  if (a.what === "flags") {
    const turn = `flags ${performance.now()}`, has = (c: string) => a.srcs.every((s) => k.flagsOf(s).includes(c)), tell = () => dots.forEach((b, i) => { b.ariaPressed = String(has(COLOURS[i]!)) })
    const dots = COLOURS.map((c) => { const b = el("button", "dot"); b.type = "button"; b.ariaLabel = c; b.title = c; b.style.background = DOTS[c]!; b.onclick = () => { k.flip(a.srcs, c, turn); tell() }; return b }), row = el("div", "dots", ...dots); row.role = "group"; row.ariaLabel = "Flags"; tell(); first = dots[0]!; enter = close
    box.append(row, el("div", "ask-ends", button("Clear", () => { k.setFlags(a.srcs, () => [], turn); close() }), button("Done", close, { kind: "secondary" })))
  }
  if (a.what !== "marker" && a.what !== "flags") box.append(el("div", "ask-ends", button("Cancel", close), button(a.what === "time" ? "Go" : a.what === "settings" ? "Paste" : "Apply", () => box.requestSubmit(), { kind: "secondary" })))
  box.onsubmit = (e) => { e.preventDefault(); enter() }; box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close() } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); e.stopPropagation(); box.requestSubmit() } else if (e.key !== "Tab") e.stopPropagation() }
  const away = (e: PointerEvent) => { if (!box.contains(e.target as Node)) close() }; host.append(box); box.style.left = `${clamp(x() - box.offsetWidth / 2, 8, host.clientWidth - box.offsetWidth - 8)}px`; addEventListener("pointerdown", away, true); first?.focus(); if (first instanceof HTMLInputElement && first.type === "text") first.select()
  return () => { removeEventListener("pointerdown", away, true); box.remove() }
}

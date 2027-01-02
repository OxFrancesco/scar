// How a video is exported: a preset, or everything by hand. Only what this browser or computer can write is offered.
import type { Desk } from "../../page/desk.ts"
import { frameAt, mark, marks, onMarks, range } from "../../page/marks.ts"
import { clock } from "../../page/picture.ts"
import type { Can } from "../../services/Export.ts"
import { size as bytesOf } from "../../services/Problem.ts"
import { bitsOf, type How } from "../../services/Queue.ts"
import { written } from "../commands.ts"
import { button, choose, el, type Hand, menu, number, section, toggle } from "../kit.ts"
import type { Fill, Room } from "../room.ts"

type Kind = How["kind"]
type Codec = NonNullable<How["codec"]>
interface Wish { preset: string; name: string; kind: Kind; codec: Codec; profile: NonNullable<How["profile"]>; /** Pixels of the short side. */ short: number; fps: number; quality: How["quality"] | "rate"; mbits: number; sound: boolean; kbits: string; marked: boolean }
const KINDS: Record<Kind, string> = { mp4: "MP4", mov: "QuickTime", webm: "WebM", mkv: "Matroska", wav: "WAV", mp3: "MP3", m4a: "M4A", ogg: "Ogg Opus", flac: "FLAC", png: "PNG", jpg: "JPEG", webp: "WebP" }, CODECS: Record<Codec, string> = { h264: "H.264", h265: "H.265", av1: "AV1", vp9: "VP9", prores: "ProRes" }
const FITS: Partial<Record<Kind, ReadonlyArray<Codec>>> = { mp4: ["h264", "h265", "av1"], mov: ["prores", "h264", "h265"], webm: ["vp9", "av1"], mkv: ["h264", "h265", "av1", "vp9"] }
const PROFILES: ReadonlyArray<readonly [NonNullable<How["profile"]>, string]> = [["proxy", "Proxy"], ["lt", "LT"], ["standard", "422"], ["hq", "422 HQ"], ["4444", "4444"]]
const isStill = (k: Kind) => k === "png" || k === "jpg" || k === "webp", isSound = (k: Kind) => k === "wav" || k === "mp3" || k === "m4a" || k === "ogg" || k === "flac"
const EVEN = (x: number) => Math.max(16, Math.round(x / 2) * 2)

interface Preset { readonly id: string; readonly name: string; readonly why?: (d: Desk, can: Can) => string; readonly set: (d: Desk, can: Can) => Partial<Wish> }
const shape = (d: Desk) => { const a = d.core.answer!; return { w: a.width, h: a.height, short: Math.min(a.width, a.height), fps: a.fps } }
/** The short side of a video that fits into 4K, Full HD and so on, as those are 16 by 9. A wider one gets lower instead of larger. */
const fitted = (d: Desk, short: number) => { const s = shape(d); return EVEN(Math.min(short, short * 16 / 9 * s.short / Math.max(s.w, s.h))) }
const film = (short: number, quality: Wish["quality"], more: Partial<Wish> = {}) => (d: Desk): Partial<Wish> => ({ kind: "mp4", codec: "h264", short: fitted(d, short), fps: Math.min(60, shape(d).fps), quality, sound: true, kbits: "320", ...more })
const PRESETS: ReadonlyArray<Preset> = [
  { id: "youtube-4k", name: "YouTube 4K", set: film(2160, "best") }, { id: "youtube", name: "YouTube Full HD", set: film(1080, "best") },
  { id: "reels", name: "Reels and Shorts", why: (d) => { const s = shape(d); return s.h >= s.w * 1.6 ? "" : "Requires a vertical (9:16) timeline." }, set: film(1080, "good", { kbits: "192" }) }, { id: "x", name: "X", set: film(1080, "good", { kbits: "192" }) },
  { id: "master", name: "Master", set: (d, can) => ({ ...(can.codecs.includes("prores") ? { kind: "mov", codec: "prores", profile: "hq" } : { kind: "mp4", codec: "h264" }), short: shape(d).short, fps: shape(d).fps, quality: "best", sound: true, kbits: "320" }) },
  { id: "sound", name: "Audio only", set: () => ({ kind: "wav" }) }, { id: "still", name: "Still", set: (d) => ({ kind: "png", short: shape(d).short }) },
]
const kept = new WeakMap<Desk, Wish>()
const wishOf = (d: Desk): Wish => { let w = kept.get(d); if (!w) { const s = shape(d); kept.set(d, w = { preset: "", name: "", kind: "mp4", codec: "h264", profile: "hq", short: s.short, fps: s.fps, quality: "good", mbits: 20, sound: true, kbits: "192", marked: false }) } return w }

export const howOf = (d: Desk, w: Wish): How => {
  const s = shape(d), k = w.short / s.short, [from, to] = range(d), some = w.marked && !isStill(w.kind), both = { width: EVEN(s.w * k), height: EVEN(s.h * k), fps: isStill(w.kind) || isSound(w.kind) ? s.fps : w.fps }
  return { kind: w.kind, ...both, ...(FITS[w.kind] ? { codec: w.codec, ...(w.codec === "prores" ? { profile: w.profile } : {}) } : {}), quality: w.quality === "rate" ? "good" : w.quality, ...(w.quality === "rate" ? { bitrate: Math.round(w.mbits * 1e6) } : {}), sound: isSound(w.kind) || w.sound, soundBits: +w.kbits * 1000, ...(some ? { from, to } : {}), ...(isStill(w.kind) ? { at: d.time } : {}) }
}
/** The setting in a few words, for the list. */
export const saysHow = (h: How) => isStill(h.kind) ? `${h.width} × ${h.height}` : isSound(h.kind) ? KINDS[h.kind] : `${h.width} × ${h.height}, ${h.fps} fps, ${CODECS[h.codec ?? "h264"]}`

export const settings: Fill = (room, node) => {
  const d = room.desk, w = wishOf(d); let can: Can = { kinds: [], codecs: [] }, asked = "", over = false, offs: Array<() => void> = []
  const top = el("div"), form = el("div", "delivering"), foot = el("div", "deliver-foot"); node.append(top, form, foot)
  /** Changes a wish by hand, which is no preset any more. */
  const set = (more: Partial<Wish>, again = true) => { Object.assign(w, more, "preset" in more ? {} : { preset: "" }); settle(); if (again) draw(); else ends(); void ask() }
  /** Keeps what doesn't go together apart. */
  const settle = () => { if (can.kinds.length && !can.kinds.includes(w.kind)) w.kind = can.kinds[0]!; const all = (FITS[w.kind] ?? []).filter((c) => can.codecs.includes(c)); if (all.length && !all.includes(w.codec)) w.codec = all[0]! }
  const ask = async () => { const h = howOf(d, w), k = `${h.width} ${h.height} ${h.fps}`; if (k === asked) return; asked = k; const c = await room.can(h.width, h.height, h.fps); if (over || asked !== k) return; can = c; const was = JSON.stringify(w); settle(); if (was !== JSON.stringify(w) || !form.childElementCount) { /* what was chosen can't be written at this size */ } draw() }
  const live = <A,>(f: (v: A) => void): Hand<A> => ({ live: f, done: () => {} }), pick = <A extends string>(label: string, items: ReadonlyArray<readonly [A, string]>, now: A, f: (v: A) => void) => { const c = menu(label, items, live(f)); c.set(now); return c.el }
  const draw = () => {
    if (!can.kinds.length) return; const s = shape(d), codecs = (FITS[w.kind] ?? []).filter((c) => can.codecs.includes(c)), sizes = [...[2160, 1440, 1080, 720].map((x) => fitted(d, x)), s.short].filter((x, i, a) => a.indexOf(x) === i && Math.max(s.w, s.h) * x / s.short <= 8192).sort((a, b) => b - a), rates = [24, 25, 30, 48, 50, 60, s.fps].filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b), other = !sizes.includes(w.short)
    top.replaceChildren(section("Preset", el("div", "presets", ...PRESETS.map((p) => { const b = el("button", "", p.name), why = p.why?.(d, can) ?? ""; b.type = "button"; b.disabled = !!why; b.title = why; b.ariaPressed = String(w.preset === p.id); b.onclick = () => set({ ...p.set(d, can), preset: p.id }); return b }))))
    const name = el("input", "field"); name.ariaLabel = "File name"; name.placeholder = "Project name"; name.value = w.name; name.oninput = () => { w.name = name.value }; name.onkeydown = (e) => e.stopPropagation()
    const kinds = can.kinds.map((k) => [k, KINDS[k]] as const), parts: HTMLElement[] = [section("File", name, pick("Format", kinds, w.kind, (kind) => set({ kind })), codecs.length ? pick("Codec", codecs.map((c) => [c, CODECS[c]] as const), w.codec, (codec) => set({ codec })) : null, codecs.length && w.codec === "prores" ? pick("Profile", PROFILES, w.profile, (profile) => set({ profile })) : null)]
    if (!isSound(w.kind)) {
      const by = number("Short side", { min: 16, max: Math.floor(8192 * s.short / Math.max(s.w, s.h)), step: 2, digits: 0, unit: " px" }, { live: (v) => { w.short = v; w.preset = ""; ends() }, done: () => set({ short: EVEN(w.short) }) }); by.set(w.short)
      const size = pick("Size", [...sizes.map((x) => [String(x), `${EVEN(s.w * x / s.short)} × ${EVEN(s.h * x / s.short)}`] as const), ["other", "Custom"] as const], other ? "other" : String(w.short), (v) => set({ short: v === "other" ? w.short + 2 : +v }))
      const quality = choose("Quality", [["small", "Small"], ["good", "Good"], ["best", "Best"], ["rate", "Bitrate"]], live<Wish["quality"]>((quality) => set({ quality }))); quality.set(w.quality)
      const mbits = number("Bitrate", { min: 0.5, max: 400, step: 0.5, digits: 1, unit: " Mbit/s", rest: 20 }, { live: (v) => { w.mbits = v; w.preset = ""; ends() }, done: () => {} }); mbits.set(w.mbits)
      parts.push(section("Picture", size, other ? by.el : null, isStill(w.kind) ? null : pick("Frame rate", rates.map((r) => [String(r), `${r} fps`] as const), String(w.fps), (v) => set({ fps: +v })), isStill(w.kind) || w.codec === "prores" ? null : quality.el, !isStill(w.kind) && w.codec !== "prores" && w.quality === "rate" ? mbits.el : null))
    }
    if (!isStill(w.kind)) {
      const on = toggle("Sound", live<boolean>((sound) => set({ sound }))); on.set(w.sound); const loose = isSound(w.kind) ? w.kind !== "wav" && w.kind !== "flac" : w.sound && w.kind !== "mov"
      if (!isSound(w.kind) || loose) parts.push(section("Sound", isSound(w.kind) ? null : on.el, loose ? pick("Audio bitrate", [["128", "128 kbit/s"], ["192", "192 kbit/s"], ["256", "256 kbit/s"], ["320", "320 kbit/s"]], w.kbits, (kbits) => set({ kbits })) : null))
      const which = choose("Range", [["all", "Entire timeline"], ["marked", "In to Out"]], live<string>((v) => set({ marked: v === "marked" }))); which.set(w.marked ? "marked" : "all"); parts.push(section("Range", which.el, w.marked ? ends_ : null))
    }
    form.replaceChildren(...parts); ends()
  }
  const at = () => frameAt(d.time, d.view.fps, d.view.seconds), spot = (which: "in" | "out") => { const b = button(`${which === "in" ? "In" : "Out"}  ${written(which === "in" ? "mark.in" : "mark.out")}`, () => mark(d, which === "in" ? { in: at()[0] } : { out: at()[1] }), { icon: which === "in" ? "mark_in" : "mark_out", only: true }), t = el("button", "num"); t.type = "button"; t.onclick = () => { const m = marks(d)[which]; if (m !== undefined) d.seek(which === "in" ? m : m - 1 / d.view.fps) }; return { b, t } }
  const a = spot("in"), b = spot("out"), ends_ = el("div", "from-to", a.b, a.t, el("span"), b.t, b.b)
  /** What changes while something is held or played. */
  const ends = () => {
    const [from, to] = range(d), h = howOf(d, w), long = w.marked ? to - from : d.view.seconds; a.t.textContent = clock(from); b.t.textContent = clock(to)
    const about = isStill(h.kind) || h.kind === "wav" || h.kind === "flac" || h.codec === "prores" ? 0 : ((isSound(h.kind) ? 0 : bitsOf(h)) + (h.sound ? h.soundBits : 0)) / 8 * long
    const none = !d.view.layers.length && !d.view.doc.audio?.length && d.view.doc.clips.every((c) => !c.src && !c.color), add_ = button("Add to render queue", () => room.queue.add(w.name.trim().replace(/[\\/\x00-\x1f\x7f]/g, "-").replace(/^[.-]+/, "").slice(0, 120) || nameOf(room, w), howOf(d, w)), { icon: "append", kind: "default" }); if (none) { add_.disabled = true; add_.title = "Add a clip to the timeline first" }
    foot.replaceChildren(el("span", "num", none ? "" : isStill(h.kind) ? clock(d.time) : clock(long, false), about && !none ? el("br") : null, about && !none ? `about ${bytesOf(about)}` : null), add_)
  }
  offs = [onMarks(d, () => { if (!w.marked && (marks(d).in !== undefined || marks(d).out !== undefined)) set({ marked: true, preset: w.preset }); else ends() }), d.on((k) => { if (k === "edit" || k === "open") { asked = ""; void ask() } else if (k === "time" && isStill(w.kind)) ends() })]
  void ask(); return () => { over = true; for (const f of offs) f() }
}
const nameOf = (room: Room, w: Wish) => { const base = room.order(Infinity)?.name.replace(/\.\w+$/, "") ?? "video"; return w.preset && w.preset !== "still" && w.preset !== "sound" ? `${base}-${w.preset}` : base }

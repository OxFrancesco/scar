// Everything a button does to the open video, by name. The page's messages carry these, and only this file turns them into changes.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { step } from "../../../core/core.ts"
import type { Desk } from "./desk.ts"
import { STYLES } from "../services/Studio.ts"

const Spot = Schema.Literals(["top", "center", "bottom"])
export const Act = UiSchema.TaggedEnum({
  Play: {}, Undo: {}, Redo: {}, Split: {}, Erase: {}, Closer: {}, Done: {}, Hear: {}, Title: {}, Back: {}, Step: { by: Schema.Number }, Jump: { to: Schema.Literals(["before", "after"]) },
  Text: { text: Schema.String }, Place: { at: Spot }, Voice: { to: Schema.Number, done: Schema.Boolean }, Music: { to: Schema.Number, done: Schema.Boolean }, Duck: { on: Schema.Boolean },
  Captions: { on: Schema.Boolean }, Look: { look: Schema.Number }, CaptionsAt: { at: Spot },
})
export type Act = typeof Act.Type
const round = (x: number) => Math.round(x * 1000) / 1000, FRESH = { enter: "rise", exit: "fade" }
let typed = 0

export const act = (d: Desk, a: Act) => {
  // On wide screens the cutting room has several things in hand, and knows Resolve's ways.
  if (d.cutter.on && (a._tag === "Split" || a._tag === "Erase" && d.sel?.kind !== "words" && d.sel?.kind !== "cut")) return void (a._tag === "Split" ? d.cutter.split() : d.cutter.remove(true))
  if (d.cutter.on && a._tag === "Play") return void d.cutter.play()
  if (d.cutter.on && a._tag === "Done") return d.cutter.clear()
  const v = d.view, s = d.sel, r = d.range(), layer = s?.kind === "layer" ? d.layer(s.id) : undefined, captions = v.layers.find((l) => l.kind === "captions")
  Act.match(a, {
    Play: () => d.play(), Undo: () => d.undo(), Redo: () => d.redo(), Split: () => void d.splitHere(), Done: () => d.select(null), Back: () => d.seek(0),
    Step: ({ by }) => d.seek(d.time + by), Jump: ({ to }) => { const all = [...v.pieces.map((p) => p.start), v.seconds], t = to === "before" ? all.filter((x) => x < d.time - 0.02).pop() : all.find((x) => x > d.time + 0.02); if (t !== undefined) d.glide(t) },
    Erase: () => {
      const c = d.chosen; if (!s) return
      if (c) { if (v.clips.length > 1) d.edit(d.removing(c), { sel: null }) } else if (s.kind === "words" && r) d.edit(d.striking(r[0], r[1]), { sel: null }); else if (s.kind === "cut" && r) d.edit(d.restoring(r[0], r[1]), { sel: null })
      else if (layer) d.edit([step.remove(layer.address)], { sel: null }); else if (s.kind === "music" && (s.id || v.music)) d.edit([step.remove(s.id ?? v.music!.address)], { sel: null })
    },
    Closer: () => { const c = d.chosen; if (!c) return; const next = c.zoom < 1.05 ? 1.2 : c.zoom < 1.28 ? 1.4 : null; d.edit([step.set(`${c.address}.zoom`, next)]) },
    Hear: () => { if (!r) return; const w = v.words[r[0]]!, t = w.at?.start ?? v.words.slice(0, r[0]).reverse().find((x) => x.at)?.at?.end ?? d.time; d.seek(Math.max(0, t - (s?.kind === "cut" ? 1.2 : 0.05))); d.play() },
    Title: () => {
      const said = s?.kind === "words" && r ? v.words.slice(r[0], r[1] + 1).filter((w) => w.at) : [], text = said.map((w) => w.text).join(" ").replace(/[.,;]$/, "") || "Title", start = said[0]?.at?.start ?? d.time, end = Math.min(v.seconds, Math.max(start + 2.5, (said[said.length - 1]?.at?.end ?? 0) + 0.4))
      const from = round(Math.min(start, v.seconds - 0.5)), track = d.cutter.freeTrack("layers", from, end)
      if (d.edit([step.add("layers", { type: "text", text: text[0]!.toUpperCase() + text.slice(1), start: from, end: round(end), ...(track ? { track } : {}), at: captions?.at === "top" ? "bottom" : "top", ...FRESH })])) { const l = d.view.layers[d.view.layers.length - 1]; if (l) { d.select({ kind: "layer", id: l.id }); d.glide(Math.min(l.end - 0.1, l.start + 0.6)) } }
      typed++
    },
    // What's typed in one go is taken back in one go.
    Text: ({ text }) => { if (layer) d.edit([step.set(`${layer.address}.text`, text || " ")], { together: `text ${layer.id} ${typed}` }) },
    Place: ({ at }) => { if (layer) { typed++; d.edit([step.set(`${layer.address}.at`, at)]) } },
    Voice: ({ to, done }) => sliding(d, done, [step.set("clips", v.doc.clips.map((c) => ({ ...c, volume: round(to / 100) })))]),
    Music: ({ to, done }) => { const m = v.music; if (m) sliding(d, done, [step.set(`${m.address}.volume`, round(to / 100))]) },
    Duck: ({ on }) => { const m = v.music; if (m) d.edit([step.set(`${m.address}.duck`, on)]) },
    Captions: ({ on }) => {
      const { of: said, src: from } = captions?.json ?? {}
      // The captions may be all that names the transcript. The text stays when they go.
      if (!on) { if (captions) d.edit([...(typeof said === "string" && typeof from === "string" && !v.doc.words?.[said] ? [step.set("words", { ...v.doc.words, [said]: from })] : []), step.remove(captions.address)]); return }
      const [of, src] = Object.entries(v.doc.words ?? {})[0] ?? []; const track = d.cutter.freeTrack("layers", 0); if (of && src) d.edit([step.add("layers", { id: "said", type: "captions", src, of, at: "bottom", ...STYLES[0], ...(track ? { track } : {}) })])
    },
    Look: ({ look }) => { if (!captions) return; const { color: _1, active: _2, plate: _3, outline: _4, shadow: _5, weight: _6, ...rest } = captions.json; d.edit([step.set(`layers[${captions.index}]`, { ...rest, ...STYLES[look] })]) },
    CaptionsAt: ({ at }) => { if (captions) d.edit([step.set(`${captions.address}.at`, at)]) },
  })
}
const sliding = (d: Desk, done: boolean, f: Parameters<Desk["live"]>[0]) => { if (!d.busy) d.begin(); d.live(f); if (done) d.commit() }

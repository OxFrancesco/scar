// The inspector's part for sound: the volume, pan, fades and pitch of a clip, a video layer or a piece of audio, how loud it should be, and steady noise.
import { Effect } from "effect"
import { step } from "../../../../../core/core.ts"
import type { Loudness } from "../../../../../core/mixer.ts"
import type { Desk } from "../../../page/desk.ts"
import { HUSH, type Item, addKey, chosenItem, crossfade, levels, toDb, volume } from "../../../page/sounding.ts"
import { gain } from "../../../page/view.ts"
import { command } from "../../commands.ts"
import { button, el, follow, menu, number, section, slider } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { sounds } from "../../sound/state.ts"

/** What clips are brought to, in LUFS. */
export const TARGETS: ReadonlyArray<readonly [string, string]> = [["-14", "YouTube, -14 LUFS"], ["-16", "Voice, -16 LUFS"], ["-23", "Broadcast in Europe, -23 LUFS"], ["-24", "Broadcast in the USA, -24 LUFS"], ["-27", "Netflix, -27 LUFS"]]
const SHAPES: ReadonlyArray<readonly [string, string]> = [["0", "Straight"], ["0.5", "Equal Power"], ["1", "Loud Early"], ["-1", "Loud Late"]]
let target = "-16"
const num = (v: unknown, o: number) => typeof v === "number" ? v : o, round = (x: number, by = 100) => Math.round(x * by) / by

export const sound: Fill = (room, node) => {
  const d = room.desk, item = () => chosenItem(d), at = (k: string, plain: number, by = 100) => sounds<number>(d, (v) => { const i = item(); return i ? [step.set(`${i.address}.${k}`, Math.abs(v - plain) < 1e-6 ? null : round(v, by))] : [] })
  const loud = slider("Volume", { min: HUSH, max: 20, step: 0.1, rest: 0, digits: 1, unit: " dB" }, sounds<number>(d, (v) => { const i = item(); return i ? volume(i, v) : [] }))
  const pan = slider("Pan", { min: -1, max: 1, step: 0.01, rest: 0, digits: 2 }, at("pan", 0)), noise = slider("Noise Removal", { min: 0, max: 100, step: 1, rest: 0, digits: 0, unit: "%" }, sounds<number>(d, (v) => { const i = item(); return i ? [step.set(`${i.address}.denoise`, v ? v / 100 : null)] : [] }))
  const pitch = number("Pitch", { min: -24, max: 24, step: 0.1, rest: 0, digits: 1, unit: " st" }, at("pitch", 0, 10))
  const fades = (k: "fadeIn" | "fadeOut") => sounds<number>(d, (v) => { const i = item(); if (!i) return []; const other = k === "fadeIn" ? i.down : i.up; return [step.set(`${i.address}.${k}`, v < 0.005 && i.kind !== "layer" ? null : round(Math.min(v, Math.max(0, i.long - other))))] })
  const up = number("Fade In", { min: 0, max: 30, step: 0.01, rest: 0, digits: 2, unit: " s" }, fades("fadeIn")), down = number("Fade Out", { min: 0, max: 30, step: 0.01, rest: 0, digits: 2, unit: " s" }, fades("fadeOut"))
  const shape = menu<string>("Fade Shape", SHAPES, sounds<string>(d, (v) => { const i = item(); return i ? (["fadeInCurve", "fadeOutCurve"] as const).map((k) => step.set(`${i.address}.${k}`, +v ? +v : null)) : [] }))
  const key = button("Add a Volume Key", () => { const i = item(); if (i) d.edit(addKey(i, d.time)) }, { kind: "secondary" }), clear = button("Remove Keys", () => { const i = item(); if (i) d.edit([levels(i, [])]) })
  // How loud a sound is by itself, and the volume that brings it to the target.
  const to = menu<string>("Bring To", TARGETS, { live: (v) => { target = v }, done: () => {} }), words = el("p", "nothing"); let stop: AbortController | undefined
  const normal = button("Normalise", () => void normalise(), { kind: "secondary" })
  const normalise = async () => {
    const i = item(); if (!i || stop) return; stop = new AbortController(); const label = normal.querySelector("span"), whole = spanOf(d, i), [from, till] = whole
    const l: Loudness | undefined = await Effect.runPromise(room.ears.ask("loudness", { plays: d.plays(), of: i.kind === "clip" ? "clips" : i.kind === "layer" ? "layers" : "audio", item: i.index, from, to: till }, { say: (p) => { if (label) label.textContent = `${Math.round(p * 100)}%` } }), { signal: stop.signal }).catch(() => undefined)
    stop = undefined; if (label) label.textContent = "Normalise"; const now = item(); if (!now || now.address !== i.address) return
    if (!l || l.whole <= -69) { words.textContent = "It's silent, so there's nothing to bring up."; words.hidden = false; return }
    const by = +target - l.whole, db = Math.min(40, Math.max(HUSH + 0.1, toDb(gain(i.json.volume, i.kind === "layer" ? 0 : 1)) + by)); d.edit([step.set(`${i.address}.volume`, `${round(db)}dB`)])
    // A volume alone, as in Resolve, so peaks can end up over full scale.
    words.textContent = `It was at ${l.whole.toFixed(1)} LUFS. Its peaks are at ${(l.peak + by).toFixed(1)} dB now${l.peak + by > -1 ? ", so turn on the limiter of Main." : "."}`; words.hidden = false
  }
  const part = section("Sound", loud.el, pan.el, up.el, down.el, shape.el, pitch.el, noise.el, el("div", "pair", key, clear), to.el, normal, words); to.set(target); words.hidden = true; let had = ""
  const show = () => {
    const i = item(); part.hidden = !i; if (!i) return; if (i.address !== had) { had = i.address; words.hidden = true }
    const j = i.json; loud.set(i.db === -Infinity ? HUSH : Math.max(HUSH, i.db)); pan.set(num(j.pan, 0)); pitch.set(num(j.pitch, 0)); noise.set(num(j.denoise, 0) * 100); up.set(i.kind === "clip" ? num(j.fadeIn, 0) : i.up); down.set(i.kind === "clip" ? num(j.fadeOut, 0) : i.down); clear.hidden = !i.levels.length
    const c = num(j.fadeInCurve, 0), q = num(j.fadeOutCurve, 0); shape.set(c === q ? SHAPES.find(([v]) => +v === c)?.[0] ?? "" : ""); shape.el.hidden = !(i.up > 0 || i.down > 0)
  }
  // Resolve's key for the usual transition of sound. A clip's own sound goes with its picture, so that has no other one.
  const cross = command("transition.audio", () => { const i = item(); if (d.cutter.on || i && i.kind !== "audio") return false; const steps = crossfade(d, d.time, i); return steps.length ? (d.edit(steps), true) : false })
  node.append(part); const off = follow(d, show), files = d.on((k) => { if (k === "files") show() }); return () => { cross(); off(); files(); stop?.abort() }
}
/** All of a clip, struck words and other pieces of it in between, or the sound itself. */
const spanOf = (d: Desk, i: Item): readonly [number, number] => { if (i.kind !== "clip") return [i.start, i.end]; const all = d.view.pieces.filter((p) => p.clip.index === i.index); return [all[0]!.start, all[all.length - 1]!.end] }

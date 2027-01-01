// The keys of the Sound page, as in Resolve's Fairlight page. What only concerns a piece of audio is left to others when none is chosen.
import { type Step, step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { type Item, HUSH, chosenItem, itemsOf, pull, volume } from "../../page/sounding.ts"
import { clamp } from "../../page/feel.ts"
import { command } from "../commands.ts"
import { type Lanes, moved, trimmed } from "./lanes.ts"
import { type State, jsonOf, mix, set } from "./state.ts"

const round = (x: number) => Math.round(x * 1000) / 1000
/** Cuts a piece of audio in two at a second of the video. */
export const cut = (i: Item, t: number): ReadonlyArray<Step> => {
  const by = round(t - i.start); if (by < 0.02 || i.long - by < 0.02) return []; const { id: _i, fadeIn: _a, fadeInCurve: _b, levels: k, ...rest } = i.json, start = typeof i.json.start === "number" ? i.json.start : 0
  const second = { ...rest, track: i.track, start: round(start + by), in: round(i.from + (i.loops ? by % i.loops : by) * i.rate), end: round(start + i.long), ...(Array.isArray(k) ? { levels: (k as Array<{ t: number }>).map((x) => ({ ...x, t: round(x.t - by) })) } : {}) }
  return [step.set(`${i.address}.track`, i.track), step.set(`${i.address}.end`, round(start + by)), step.set(`${i.address}.fadeOut`, null), step.set(`${i.address}.fadeOutCurve`, null), step.add("audio", second)]
}
export const keys = (d: Desk, s: State, lanes: Lanes) => {
  const sound = (f: (i: Item) => ReadonlyArray<Step> | false) => () => { const i = chosenItem(d); if (i?.kind !== "audio") return false; if (d.cutter.isLocked(i.track)) return true; const steps = f(i); if (steps === false) return false; if (steps.length) d.edit(steps); return true }
  const frame = 1 / d.view.fps, nudge = (n: number) => sound((i) => moved(d, i, n * frame)), under = (i: Item) => d.time > i.start + 0.02 && d.time < i.end - 0.02
  /** The chosen track, or that of the chosen sound. */
  const track = () => s.track || chosenItem(d)?.track || "", flip = (k: "solo" | "mute") => () => { const id = track(); if (!id) return false; mix(d, set(id, k, jsonOf(d, id)[k] ? null : true)); return true }
  const louder = (by: number) => () => { const i = chosenItem(d); if (!i) return false; if (d.cutter.isLocked(i.track)) return true; d.edit(i.levels.length ? pull(i, d.time, by) : volume(i, clamp((i.db === -Infinity ? HUSH : i.db) + by, HUSH, 20))); return true }
  const near = (way: 1 | -1) => () => { const id = track(); if (!id) return false; const all = itemsOf(d).filter((i) => i.track === id).flatMap((i) => [i.start, i.end]).sort((a, b) => a - b), t = d.time, to = way > 0 ? all.find((x) => x > t + 0.005) : all.reverse().find((x) => x < t - 0.005); if (to !== undefined) d.seek(to); return true }
  const go = (way: 1 | -1) => () => { const all = lanes.strips, i = all.indexOf(s.track); if (i < 0) return false; s.track = all[clamp(i + way, 0, all.length - 1)]!; s.tell(); return true }
  const carry = (way: 1 | -1) => sound((i) => { const n = +i.track.slice(1) + way; if (n < 1 || d.cutter.isLocked(`A${n}`)) return []; s.track = `A${n}`; return moved(d, i, 0, `A${n}`) })
  const offs = [
    command("sound.solo", flip("solo")), command("sound.mute", flip("mute")), command("volume.up", louder(1)), command("volume.down", louder(-1)),
    command("go.clip.left", near(-1)), command("go.clip.right", near(1)), command("track.above", go(-1)), command("track.below", go(1)), command("clip.above", carry(-1)), command("clip.below", carry(1)),
    command("nudge.left", nudge(-1)), command("nudge.right", nudge(1)), command("nudge.left.more", nudge(-5)), command("nudge.right.more", nudge(5)),
    command("split", sound((i) => under(i) ? cut(i, d.time) : [])), command("trim.start", sound((i) => under(i) ? trimmed(d, i, true, d.time - i.start) : [])), command("trim.end", sound((i) => under(i) ? trimmed(d, i, false, d.time - i.end) : [])), command("delete", sound((i) => [step.remove(i.address)])),
    command("view.in", () => lanes.zoom(1.5)), command("view.out", () => lanes.zoom(1 / 1.5)), command("view.fit", () => lanes.fit()), command("view.smart", () => lanes.smartZoom()), command("tool.range", () => d.cutter.use("range")), command("trim.selection", () => d.cutter.trimToRange()),
  ]
  return () => { if (d.cutter.tool === "range") d.cutter.use("select"); for (const off of offs) off() }
}

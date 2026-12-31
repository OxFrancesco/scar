// What the parts of the Sound page share: the chosen track, the one that's recorded on, and which window is open. It belongs to the open video.
import { type MixingDesk, type Step, step } from "../../../../core/core.ts"
import { EQ, EQ_SIZE, LOOKS, LOUD, STRIP } from "../../../../core/mixer.ts"
import type { Desk } from "../../page/desk.ts"
import { loop, wake } from "../../page/feel.ts"
import { tableOf } from "../../page/sounding.ts"
import type { Json } from "../../page/view.ts"
import type { Hand } from "../kit.ts"

export type Tab = "eq" | "dynamics"
export interface State { track: string; armed: string; open: { readonly strip: string; readonly tab: Tab } | null; tall: number; readonly tell: () => void; readonly on: (f: () => void) => () => void }
const states = new WeakMap<Desk, State>()
export const stateOf = (d: Desk): State => {
  let s = states.get(d); if (s) return s; const ears = new Set<() => void>()
  states.set(d, s = { track: "", armed: "", open: null, tall: 76, tell: () => { for (const f of [...ears]) f(); wake() }, on: (f) => { ears.add(f); return () => void ears.delete(f) } }); return s
}

/** Ties a control to the mixing desk: it's heard while it's held, and playing goes on. */
export const mixes = <A>(d: Desk, steps: (v: A) => ReadonlyArray<Step>): Hand<A> => held(d, "mix", steps)
/** The same for a setting of a clip or another sound by itself. */
export const sounds = <A>(d: Desk, steps: (v: A) => ReadonlyArray<Step>): Hand<A> => held(d, "sound", steps)
const held = <A>(d: Desk, how: "mix" | "sound", steps: (v: A) => ReadonlyArray<Step>): Hand<A> => ({
  live: (v) => { const all = steps(v); if (!all.length) return; if (!d.busy) d.begin(how); d.live(all) }, done: () => { if (d.busy) d.commit() },
})
/** One change of the desk that's over at once, such as a press on Mute. */
export const mix = (d: Desk, ...steps: ReadonlyArray<Step>) => { const h = mixes<void>(d, () => steps); h.live(); h.done() }

export const jsonOf = (d: Desk, id: string): Json => ((d.view.doc as unknown as { tracks?: ReadonlyArray<Json> }).tracks ?? []).find((t) => t.id === id) ?? {}
export const set = (id: string, setting: string, value: unknown): Step => step.set(`tracks[${id}].${setting}`, value)
const NAMES: Record<string, string> = { clips: "Clips", main: "Main" }
export const nameOf = (d: Desk, id: string) => { const n = jsonOf(d, id).name; return typeof n === "string" && n ? n : NAMES[id] ?? id }
/** The 54 numbers of one strip, as `scar/mixer.blood` lists them. */
export const numbersOf = (t: MixingDesk, id: string) => { const i = t.strips.indexOf(id); return i < 0 ? undefined : t.numbers.subarray(i * STRIP, (i + 1) * STRIP) }
export const eqOf = (n: Float64Array) => n.slice(EQ, EQ + EQ_SIZE)

/** What the meters show. They fall 24 dB a second, and the highest peak stays until it's pressed away. */
export interface Seen { l: number; r: number; most: number; gate: number; hiss: number; press: number; limit: number }
const decibels = (x: number) => x <= 1e-6 ? -120 : 20 * Math.log10(x)
export const meters = (d: Desk, draw: (all: ReadonlyMap<string, Seen>, loud: Float64Array | undefined) => void) => {
  const all = new Map<string, Seen>(); let loud: Float64Array | undefined, moving = false
  const off = d.player.watch((x) => {
    tableOf(d).strips.forEach((id, i) => {
      if ((i + 1) * LOOKS + LOUD > x.length) return; const o = i * LOOKS, l = decibels(x[o]!), r = decibels(x[o + 1]!), was = all.get(id) ?? { l: -120, r: -120, most: -120, gate: 0, hiss: 0, press: 0, limit: 0 }
      all.set(id, { l: Math.max(was.l, l), r: Math.max(was.r, r), most: Math.max(was.most, l, r), gate: x[o + 2]!, hiss: x[o + 3]!, press: x[o + 4]!, limit: x[o + 5]! })
    }); loud = x.subarray(x.length - LOUD); moving = true; wake()
  })
  const end = loop((dt) => {
    if (!moving && !d.player.on) return false; let any = false
    for (const s of all.values()) { s.l = Math.max(-120, s.l - 24 * dt); s.r = Math.max(-120, s.r - 24 * dt); if (!d.player.on) { s.gate *= 0.8; s.hiss *= 0.8; s.press *= 0.8; s.limit *= 0.8 } if (s.l > -60 || s.r > -60) any = true }
    draw(all, loud); moving = any; return any || d.player.on
  }, true)
  return { all, off: () => { off(); end() } }
}

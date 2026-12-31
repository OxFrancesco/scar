// How much room the timeline gets: on a phone it opens under the thumb and the text gives up the room; elsewhere it's always there.
import type { Desk } from "./desk.ts"
import { Glide, type Mover, Spring, calm, clamp, hold, loop, wake } from "./feel.ts"
import type { Smalls } from "./smalls.ts"
import { type Lanes, Timeline, between, overview, roller } from "./timeline.ts"

export type Size = "phone" | "fold" | "wide"
export type Part = "track" | "all" | "roller" | "handle"
const DESK: Lanes = { time: [0, 18], layers: [24, 28], pics: [60, 76], wave: [136, 20], words: [156, 28], music: [192, 32] }
const HAND: Lanes = { time: [0, 20], layers: [28, 32], pics: [70, 92], wave: [162, 22], words: [184, 36], music: [228, 34] }
const FOLD: Lanes = { time: [0, 18], layers: [22, 28], pics: [56, 74], wave: [130, 18], words: [148, 32], music: [188, 30] }
/** Folded away on a phone: the pictures and the voice, still under the fixed playhead. */
const SHUT: Lanes = { time: [0, 0], layers: [0, 0], pics: [3, 42], wave: [45, 14], words: [60, 0], music: [62, 0] }, OPEN: Lanes = { time: [0, 18], layers: [22, 26], pics: [52, 48], wave: [100, 14], words: [114, 28], music: [146, 28] }
/** Nobody speaks, or nobody wrote it down: no room for words, so the pictures get it. */
const mute = (l: Lanes): Lanes => ({ ...l, pics: [l.pics[0], l.pics[1] + l.words[1]], wave: [l.wave[0] + l.words[1], l.wave[1]], words: [l.words[0] + l.words[1], 0] })
const FULL = 176 + 48 - 62

let kept: Mover = new Glide(0, 300)
/** Whether it's open on a phone. It stays as it was left when the Fold opens and closes. */
export const isOpen = () => kept.to > 0.5
export class Bench {
  private line: Timeline | undefined
  constructor(private readonly desk: Desk, private readonly smalls: Smalls, private readonly size: Size, private readonly speech: boolean, private readonly said: (open: boolean) => void) {}
  /** Puts one part into its place on the page, and gives back how to take it out. */
  attach(part: Part, node: HTMLElement): () => void {
    const { desk: d, size, speech } = this, folds = size === "phone" && speech, wide = size === "wide"
    if (part === "all") return overview(d, node, () => d.shows?.() ?? this.line?.range() ?? [0, 0])
    if (part === "roller") return roller(d, node)
    if (part === "track") {
      const lanes = folds ? SHUT : (speech ? (l: Lanes) => l : mute)(wide ? DESK : size === "fold" && speech ? FOLD : HAND), t = this.line = new Timeline(d, this.smalls, { pps: wide ? 104 : 96, min: wide ? 2 : 3, max: wide ? 420 : 320, lifted: wide ? 40 : 26, font: wide ? 13.5 : 14, lanes }, node)
      const app = node.closest<HTMLElement>(".app")!, put = (x: number) => { const c = Math.max(0, x), k = clamp(c, 0, 1); t.open = k; t.o.lanes = between(SHUT, OPEN, k); app.style.setProperty("--track", `${62 + 114 * c}px`); app.style.setProperty("--roller", `${48 * k}px`) }
      if (!folds) { app.style.removeProperty("--track"); app.style.removeProperty("--roller"); return () => t.close() }
      put(kept.x); const off = loop((dt) => { const b = kept.step(dt, 0.002); if (kept.x !== shown) { shown = kept.x; put(shown) } return b }); let shown = kept.x
      return () => { off(); t.close() }
    }
    const go = (to: 0 | 1, v?: number) => { const x = kept.x; kept = v === undefined ? new Glide(x, 300).aim(to) : new Spring(x).aim(to, v); if (calm()) kept.jump(to); this.said(to > 0.5); wake() }; let k0 = 0
    hold(node, { slack: 4, down() { k0 = kept.x; kept.jump(k0) }, move(_x, dy) { const x = k0 - dy / FULL; kept.jump(x < 0 ? x * 0.2 : x > 1 ? 1 + (x - 1) * 0.2 : x) }, up(v, moved) { if (!moved) return go(k0 > 0.5 ? 0 : 1); go(kept.x - (v.y / FULL) * 0.2 > 0.5 ? 1 : 0, -v.y / FULL) } })
    const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); go(isOpen() ? 0 : 1) } }; node.addEventListener("keydown", key); return () => node.removeEventListener("keydown", key)
  }
}

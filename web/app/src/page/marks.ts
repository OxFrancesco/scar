// In and Out of the video that's open. They aren't part of the timeline: they only say what the next edit or export is about.
import type { Desk } from "./desk.ts"

export interface Marks { readonly in?: number | undefined; readonly out?: number | undefined }
const all = new WeakMap<Desk, Marks>(), ears = new WeakMap<Desk, Set<() => void>>()
/** `out` is where the last marked picture ends. */
export const marks = (d: Desk): Marks => all.get(d) ?? {}
export const mark = (d: Desk, m: Marks) => {
  const x = { ...marks(d), ...m }; if (x.in !== undefined && x.out !== undefined && x.out <= x.in + 1e-6) { if (m.in !== undefined) x.out = undefined; else x.in = undefined }
  all.set(d, x); for (const f of ears.get(d) ?? []) f()
}
export const onMarks = (d: Desk, f: () => void) => { const s = ears.get(d) ?? new Set(); ears.set(d, s); s.add(f); return () => void s.delete(f) }
/** The marked stretch, as far as there is one, inside of the video. */
export const range = (d: Desk): readonly [number, number] => { const { in: a = 0, out: b = Infinity } = marks(d), end = d.view.seconds, to = Math.min(end, b); return a < to ? [a, to] : [0, end] }
/** The frame under the playhead: where it starts and where it ends. */
export const frameAt = (t: number, fps: number, end: number): readonly [number, number] => { const n = Math.min(Math.floor(t * fps + 1e-3), Math.max(0, Math.round(end * fps) - 1)); return [n / fps, (n + 1) / fps] }

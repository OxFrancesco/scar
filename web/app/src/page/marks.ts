// In and Out of the video that's open, in seconds. The timeline has them in whole frames. They say what the next edit or export is about, and aren't in the file.
import type { Desk } from "./desk.ts"

export interface Marks { readonly in?: number | undefined; readonly out?: number | undefined }
/** `out` is where the last marked picture ends. */
export const marks = (d: Desk): Marks => { const k = d.cutter, fps = d.view.fps; return { in: k.in === undefined ? undefined : k.in / fps, out: k.out === undefined ? undefined : (k.out + 1) / fps } }
export const mark = (d: Desk, m: Marks) => { const fps = d.view.fps; if ("in" in m) d.cutter.mark("in", m.in === undefined ? null : Math.round(m.in * fps)); if ("out" in m) d.cutter.mark("out", m.out === undefined ? null : Math.max(0, Math.round(m.out * fps) - 1)) }
export const onMarks = (d: Desk, f: () => void) => { let was = `${d.cutter.in} ${d.cutter.out}`; return d.on(() => { const now = `${d.cutter.in} ${d.cutter.out}`; if (now !== was) { was = now; f() } }) }
/** The marked stretch, as far as there is one, inside of the video. */
export const range = (d: Desk): readonly [number, number] => { const { in: a = 0, out: b = Infinity } = marks(d), end = d.view.seconds, to = Math.min(end, b); return a < to ? [a, to] : [0, end] }
/** The frame under the playhead: where it starts and where it ends. */
export const frameAt = (t: number, fps: number, end: number): readonly [number, number] => { const n = Math.min(Math.floor(t * fps + 1e-3), Math.max(0, Math.round(end * fps) - 1)); return [n / fps, (n + 1) / fps] }

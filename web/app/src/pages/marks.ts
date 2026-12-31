// The keys for In and Out of the video. The source viewer has the same keys for its own file while it's the one in use.
import type { Desk } from "../page/desk.ts"
import { frameAt, mark, marks } from "../page/marks.ts"
import { command } from "./commands.ts"

export const markKeys = (d: Desk): (() => void) => {
  const at = () => frameAt(d.time, d.view.fps, d.view.seconds), go = (t: number | undefined) => { if (t === undefined) return false; d.seek(t); return true }
  const offs = [
    command("mark.in", () => mark(d, { in: at()[0] })), command("mark.out", () => mark(d, { out: at()[1] })), command("mark.clear.in", () => mark(d, { in: undefined })), command("mark.clear.out", () => mark(d, { out: undefined })), command("mark.clear", () => mark(d, { in: undefined, out: undefined })),
    command("mark.go.in", () => go(marks(d).in)), command("mark.go.out", () => { const o = marks(d).out; return go(o === undefined ? undefined : o - 1 / d.view.fps) }),
    command("mark.clip", () => { const v = d.view, p = v.pieces.filter((p) => p.start <= d.time + 1e-4).at(-1); if (!p) return false; const all = v.pieces.filter((q) => q.clip.id === p.clip.id); mark(d, { in: all[0]!.start, out: all.at(-1)!.end }); return true }),
  ]
  return () => { for (const off of offs) off() }
}

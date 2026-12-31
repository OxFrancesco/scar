// What the tests in tools/ see and can ask for. Only in the build made with --dev.
import { Effect } from "effect"
import { step } from "../../../core/core.ts"
import type { Line } from "../services/Stage.ts"
import type { StageCalls } from "../stage/protocol.ts"
import type { Desk } from "./desk.ts"
import type { Timeline } from "./timeline.ts"

declare const DEV: boolean
export const dev = typeof DEV !== "undefined" && DEV
export const seen: { desk?: Desk; line?: Timeline; loud: number; played: { shown: number; late: number } | undefined; /** What the speaker played, once somebody asks for it, and how often it had to wait. */ kept?: { readonly kept: Float32Array; readonly at: number }[]; late?: number } = { loud: 0, played: undefined }
export const looking = (pictures: Line<StageCalls>) => {
  if (!dev) return
  Object.assign(window, { scarSeen: Object.assign(seen, { ask: (l: Line<never>, what: never, args: never) => Effect.runPromise(l.ask(what, args)) }), scar: async (ask?: { seek?: number; time?: "cut" | "undo" | "split" | "trim" | "sel"; row?: number }) => {
    const d = seen.desk; if (!d) return undefined; if (ask?.time) {
      // How long one change takes: in the core, and with everything on the page redrawn up to the next frame.
      const parts: Record<string, number> = {}, own = d.core.do.bind(d.core); d.core.do = (s, b) => { const a = performance.now(), r = own(s, b); parts.core = performance.now() - a; return r }
      const row = ask.row ?? 0, t0 = performance.now()
      if (ask.time === "cut") d.edit(d.striking(row, row + 2), { sel: null }); else if (ask.time === "undo") d.undo(); else if (ask.time === "split") d.splitHere(); else if (ask.time === "sel") d.select({ kind: "words", a: d.view.keys[row]!, b: d.view.keys[row + 3]! }); else { d.begin(); const i = d.view.pieces.findIndex((p) => p.end > d.time); d.live([step.trim(i, "end", d.view.pieces[i]!.to - 0.2 - Math.random() * 0.1)]) }
      const t1 = performance.now(); await new Promise((r) => requestAnimationFrame(r)); const t2 = performance.now(); await new Promise((r) => setTimeout(r)); const t3 = performance.now(); if (ask.time === "trim") d.commit()
      delete (d.core as { do?: unknown }).do; return { ...parts, call: t1 - t0, frame: t3 - t2 }
    }
    if (ask?.seek !== undefined) { d.seek(ask.seek); return undefined }
    const v = d.view, l = seen.line, c = d.chosen, own = c && v.pieces.filter((p) => p.clip.id === c.id), r = d.range(), poster = await Effect.runPromise(pictures.ask("poster", { width: 320 })).catch(() => null)
    return { drawn: poster?.size ?? 0, playing: d.player.on, sound: seen.loud, played: seen.played, sel: d.sel?.kind ?? "none", range: r ? r[1] - r[0] + 1 : 0, seconds: v.seconds, now: d.time, clips: v.clips.length, order: v.clips.map((c) => c.id).join(" "), text: d.core.text(), titles: v.layers.filter((l) => l.kind === "title").map((l) => l.text),
      music: !!v.music, loud: v.music?.volume ?? 0, captions: v.layers.some((l) => l.kind === "captions"), missing: d.missing.size, lane: l ? Math.min(...[l.o.lanes.pics, l.o.lanes.wave].filter((x) => x[1] > 0).map((x) => x[0])) : 0, edge: own?.length && l ? l.pos(own[0]!.start) : 0, past: d.core.past().length, refused: d.refused, wants: d.wants, words: v.words.length }
  } })
}

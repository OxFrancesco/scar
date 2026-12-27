// What the tests in tools/ see and can ask for. Only in the build made with --dev.
import { Effect } from "effect"
import type { Line } from "../services/Stage.ts"
import type { StageCalls } from "../stage/protocol.ts"
import type { Desk } from "./desk.ts"
import type { Timeline } from "./timeline.ts"

declare const DEV: boolean
export const dev = typeof DEV !== "undefined" && DEV
export const seen: { desk?: Desk; line?: Timeline; loud: number; played: { shown: number; late: number } | undefined } = { loud: 0, played: undefined }
export const looking = (pictures: Line<StageCalls>) => {
  if (!dev) return
  Object.assign(window, { scar: async (ask?: { seek?: number }) => {
    const d = seen.desk; if (!d) return undefined; if (ask?.seek !== undefined) { d.seek(ask.seek); return undefined }
    const v = d.view, l = seen.line, c = d.chosen, own = c && v.pieces.filter((p) => p.clip.id === c.id), r = d.range(), poster = await Effect.runPromise(pictures.ask("poster", { width: 320 })).catch(() => null)
    return { drawn: poster?.size ?? 0, playing: d.player.on, sound: seen.loud, played: seen.played, sel: d.sel?.kind ?? "none", range: r ? r[1] - r[0] + 1 : 0, seconds: v.seconds, now: d.time, clips: v.clips.length, order: v.clips.map((c) => c.id).join(" "), text: d.core.text(), titles: v.layers.filter((l) => l.kind === "title").map((l) => l.text),
      music: !!v.music, loud: v.music?.volume ?? 0, captions: v.layers.some((l) => l.kind === "captions"), missing: d.missing.size, lane: l ? Math.min(...[l.o.lanes.pics, l.o.lanes.wave].filter((x) => x[1] > 0).map((x) => x[0])) : 0, edge: own?.length && l ? l.pos(own[0]!.start) : 0, past: d.core.past().length, refused: d.refused, wants: d.wants, words: v.words.length }
  } })
}

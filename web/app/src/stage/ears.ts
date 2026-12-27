// The worker for sound: how loud each file is, and the mix, one block at a time.
import type { Play } from "../../../core/core.ts"
import { fail } from "../../../media/src/errors.ts"
import { answer, type EarsCalls } from "./protocol.ts"
import { mix, openSound, type Sound } from "./sounds.ts"

const files = new Map<string, Sound>()
let plays: ReadonlyArray<Play> = [], names: ReadonlyArray<string> = [], fps = 30, turn: Promise<unknown> = Promise.resolve()
answer<EarsCalls>({
  add: async ({ name, file }) => {
    const s = await openSound(file)
    files.get(name)?.close(); files.set(name, s)
    return { facts: s.facts, playable: s.playable, codec: s.codec }
  },
  drop: ({ name }) => { files.get(name)?.close(); files.delete(name) },
  levels: ({ name }, signal, say) => { const s = files.get(name); if (!s) throw fail("unreadable", `${name} isn't open`); return s.levels((all, _from, to) => say(to / all.length), signal) },
  plays: (p) => { ({ plays, fps } = p); names = p.files },
  // One after the other, in the order they were asked for.
  block: ({ first, count, rate }) => { const p = plays, n = names, r = turn.then(() => mix(p, (f) => files.get(n[f] ?? ""), fps, first, count, rate)); turn = r.catch(() => {}); return r },
})

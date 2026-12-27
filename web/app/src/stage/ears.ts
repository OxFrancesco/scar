// The worker for sound: how loud each file is, and the mix, one block at a time.
import type { Play } from "../../../core/core.ts"
import { fail } from "../../../media/src/errors.ts"
import { answer, type EarsCalls } from "./protocol.ts"
import { mix, openSound, type Sound } from "./sounds.ts"

const files = new Map<string, Sound>()
let plays: ReadonlyArray<Play> = [], names: ReadonlyArray<string> = [], fps = 30
answer<EarsCalls>({
  add: async ({ name, file }) => {
    const s = await openSound(file)
    if (!s) throw fail("unreadable", "There's no sound in this file")
    files.get(name)?.close(); files.set(name, s)
    return { facts: s.facts, playable: s.playable, codec: s.codec }
  },
  drop: ({ name }) => { files.get(name)?.close(); files.delete(name) },
  levels: ({ name }, signal, say) => { const s = files.get(name); if (!s) throw fail("unreadable", `${name} isn't open`); return s.levels(signal, say) },
  plays: (p) => { ({ plays, fps } = p); names = p.files },
  block: ({ first, count, rate }) => mix(plays, (f) => files.get(names[f] ?? ""), fps, first, count, rate),
})

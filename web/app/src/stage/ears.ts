// The worker for sound: how loud each file is, and the mix, one block at a time.
import { Mixer } from "../../../core/mixer.ts"
import { fail } from "../../../media/src/errors.ts"
import { answer, type EarsCalls } from "./protocol.ts"
import { Mixdown, mixerModule, openSound, type Sound } from "./sounds.ts"

const files = new Map<string, Sound>(), /** Counts what happened to a name, so that a file that took long to open doesn't replace a later one. */ turns = new Map<string, number>(), turnOf = (name: string) => { const n = (turns.get(name) ?? 0) + 1; turns.set(name, n); return n }
let mixer: Mixer | undefined, now: Mixdown | undefined, turn: Promise<unknown> = Promise.resolve()
const ready = async () => mixer ??= new Mixer(await mixerModule())
/** The mix as the page has it now. What was worked out for the one before is taken over, unless that one is still needed for something else. */
const mixOf = async (p: EarsCalls["plays"]["args"], before?: Mixdown) => new Mixdown(await ready(), p.plays, p.numbers, p.fps, (f) => files.get(p.files[f] ?? ""), before)
/** One after the other, in the order they were asked for. */
const next = <A>(f: () => Promise<A>): Promise<A> => { const r = turn.then(f); turn = r.catch(() => {}); return r }
answer<EarsCalls>({
  add: async ({ name, file }) => {
    const mine = turnOf(name), s = await openSound(file); if (turns.get(name) !== mine) { s.close(); throw fail("stopped", `${name} is another file now`) }
    files.get(name)?.close(); files.set(name, s)
    return { facts: s.facts, playable: s.playable, codec: s.codec }
  },
  drop: ({ name }) => { turnOf(name); files.get(name)?.close(); files.delete(name) },
  levels: ({ name }, signal, say) => { const s = files.get(name); if (!s) throw fail("unreadable", `${name} isn't open`); return s.levels((all, _from, to) => say(to / all.length), signal) },
  plays: (p) => { void next(async () => { now = await mixOf(p, now) }) },
  dry: ({ first, count, rate }) => next(async () => now ? now.dry(first, count, rate) : new Float32Array(count * 2)),
  block: ({ first, count, rate }) => next(async () => now ? now.block(first, count, rate) : { left: new Float32Array(count), right: new Float32Array(count) }),
  // These take a while, so they have a mix of their own, and playing goes on beside them.
  loudness: async ({ plays, of, item, from, to }, signal, say) => { const m = await mixOf(plays); try { return await m.loudness(of, item, from, to, 48000, say, signal) } finally { m.close() } },
  whole: async ({ plays, seconds }, signal, say) => { const m = await mixOf(plays); try { return await m.whole(seconds, 48000, say, signal) } finally { m.close() } },
})

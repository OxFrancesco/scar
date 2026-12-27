// The worker that writes down what's said, with web/words. The page ends it when it's done, which gives its memory back.
import { fail, MediaError } from "../../../media/src/errors.ts"
import { make, type Part, RATE } from "../../../words/src/index.ts"
import { answer, type ScribeCalls } from "./protocol.ts"
import { openSound } from "./sounds.ts"

answer<ScribeCalls>({
  write: async ({ file, model, parts }, signal, say) => {
    const s = await openSound(file), length = s.facts.seconds ?? 0, last: Part | undefined = parts[parts.length - 1]
    if (!s.playable) throw fail("codec", s.codec)
    try {
      const sound = async (from: number, count: number) => { const [l, r] = await s.sound(from, count, RATE); for (let i = 0; i < l.length; i++) l[i] = (l[i]! + r[i]!) / 2; return l }
      for await (const part of make(sound, length, { model, engine: new URL("ort/", self.location.href).href, onLoad: (loading) => say({ loading }), ...(last ? { from: last.until, language: last.language } : {}) }, signal)) say({ part, length })
      return { length }
    } catch (e) {
      // web/words says "disk" when the model can't be had.
      if (e instanceof MediaError && e.reason === "disk") throw Object.assign(new Error(e.message), { reason: "model" })
      throw e
    } finally { s.close() }
  },
})

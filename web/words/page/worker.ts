import { Effect, Exit, Scope } from "effect"
import { listen } from "../../media/src/heard.ts"
import { make, type Part, RATE, transcript } from "../src/index.ts"

self.onmessage = async ({ data }) => {
  const scope = Effect.runSync(Scope.make()), parts: Part[] = []
  try {
    const h = await Effect.runPromise(Effect.provideService(listen(data.file), Scope.Scope, scope)), stop = new AbortController()
    let loading = 0, began = performance.now(), first = 0
    const sound = async (from: number, count: number) => { const [l, r] = await h.sound(from, count, RATE); for (let i = 0; i < l.length; i++) l[i] = (l[i]! + r[i]!) / 2; if (!loading) { loading = performance.now() - began; began = performance.now() } return l }
    for await (const p of make(sound, h.info.length, { model: data.model, from: data.from, language: data.language, engine: new URL("ort/", self.location.href).href, onLoad: (load) => postMessage({ load }) }, stop.signal)) {
      first ||= performance.now() - began
      parts.push(p); postMessage({ part: p }); if (p.until > data.stop) break
    }
    postMessage({ done: { loading, took: performance.now() - began, first, length: h.info.length, threads: self.crossOriginIsolated ? navigator.hardwareConcurrency : 1, transcript: transcript(parts, data.model, h.info.length) } })
  } catch (e) { postMessage({ error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }) } finally { await Effect.runPromise(Scope.close(scope, Exit.void)) }
}

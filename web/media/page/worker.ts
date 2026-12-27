import * as tests from "./tests.ts"

type Job = { id: number; do: string; args?: unknown }
const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)
const running = new Map<number, AbortController>()

const work: Record<string, (args: never, signal: AbortSignal, say: tests.Say) => Promise<unknown>> = {
  screen: async (c: OffscreenCanvas) => tests.setScreen(c),
  support: () => tests.support(), make: tests.make, exact: tests.exact, decoding: tests.decoding, sweep: tests.sweep, previews: tests.makePreviews, dropPreviews: () => tests.dropPreviews(),
  open: (a: { file: File | string; repeat: number }) => tests.openFile(a.file, a.repeat),
  scrub: (a: { t: number; at: number }) => tests.scrub(a.t, a.at),
  prepare: tests.prepare, prepareSound: tests.prepareSound, run: tests.run, sound: () => tests.checkSound(),
  block: (a: { first: number; count: number; rate: number }) => tests.soundBlock(a.first, a.count, a.rate),
  clock: async (a: { audible: number; now: number }) => tests.setClock(a.audible, a.now),
  export: tests.exportFilm, check: tests.checkExport, exported: () => tests.exported(),
  lose: () => tests.loseDecoder(), memory: async () => tests.memory(), clean: () => tests.clean()
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  if (data.do === "stop") return running.get(data.args as number)?.abort()
  const stop = new AbortController(); running.set(data.id, stop)
  try { post({ id: data.id, done: await work[data.do]!(data.args as never, stop.signal, (words) => post({ id: data.id, say: words })) }) }
  catch (e) { post({ id: data.id, error: stop.signal.aborted ? "Stopped." : e instanceof Error ? `${e.message || e.name}` : String(e) }) }
  finally { running.delete(data.id) }
}

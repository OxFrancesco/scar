// Exports that wait for each other. They run by themselves, one after the other, while the work on the video goes on. Each is the video as it was when it was
// ordered, whatever is changed meanwhile.
import type { Problem } from "./Problem.ts"
import type { Order, Ready } from "./Export.ts"

/** Everything an export can be asked to be. Sizes are pixels, `from` and `to` seconds of the video, `at` the second of a still. */
export interface How {
  readonly kind: "mp4" | "mov" | "webm" | "mkv" | "wav" | "mp3" | "m4a" | "ogg" | "flac" | "png" | "jpg" | "webp"
  readonly codec?: "h264" | "h265" | "av1" | "vp9" | "prores" | undefined; readonly profile?: "proxy" | "lt" | "standard" | "hq" | "4444" | undefined
  readonly width: number; readonly height: number; readonly fps: number
  /** How good it looks, or how many bits a second it may take. */
  readonly quality: "small" | "good" | "best"; readonly bitrate?: number | undefined
  readonly sound: boolean; readonly soundBits: number; readonly from?: number | undefined; readonly to?: number | undefined; readonly at?: number | undefined
}
export interface Job { readonly id: string; readonly name: string; readonly how: How; /** When it was ordered. */ readonly at: number; readonly order: Order; readonly state: "waiting" | "running" | "done" | "failed" | "stopped"; readonly part: number; /** Seconds until it's done, once that can be told. */ readonly left?: number | undefined; readonly took?: number | undefined; readonly ready?: Ready | undefined; readonly problem?: Problem | undefined }
export interface Queue {
  readonly jobs: () => ReadonlyArray<Job>
  readonly on: (f: () => void) => () => void
  /** `name` has no ending. */
  readonly add: (name: string, how: How) => void
  readonly stop: (id: string) => void
  readonly again: (id: string) => void
  /** Takes it off the list, stops it first, and deletes what it wrote. */
  readonly remove: (id: string) => void
  readonly save: (id: string) => void
}
export interface Rendering {
  /** The video as it is now, for the job `id`. */
  readonly order: (id: string, name: string, how: How) => Order | undefined
  readonly run: (o: Order, on: (part: number) => void, signal: AbortSignal) => Promise<Ready>
  readonly save: (r: Ready) => void
  /** Hears of every job that's new or stands somewhere else now, and of those that go. */
  readonly keep: (j: Job) => void
  readonly forget: (j: Job) => void
}

/** What a second of video in this quality takes, in bits. */
export const bitsOf = (h: Pick<How, "codec" | "width" | "height" | "fps" | "quality" | "bitrate">) => h.bitrate ?? Math.round(h.width * h.height * h.fps * { small: 0.05, good: 0.1, best: 0.2 }[h.quality] * { h264: 1, h265: 0.65, vp9: 0.65, av1: 0.5, prores: 10 }[h.codec ?? "h264"])

/** `had` are the jobs of the last time. */
export const makeQueue = (r: Rendering, had: ReadonlyArray<Job> = []): Queue & { readonly close: () => void } => {
  let jobs: ReadonlyArray<Job> = had, busy: { id: string; stop: AbortController } | undefined, closed = false; const ears = new Set<() => void>()
  const tell = () => { for (const f of [...ears]) f() }, put = (id: string, j: Partial<Job>) => { jobs = jobs.map((x) => { if (x.id !== id) return x; const y = { ...x, ...j }; if (y.state !== x.state) r.keep(y); return y }); tell() }
  const next = async (): Promise<void> => {
    const j = jobs.find((j) => j.state === "waiting"); if (busy || !j || closed) return; const stop = new AbortController(), began = performance.now(); busy = { id: j.id, stop }; let from: { part: number; at: number } | undefined, told = 0
    put(j.id, { state: "running", part: 0, left: undefined, problem: undefined })
    try {
      const ready = await r.run(j.order, (part) => {
        const now = performance.now(); from ??= { part, at: now }; if (now - told < 150 && part < 1) return; told = now
        // The speed over all it has done so far. It takes a moment before that says anything.
        const speed = (part - from.part) / Math.max(1, now - from.at), left = now - from.at > 1200 && speed > 0 ? (1 - part) / speed / 1000 : undefined; put(j.id, { part, left })
      }, stop.signal)
      put(j.id, stop.signal.aborted ? { state: "stopped", left: undefined } : { state: "done", part: 1, left: undefined, ready, took: (performance.now() - began) / 1000 })
    } catch (e) { put(j.id, stop.signal.aborted ? { state: "stopped", left: undefined } : { state: "failed", left: undefined, problem: e as Problem }) } finally { busy = undefined; void next() }
  }
  const stop = (id: string) => { if (busy?.id === id) busy.stop.abort(); else if (jobs.find((j) => j.id === id)?.state === "waiting") put(id, { state: "stopped" }) }
  /** Two results in a row never have the same name, so none takes another's place. */
  const free = (name: string, kind: string) => { let n = name; for (let i = 2; jobs.some((j) => j.name === n && j.how.kind === kind); i++) n = `${name}-${i}`; return n }
  return {
    jobs: () => jobs, on: (f) => { ears.add(f); return () => void ears.delete(f) }, stop,
    add: (name, how) => { const id = crypto.randomUUID(), own = free(name, how.kind), order = r.order(id, own, how); if (!order) return; const j: Job = { id, name: own, how, at: Date.now(), order, state: "waiting", part: 0 }; jobs = [...jobs, j]; r.keep(j); tell(); void next() },
    again: (id) => { put(id, { state: "waiting", part: 0, problem: undefined, ready: undefined }); void next() },
    remove: (id) => { const j = jobs.find((j) => j.id === id); if (!j) return; stop(id); jobs = jobs.filter((j) => j.id !== id); r.forget(j); tell() },
    save: (id) => { const x = jobs.find((j) => j.id === id)?.ready; if (x) r.save(x) },
    // What's done stays, and what isn't can go on the next time.
    close: () => { closed = true; if (busy) put(busy.id, { state: "stopped", left: undefined }); busy?.stop.abort(); ears.clear() },
  }
}

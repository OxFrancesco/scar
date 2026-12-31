// Exports that wait for each other. They run by themselves, one after the other, while the work on the video goes on. Each takes the timeline as it is when its
// turn comes.
import type { Problem } from "./Problem.ts"
import type { Ready } from "./Export.ts"

/** Everything an export can be asked to be. Sizes are pixels, `from` and `to` seconds of the video, `at` the second of a still. */
export interface How {
  readonly kind: "mp4" | "mov" | "webm" | "mkv" | "wav" | "mp3" | "m4a" | "ogg" | "flac" | "png" | "jpg" | "webp"
  readonly codec?: "h264" | "h265" | "av1" | "vp9" | "prores" | undefined; readonly profile?: "proxy" | "lt" | "standard" | "hq" | "4444" | undefined
  readonly width: number; readonly height: number; readonly fps: number
  /** How good it looks, or how many bits a second it may take. */
  readonly quality: "small" | "good" | "best"; readonly bitrate?: number | undefined
  readonly sound: boolean; readonly soundBits: number; readonly from?: number | undefined; readonly to?: number | undefined; readonly at?: number | undefined
}
export interface Job { readonly id: number; readonly name: string; readonly how: How; readonly state: "waiting" | "running" | "done" | "failed" | "stopped"; readonly part: number; /** Seconds until it's done, once that can be told. */ readonly left?: number | undefined; readonly took?: number | undefined; readonly ready?: Ready | undefined; readonly problem?: Problem | undefined }
export interface Queue {
  readonly jobs: () => ReadonlyArray<Job>
  readonly on: (f: () => void) => () => void
  /** `name` has no ending. */
  readonly add: (name: string, how: How) => void
  readonly stop: (id: number) => void
  readonly again: (id: number) => void
  /** Takes it off the list, and stops it first. */
  readonly remove: (id: number) => void
  readonly save: (id: number) => void
}
export type Run = (name: string, how: How, on: (part: number) => void, signal: AbortSignal) => Promise<Ready>

/** What a second of video in this quality takes, in bits. */
export const bitsOf = (h: Pick<How, "codec" | "width" | "height" | "fps" | "quality" | "bitrate">) => h.bitrate ?? Math.round(h.width * h.height * h.fps * { small: 0.05, good: 0.1, best: 0.2 }[h.quality] * { h264: 1, h265: 0.65, vp9: 0.65, av1: 0.5, prores: 10 }[h.codec ?? "h264"])

export const makeQueue = (run: Run, save: (r: Ready) => void, forget: (r: Ready) => void): Queue & { readonly close: () => void } => {
  let jobs: Job[] = [], ids = 0, busy: { id: number; stop: AbortController } | undefined, closed = false; const ears = new Set<() => void>()
  const tell = () => { for (const f of [...ears]) f() }, put = (id: number, j: Partial<Job>) => { jobs = jobs.map((x) => x.id === id ? { ...x, ...j } : x); tell() }
  const next = async (): Promise<void> => {
    const j = jobs.find((j) => j.state === "waiting"); if (busy || !j || closed) return; const stop = new AbortController(), began = performance.now(); busy = { id: j.id, stop }; let from: { part: number; at: number } | undefined, told = 0
    put(j.id, { state: "running", part: 0, left: undefined, problem: undefined })
    try {
      const ready = await run(j.name, j.how, (part) => {
        const now = performance.now(); from ??= { part, at: now }; if (now - told < 150 && part < 1) return; told = now
        // The speed over all it has done so far. It takes a moment before that says anything.
        const speed = (part - from.part) / Math.max(1, now - from.at), left = now - from.at > 1200 && speed > 0 ? (1 - part) / speed / 1000 : undefined; put(j.id, { part, left })
      }, stop.signal)
      put(j.id, stop.signal.aborted ? { state: "stopped" } : { state: "done", part: 1, left: undefined, ready, took: (performance.now() - began) / 1000 })
    } catch (e) { put(j.id, stop.signal.aborted ? { state: "stopped", left: undefined } : { state: "failed", left: undefined, problem: e as Problem }) } finally { busy = undefined; void next() }
  }
  const stop = (id: number) => { if (busy?.id === id) busy.stop.abort(); else if (jobs.find((j) => j.id === id)?.state === "waiting") put(id, { state: "stopped" }) }
  /** Two results in a row never have the same name, so none takes another's place. */
  const free = (name: string, kind: string) => { let n = name; for (let i = 2; jobs.some((j) => j.name === n && j.how.kind === kind); i++) n = `${name}-${i}`; return n }
  return {
    jobs: () => jobs, on: (f) => { ears.add(f); return () => void ears.delete(f) }, stop,
    add: (name, how) => { jobs = [...jobs, { id: ++ids, name: free(name, how.kind), how, state: "waiting", part: 0 }]; tell(); void next() },
    again: (id) => { put(id, { state: "waiting", part: 0, problem: undefined, ready: undefined }); void next() },
    remove: (id) => { stop(id); const r = jobs.find((j) => j.id === id)?.ready; if (r) forget(r); jobs = jobs.filter((j) => j.id !== id); tell() },
    save: (id) => { const r = jobs.find((j) => j.id === id)?.ready; if (r) save(r) },
    close: () => { closed = true; busy?.stop.abort(); for (const j of jobs) if (j.ready) forget(j.ready); ears.clear() },
  }
}

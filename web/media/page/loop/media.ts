// The page's side of the two workers. For the test page only: web/app has its own.

import type { Answer, Play } from "../../../core/core.ts"
import { fail, type MediaError, type Reason } from "../../src/errors.ts"
import type { Exported, Known } from "./worker.ts"
import type { Options, Progress } from "../../src/write.ts"
import type { Tally } from "./show.ts"

export type { Exported, Known }

interface Waiting { readonly done: (v: never) => void; readonly failed: (e: MediaError) => void; readonly say: ((x: never) => void) | undefined }

class Line {
  readonly #worker: Worker
  readonly #waiting = new Map<number, Waiting>()
  #ids = 0
  constructor(url: string, tell: (m: { time?: number; trouble?: { reason: Reason; message: string } }) => void) {
    this.#worker = new Worker(url, { type: "module" })
    this.#worker.onmessage = ({ data }) => {
      const w = this.#waiting.get(data.id)
      if (!w) return tell(data)
      if ("say" in data) return w.say?.(data.say as never)
      this.#waiting.delete(data.id)
      if ("error" in data) w.failed(fail(data.error.reason, data.error.message)); else w.done(data.done as never)
    }
    this.#worker.onerror = (e) => { for (const w of this.#waiting.values()) w.failed(fail("decoder", `The video part of the page stopped: ${e.message}`)); this.#waiting.clear() }
  }
  start<A>(what: string, args?: unknown, move: Transferable[] = [], say?: (x: never) => void): { readonly answer: Promise<A>; readonly stop: () => void } {
    const id = ++this.#ids
    return { answer: new Promise<A>((done, failed) => { this.#waiting.set(id, { done, failed, say }); this.#worker.postMessage({ id, do: what, args }, move) }), stop: () => this.#worker.postMessage({ id: 0, do: "stop", args: id }) }
  }
  ask<A>(what: string, args?: unknown, move?: Transferable[]) { return this.start<A>(what, args, move).answer }
  tell(what: string, args?: unknown) { this.#worker.postMessage({ id: 0, do: what, args }) }
  end() { this.#worker.terminate() }
}

export interface Told {
  /** While playing, the second of the frame that was just drawn. */
  readonly time?: (seconds: number) => void
  /** Playing came to the end, or stopped because something failed. */
  readonly ended?: (seconds: number, how: { readonly over: boolean; readonly tally: Tally }) => void
  readonly trouble?: (why: { readonly reason: Reason; readonly message: string }) => void
}

export class Media {
  #context: AudioContext | undefined
  #playing: { readonly stop: () => void; readonly done: Promise<number> } | undefined

  private constructor(private readonly eyes: Line, private readonly ears: Line, private readonly told: Told) {}

  /** `canvas` belongs to this from now on. `core` and `worker` are addresses of core.wasm and of `src/worker.ts`, bundled. */
  static async open(o: { canvas: HTMLCanvasElement; core: string; worker: string } & Told): Promise<Media> {
    const tell = (m: { time?: number; trouble?: { reason: Reason; message: string } }) => { if (m.time !== undefined) o.time?.(m.time); if (m.trouble) o.trouble?.(m.trouble) }
    const m = new Media(new Line(o.worker, tell), new Line(o.worker, tell), o), canvas = o.canvas.transferControlToOffscreen()
    await m.eyes.ask("start", { canvas, core: new URL(o.core, location.href).href, width: o.canvas.width, height: o.canvas.height }, [canvas])
    return m
  }

  /** Opens a video, a sound or a photo under the name the timeline has for it. Its `facts` are what `Core.facts` wants. Fails with words for the person. */
  async file(name: string, file: File): Promise<Known> { const k = await this.eyes.ask<Known>("file", { name, file }); if (k.facts.sound || k.facts.kind === "sound") await this.ears.ask("soundFile", { name, file }); return k }
  /** Hands over what the core asks for in `wants`, as `Core.file` does: captions, fonts, colour tables. A font's answer goes under its `fc-match …`. */
  give(name: string, bytes: Uint8Array) { this.eyes.tell("give", { name, bytes }) }
  close(name: string) { this.eyes.tell("close", { name }); this.ears.tell("close", { name }) }

  /** The timeline as text, after every edit. Its answer has `wants` too. Then `at` draws. */
  async show(text: string): Promise<Answer> {
    const a = await this.eyes.ask<Answer>("show", { text })
    if (a.ok) this.ears.tell("sounds", await this.eyes.ask<{ plays: Play[]; files: string[]; fps: number }>("soundsOf"))
    return a
  }
  /** How big the canvas is against the video: 0.5 draws half the pixels, with the same line breaks. */
  size(scale: number) { return this.eyes.ask<void>("size", { scale }) }
  /** Draws a moment. With `moving`, small pictures stand in at once until the exact ones come. A newer call ends an older one, which then fails with
   *  "stopped". */
  at(t: number, how: { readonly moving?: boolean } = {}) { return this.eyes.ask<void>("at", { t, moving: !!how.moving }) }

  /** Exact pictures of files by themselves, several at once, upright and `width` wide. A newer call with the same `who` ends an older one. */
  pictures(asked: ReadonlyArray<{ readonly name: string; readonly t: number }>, width: number, who = "") { return this.eyes.ask<(ImageBitmap | undefined)[]>("pictures", { asked, width, who: `pictures ${who}` }) }
  /** The nearest small picture before `t`, in a millisecond or two. Undefined while there's none. Close it when it's drawn. */
  small(name: string, t: number) { return this.eyes.ask<{ picture: ImageBitmap; time: number } | undefined>("small", { name, t }) }
  /** Makes the small pictures that are missing, a rough set first. They stay on the device. It waits while the video plays or a finger moves. */
  previews(name: string, on?: (p: { made: number; of: number }) => void) { return this.eyes.start<void>("previews", { name }, [], on) }
  /** How loud a file is: the mean square of both sides for every 10 ms, as `Core.levels` wants it. `on` gets each part as soon as it's known. */
  levels(name: string, on?: (p: { from: number; part: Float32Array }) => void) { return this.ears.start<Float32Array>("levels", { name }, [], on) }

  /** Plays from `t`. Call it from a tap: browsers allow no sound otherwise. Resolves once it runs. */
  async play(t: number): Promise<void> {
    await this.pause()
    this.#context ??= new AudioContext({ latencyHint: "playback" })
    const ctx = this.#context, rate = ctx.sampleRate
    // Without a way to play sound, such as no speaker, the pictures follow the page's own clock.
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))])
    const silent = ctx.state !== "running", from = await this.eyes.ask<number>("ready", { from: t })
    let next = Math.round(from * rate), over = false, start = 0
    const nodes = new Set<AudioBufferSourceNode>(), first = next
    const lay = async () => {
      const at = next; next += rate
      const [l, r] = await this.ears.ask<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]>("block", { first: at, count: rate, rate })
      const b = ctx.createBuffer(2, rate, rate); b.copyToChannel(l, 0); b.copyToChannel(r, 1)
      return { b, at }
    }
    const put = ({ b, at }: { b: AudioBuffer; at: number }) => {
      const n = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination)
      const when = start + (at - first) / rate, gone = ctx.currentTime - when
      // A block that comes late joins in where the sound should be by now.
      if (gone < 1) n.start(Math.max(when, ctx.currentTime), Math.max(0, gone))
      nodes.add(n); n.onended = () => nodes.delete(n)
    }
    const ready = silent ? [] : [await lay(), await lay()]
    start = Math.ceil((ctx.currentTime + 0.05) * rate) / rate
    const began = performance.now() + 50
    ready.forEach(put)
    // What's heard now is behind what's been handed over, by the time the sound takes to the speaker.
    const tick = () => {
      if (silent) return this.eyes.tell("clock", { audible: from, now: performance.timeOrigin + began })
      const o = ctx.getOutputTimestamp?.()
      const [heard, now] = o?.performanceTime && o.contextTime ? [o.contextTime, o.performanceTime] : [ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0), performance.now()]
      this.eyes.tell("clock", { audible: from + heard - start, now: performance.timeOrigin + now })
    }
    tick()
    const beat = setInterval(tick, 100)
    const more = (async () => { while (!silent && !over) { if ((next - first) / rate - (ctx.currentTime - start) < 3) { const x = await lay(); if (!over) put(x) } else await new Promise((r) => setTimeout(r, 100)) } })()
    const run = this.eyes.start<{ t: number; over: boolean; tally: Tally }>("run")
    const done = run.answer.then((r) => { this.told.ended?.(r.t, r); return r.t }).finally(() => { over = true; clearInterval(beat); for (const n of nodes) n.stop(); more.catch(() => {}); this.#playing = undefined })
    done.catch(() => {})
    this.#playing = { stop: run.stop, done }
  }
  /** Stops, and answers with the second it stopped at. */
  async pause(): Promise<number | undefined> { const p = this.#playing; p?.stop(); return p?.done.catch(() => undefined) }
  get playing() { return this.#playing !== undefined }

  /** Writes the finished video on the device under `name`. After `stop`, or when the page was closed, the same call goes on where it was. */
  export(name: string, doc: string, options: Omit<Options, "onProgress"> & { readonly copy?: boolean } = {}, on?: (p: Progress & { readonly frames: number }) => void) { return this.eyes.start<Exported>("export", { name, doc, options, copy: !!options.copy }, [], on) }
  /** An exported file, to save or share. Nothing of it is in memory. */
  static async exported(name: string): Promise<File> { return (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile() }

  /** Asks one of the two workers for something the test page added to them. */
  extra<A>(side: "eyes" | "ears", what: string, args?: unknown, on?: (x: never) => void) { return this[side].start<A>(what, args, [], on) }

  end() { this.eyes.end(); this.ears.end(); void this.#context?.close() }
}

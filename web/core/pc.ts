// The page's line to `scar edit`, when that's what serves it: the timelines in a folder of this computer, their footage, and the native engine. Everything
// stays on the computer. `edit/pc.blood` answers.
import type { Facts, Happened, Problem } from "./core"

/** A file of this computer that the page may read. `src` is how the timeline names it. */
export interface PcFile { readonly id: number; readonly src: string; readonly name: string; readonly size: number; readonly sum: string; readonly facts: Facts | null }
export interface PcProject {
  readonly name: string
  /** Another one after every change of the file. Saving needs the one that was seen last. */
  readonly mark: string
  readonly text: string
  /** Footage, with `why` for what can't be read. */
  readonly files: ReadonlyArray<PcFile | { readonly id: null; readonly src: string; readonly why: string }>
  readonly errors: ReadonlyArray<Problem>
  readonly warnings: ReadonlyArray<Problem>
}
export type Saved = { readonly mark: string } | { readonly conflict: { readonly mark: string; readonly text: string } }
export type Job =
  | { readonly state: "running"; /** From 0 to 1, or nothing while it isn't known. */ readonly part: number | null }
  | { readonly state: "stopped" }
  | { readonly state: "failed"; readonly errors: ReadonlyArray<Problem> }
  | { readonly state: "done"; /** What `scar render --json` said. */ readonly file: string; readonly folder: string; readonly result: { readonly seconds: number; readonly bytes?: number; readonly size?: number } }
/** The same for a transcript: `of` is the recording's `src`. */
export type WordsJob = Exclude<Job, { state: "done" }> | { readonly state: "done"; readonly of: string; readonly words: number; readonly file: PcFile }

/** The same for a smaller copy of a video. */
export type LightJob = Exclude<Job, { state: "done" }> | { readonly state: "done"; readonly file: PcFile }

export type PcCodec = "h264" | "h265" | "av1" | "vp9" | "prores"
/** What an export can be. Without a size, a rate or a range it's the timeline's own. `from` and `to` are its first and last frame at that rate, `at` the second
 *  of a still, and `crf` the quality, where less is better. */
export interface PcOrder {
  /** The timeline as it was when it was ordered. Left out, it's the saved one. */
  readonly text?: string
  /** What to call the file, without its ending. The timeline's name when left out. */
  readonly name?: string
  readonly kind?: "mp4" | "mov" | "webm" | "mkv" | "wav" | "mp3" | "m4a" | "flac" | "png" | "jpg" | "webp"; readonly codec?: PcCodec; readonly profile?: "proxy" | "lt" | "standard" | "hq" | "4444"; readonly draft?: boolean
  readonly crf?: number; readonly bitrate?: number; readonly audioBitrate?: number; readonly width?: number; readonly height?: number; readonly fps?: number; readonly from?: number; readonly to?: number; readonly muted?: boolean; readonly at?: number
}

/** Something that `scar edit` refused, in words for the person. */
export class PcError extends Error { constructor(readonly status: number, readonly errors: ReadonlyArray<Problem>) { super(errors.map((e) => e.message).join(" ") || `the computer answered ${status}`) } }

export class Pc {
  private constructor(private readonly key: string) {}
  /** The line, or nothing when the page comes from somewhere else. Takes the key out of the address, and keeps it for a reload of this tab. */
  static connect(): Pc | undefined {
    const at = /^#key=([a-z2-7]{26})$/.exec(location.hash)
    try {
      if (at) { sessionStorage.setItem("scar-key", at[1]!); history.replaceState(null, "", location.pathname + location.search) }
      const key = at?.[1] ?? sessionStorage.getItem("scar-key")
      return key ? new Pc(key) : undefined
    } catch { return at ? new Pc(at[1]!) : undefined }
  }
  /** The timeline the person asked for, when it was one and not a folder. */
  static asked() { return new URLSearchParams(location.search).get("project") ?? undefined }

  private async ask(method: string, path: string, body?: string, more: Record<string, string> = {}, signal?: AbortSignal) {
    return fetch(`/api/${path}`, { method, headers: { "x-scar-key": this.key, ...more }, ...(body === undefined ? {} : { body }), ...(signal ? { signal } : {}) })
  }
  private async json<A>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<A> {
    const r = await this.ask(method, path, body === undefined ? undefined : JSON.stringify(body), {}, signal), a = await r.json()
    if (!r.ok) throw new PcError(r.status, a.errors ?? [])
    return a as A
  }

  projects() { return this.json<{ folder: string; projects: ReadonlyArray<{ name: string; changed: number; clips: number }> }>("GET", "projects") }
  open(name: string) { return this.json<PcProject>("GET", `projects/${encodeURIComponent(name)}`) }
  /** Writes a timeline. `mark` is the one of the last `open` or `save`, or "new". With somebody else's change in between nothing is written. */
  async save(name: string, text: string, mark: string): Promise<Saved> {
    const r = await this.ask("PUT", `projects/${encodeURIComponent(name)}`, text, { "if-match": mark }), a = await r.json()
    if (r.status === 409 && a.text !== undefined) return { conflict: { mark: a.mark, text: a.text } }
    if (!r.ok) throw new PcError(r.status, a.errors ?? [])
    return { mark: a.mark }
  }
  /** Waits until the file on the disk is another one than `mark`, as when an agent changed it. */
  async changed(name: string, mark: string, signal?: AbortSignal): Promise<string> {
    for (;;) {
      const r = await this.ask("GET", `projects/${encodeURIComponent(name)}/changed?after=${mark}`, undefined, {}, signal)
      if (r.status === 200) return (await r.json() as { mark: string }).mark
      if (r.status !== 204) throw new PcError(r.status, [])
    }
  }
  past(name: string) { return this.json<ReadonlyArray<Happened>>("GET", `projects/${encodeURIComponent(name)}/past`) }
  keepPast(name: string, log: ReadonlyArray<Happened>) { return this.json<unknown>("PUT", `projects/${encodeURIComponent(name)}/past`, log) }
  /** How a timeline was at times worth keeping, in whatever form the page likes. */
  versions<A>(name: string) { return this.json<ReadonlyArray<A>>("GET", `projects/${encodeURIComponent(name)}/versions`) }
  keepVersions(name: string, all: ReadonlyArray<unknown>) { return this.json<unknown>("PUT", `projects/${encodeURIComponent(name)}/versions`, all) }
  /** Gives a timeline's file another name. Its past and its versions go along. */
  async rename(name: string, to: string) { return (await this.json<{ mark: string }>("POST", `projects/${encodeURIComponent(name)}/name`, { to })).mark }
  /** Puts footage out of a saved project into the timelines' folder. `known` says what it has to be in the end. */
  async unpack(name: string, file: Blob, known: { readonly sum: string }, on: (bytes: number) => void = () => {}): Promise<PcFile> {
    const PART = 16 << 20
    for (let at = 0;; at += PART) {
      const last = at + PART >= file.size, r = await fetch(`/api/unpack/${encodeURIComponent(name)}?at=${at}${last ? `&sum=${known.sum}` : ""}`, { method: "PUT", headers: { "x-scar-key": this.key }, body: file.slice(at, at + PART) }), a = await r.json()
      if (!r.ok) throw new PcError(r.status, a.errors ?? [])
      on(Math.min(file.size, at + PART)); if (last) return a as PcFile
    }
  }

  /** A file by the name the core wants, such as a transcript or a font. Nothing when there's none. */
  async find(project: string, name: string) { return this.none(this.json<PcFile | { family: string; file: PcFile }>("POST", "find", { project, name })) }
  /** The computer's own file for one that was chosen in the browser, by its content. Then nothing has to be copied. */
  async findBy(known: { readonly name: string; readonly size: number; readonly sum: string }) { return this.none(this.json<PcFile>("POST", "find", known)) }
  private none<A>(p: Promise<A>) { return p.catch((e) => { if (e instanceof PcError && e.status === 404) return undefined; throw e }) }
  /** Opens the computer's own dialog. Empty when nothing was chosen. */
  async choose(kind?: "words" | "sound" | "table" | "folder") { return (await this.json<{ files: ReadonlyArray<PcFile> }>("POST", "choose", { kind: kind ?? "" })).files }
  /** Writes a recording into the project's folder, in parts, under a name that's still free. */
  async keep(name: string, sound: Blob): Promise<PcFile> {
    const PART = 24 << 20; let file: PcFile | undefined
    for (let at = 0; at < sound.size; at += PART) {
      const r = await fetch(`/api/keep/${file ? file.id : encodeURIComponent(name)}`, { method: "POST", headers: { "x-scar-key": this.key }, body: sound.slice(at, at + PART) }), a = await r.json()
      if (!r.ok) throw new PcError(r.status, a.errors ?? []); file = a as PcFile
    }
    return file!
  }
  /** Where a file's bytes are, for whoever reads them in parts with `Range`. */
  source(id: number) { return { url: `/api/bytes/${id}`, headers: { "x-scar-key": this.key } } }
  async bytes(id: number) { const r = await this.ask("GET", `bytes/${id}`); if (!r.ok) throw new PcError(r.status, []); return new Uint8Array(await r.arrayBuffer()) }

  /** Renders a timeline with the native engine, into the project's folder. */
  async export(project: string, how: PcOrder = {}) { return (await this.json<{ job: number }>("POST", "export", { project, ...how })).job }
  /** The codecs this computer can write. */
  async can() { return (await this.json<{ codecs: ReadonlyArray<PcCodec> }>("GET", "can")).codecs }
  /** Which whisper models are here already, and which can be fetched. Fetching one is the only thing here that needs the internet. */
  models() { return this.json<{ ready: boolean; can: boolean; here: ReadonlyArray<string>; models: ReadonlyArray<string> }>("GET", "words") }
  async writeDown(file: number, how: { readonly model?: string; readonly language?: string } = {}) { return (await this.json<{ job: number }>("POST", "words", { id: file, ...how })).job }
  /** A smaller copy of a large video, for looking at while editing. Nothing when there can't be one. The first time it has to be made, which takes a while. */
  async light(file: number, signal?: AbortSignal): Promise<PcFile | undefined> {
    const rest = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal?.addEventListener("abort", () => { clearTimeout(t); r() }, { once: true }) })
    for (;;) {
      if (signal?.aborted) return undefined
      const a = await this.json<{ file: PcFile } | { busy: true } | { job: number }>("POST", "light", { id: file }, signal)
      if ("file" in a) return a.file
      if ("busy" in a) { await rest(1500); continue }
      for (let ms = 100;; ms = 500) { await rest(ms); if (signal?.aborted) return undefined; const s = await this.job<LightJob>(a.job); if (s.state === "done") return s.file; if (s.state !== "running") return undefined }
    }
  }
  job<J extends Job | WordsJob | LightJob = Job>(n: number) { return this.json<J>("GET", `jobs/${n}`) }
  stop(n: number) { return this.json<unknown>("DELETE", `jobs/${n}`) }
}

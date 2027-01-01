// The finished video. Here the browser makes it, with the device's own video chip where there is one.
import { Context, Effect, Layer } from "effect"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Problem, explain, noRoom, problem } from "./Problem.ts"
import { bitsOf, type How, type Job } from "./Queue.ts"
import { Stage } from "./Stage.ts"
import * as Store from "./Store.ts"

export interface Order { readonly projectId: string; readonly name: string; /** What it's called in the page's storage, where no other has that name. */ readonly store: string; /** The timeline as it was when this was ordered, and its small files. */ readonly text: string; readonly texts: Readonly<Record<string, Uint8Array>>; readonly height: number; readonly width: number; readonly fps: number; readonly seconds: number; /** Names the edit: a stopped export goes on only when it's still the same. */ readonly print: string; readonly draft?: boolean | undefined; /** Everything else, when the Deliver page asks. */ readonly how?: How | undefined }
/** What can be written here, at a size and a rate. `stills` and sounds go by their endings. */
export interface Can { readonly kinds: ReadonlyArray<How["kind"]>; readonly codecs: ReadonlyArray<NonNullable<How["codec"]>> }
export interface Ready { readonly file?: File | undefined; readonly name: string; readonly bytes: number; readonly folder?: string | undefined }
interface Shape {
  /** About how large it will be. */
  readonly bytes: (o: Order) => number
  readonly run: (o: Order, on: (p: ExportProgress) => void) => Effect.Effect<Ready, Problem>
  readonly save: (r: Ready) => Effect.Effect<void>
  /** Hands it to another app, where the device can. */
  readonly share: (r: Ready) => Effect.Effect<boolean>
  readonly shares: boolean
  readonly can: (width: number, height: number, fps: number) => Effect.Effect<Can>
  readonly kept?: Kept
}
/** Exports of a plain browser, which lie in the page's storage until somebody removes them. On a computer they're in the project's folder. */
export interface Kept {
  /** Those of a project, as they were. One that ran or waited when the page was closed is stopped now. */
  readonly of: (project: string) => Effect.Effect<ReadonlyArray<Job>>
  readonly put: (j: Job) => Effect.Effect<void>
  readonly forget: (j: Job) => Effect.Effect<void>
  /** Deletes all of a project's. */
  readonly clear: (project: string) => Effect.Effect<void>
  /** Deletes what's older than a week, but nothing of a project that's open somewhere. */
  readonly tidy: Effect.Effect<void>
}
export class Export extends Context.Service<Export, Shape>()("scar/Export") {}
const bytes = (o: Order) => { const h = o.how; return h ? /^(png|jpg|webp)$/.test(h.kind) ? 2e7 : ((/^(wav|m4a|ogg|flac|mp3)$/.test(h.kind) ? 0 : bitsOf(h)) + (h.kind === "wav" ? 1536e3 : h.sound ? h.soundBits : 0)) / 8 * o.seconds * 1.04 : (o.width * o.height * o.fps * 0.08 + 192e3) / 8 * o.seconds * 1.04 }
const CODECS = { h264: "avc", h265: "hevc", av1: "av1", vp9: "vp9" } as const, TYPES: Partial<Record<How["kind"], string>> = { mov: "video/quicktime", mkv: "video/x-matroska", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", png: "image/png", jpg: "image/jpeg", webp: "image/webp", webm: "video/webm" }
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true }), typeOf = (kind: How["kind"] | undefined) => TYPES[kind ?? "mp4"] ?? "video/mp4"
const readyOf = async (o: Order): Promise<Ready> => { const file = await (await (await folder()).getFileHandle(o.store)).getFile(); return { file: new File([file], o.name, { type: typeOf(o.how?.kind) }), name: o.name, bytes: file.size } }
type Row = Job & { readonly project: string; readonly changed: number }
/** What the Export button writes. There's one for each project, so a stopped one is found again. */
export const storeOf = (project: string) => `film-${project}.mp4`
const WEEK = 7 * 24 * 3600e3
export const ExportHere = Layer.effect(Export, Effect.gen(function* () {
  const { pictures } = yield* Stage
  return Export.of({
    bytes, shares: matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [new File([], "a.mp4", { type: "video/mp4" })] }),
    run: Effect.fn("Export.run")(function* (o: Order, on: (p: ExportProgress) => void) {
      if (typeof VideoEncoder === "undefined" && !/^(wav|m4a|png|jpg|webp)$/.test(o.how?.kind ?? "mp4")) return yield* problem("This browser can't export", "It has no way to write video. Open the same page in a newer Chrome, Edge or Safari.")
      const e = yield* Effect.promise(() => navigator.storage.estimate()); if ((e.quota ?? 0) - (e.usage ?? 0) < bytes(o) * 1.05) return yield* noRoom(bytes(o))
      const lock = yield* Effect.promise(async () => navigator.wakeLock?.request("screen").catch(() => undefined))
      const h = o.how, all = h && h.from === undefined && h.to === undefined, asks = h ? { kind: h.kind as Exclude<How["kind"], "mp3">, ...(h.codec && h.codec !== "prores" ? { codec: CODECS[h.codec] } : {}), fps: h.fps, bitrate: bitsOf(h), muted: !h.sound, soundBits: h.soundBits, ...(h.at !== undefined ? { from: Math.floor(h.at * h.fps + 1e-3) } : all ? {} : { from: Math.round((h.from ?? 0) * h.fps), ...(h.to === undefined ? {} : { to: Math.round(h.to * h.fps) }) }) } : {}
      yield* pictures.ask("export", { name: o.store, text: o.text, texts: o.texts, height: o.height, print: o.print, ...asks }, { say: on }).pipe(Effect.mapError((x) => explain(x, "export")), Effect.ensuring(Effect.promise(async () => { await lock?.release().catch(() => {}) })))
      return yield* Effect.tryPromise({ try: () => readyOf(o), catch: (x) => explain(x, "export") })
    }),
    can: (width, height, fps) => pictures.ask("can", { width, height, fps }).pipe(Effect.map(({ codecs, sounds }): Can => { const has = (c: "avc" | "hevc" | "av1" | "vp9") => codecs.includes(c), mp4 = has("avc") || has("hevc") || has("av1"); return { codecs: [...(has("avc") ? ["h264" as const] : []), ...(has("hevc") ? ["h265" as const] : []), ...(has("av1") ? ["av1" as const] : []), ...(has("vp9") ? ["vp9" as const] : [])], kinds: [...(mp4 ? ["mp4" as const] : []), ...(has("avc") || has("hevc") ? ["mov" as const] : []), ...(has("vp9") || has("av1") ? ["webm" as const] : []), ...(codecs.length ? ["mkv" as const] : []), ...sounds, "png", "jpg", "webp"] } }), Effect.orElseSucceed((): Can => ({ kinds: ["wav", "png", "jpg"], codecs: [] }))),
    kept: {
      of: (project) => Store.all<Row>("exports").pipe(Effect.flatMap((all) => Effect.forEach(all.filter((r) => r.project === project).sort((a, b) => a.at - b.at), ({ project: _, changed: _c, ...j }) => j.state === "done"
        ? Effect.tryPromise(() => readyOf(j.order)).pipe(Effect.map((ready): Job => ({ ...j, ready })), Effect.orElseSucceed((): Job => ({ ...j, state: "stopped", ready: undefined, part: 0 })))
        : Effect.succeed<Job>(j.state === "failed" ? j : { ...j, state: "stopped" }))), Effect.orElseSucceed(() => [])),
      // The file itself lies in the storage already.
      put: ({ ready: _, ...j }) => Store.put("exports", { ...j, problem: j.problem && { title: j.problem.title, words: j.problem.words, fix: j.problem.fix }, project: j.order.projectId, changed: Date.now() }).pipe(Effect.ignore),
      forget: (j) => Store.remove("exports", j.id).pipe(Effect.andThen(pictures.ask("forget", { name: j.order.store })), Effect.ignore),
      clear: Effect.fn("Export.clear")(function* (project: string) { for (const r of (yield* Store.all<Row>("exports")).filter((r) => r.project === project)) { yield* Store.remove("exports", r.id); yield* pictures.ask("forget", { name: r.order.store }) } yield* pictures.ask("forget", { name: storeOf(project) }) }, (e) => e.pipe(Effect.ignore)),
      tidy: Effect.gen(function* () {
        const old = Date.now() - WEEK, open = new Set(((yield* Effect.promise(async () => navigator.locks?.query())) ?? {}).held?.map((l) => l.name)), all = yield* Store.all<Row>("exports"), mine = new Set<string>(), over = new Set<string>()
        for (const r of all) if (r.changed < old && !open.has(`scar ${r.project}`)) { yield* Store.remove("exports", r.id); over.add(r.order.store) } else mine.add(r.order.store)
        yield* Effect.tryPromise(async () => { const d = await folder(); for await (const [n, h] of (d as unknown as { entries: () => AsyncIterable<[string, FileSystemFileHandle]> }).entries()) if (over.has(n.replace(/\.log$/, ""))) await d.removeEntry(n).catch(() => {}); else if (!mine.has(n.replace(/\.log$/, "")) && ![...open].some((l) => l && n.startsWith(storeOf(l.slice(5)))) && (await h.getFile()).lastModified < old) await d.removeEntry(n).catch(() => {}) })
      }).pipe(Effect.ignore),
    },
    save: (r) => Effect.sync(() => { if (!r.file) return; const a = document.createElement("a"), url = URL.createObjectURL(r.file); a.href = url; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3) }),
    share: (r) => r.file ? Effect.promise(() => navigator.share({ files: [r.file!] }).then(() => true, () => false)) : Effect.succeed(false),
  })
}))

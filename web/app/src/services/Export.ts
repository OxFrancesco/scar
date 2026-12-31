// The finished video. Here the browser makes it, with the device's own video chip where there is one.
import { Context, Effect, Layer } from "effect"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Problem, explain, noRoom, problem } from "./Problem.ts"
import { bitsOf, type How } from "./Queue.ts"
import { Stage } from "./Stage.ts"

export interface Order { readonly projectId: string; readonly name: string; readonly height: number; readonly width: number; readonly fps: number; readonly seconds: number; /** Names the edit: a stopped export goes on only when it's still the same. */ readonly print: string; readonly draft?: boolean | undefined; /** Everything else, when the Deliver page asks. */ readonly how?: How | undefined }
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
  /** Deletes a result that was only kept to be saved. */
  readonly forget: (r: Ready) => Effect.Effect<void>
}
export class Export extends Context.Service<Export, Shape>()("scar/Export") {}
const bytes = (o: Order) => { const h = o.how; return h ? /^(png|jpg|webp)$/.test(h.kind) ? 2e7 : ((/^(wav|m4a|ogg|flac|mp3)$/.test(h.kind) ? 0 : bitsOf(h)) + (h.kind === "wav" ? 1536e3 : h.sound ? h.soundBits : 0)) / 8 * o.seconds * 1.04 : (o.width * o.height * o.fps * 0.08 + 192e3) / 8 * o.seconds * 1.04 }
const CODECS = { h264: "avc", h265: "hevc", av1: "av1", vp9: "vp9" } as const, TYPES: Partial<Record<How["kind"], string>> = { mov: "video/quicktime", mkv: "video/x-matroska", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", png: "image/png", jpg: "image/jpeg", webp: "image/webp", webm: "video/webm" }
export const ExportHere = Layer.effect(Export, Effect.gen(function* () {
  const { pictures } = yield* Stage
  return Export.of({
    bytes, shares: matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [new File([], "a.mp4", { type: "video/mp4" })] }),
    run: Effect.fn("Export.run")(function* (o: Order, on: (p: ExportProgress) => void) {
      if (typeof VideoEncoder === "undefined" && !/^(wav|m4a|png|jpg|webp)$/.test(o.how?.kind ?? "mp4")) return yield* problem("This browser can't export", "It has no way to write video. Open the same page in a newer Chrome, Edge or Safari.")
      const e = yield* Effect.promise(() => navigator.storage.estimate()); if ((e.quota ?? 0) - (e.usage ?? 0) < bytes(o) * 1.05) return yield* noRoom(bytes(o))
      const lock = yield* Effect.promise(async () => navigator.wakeLock?.request("screen").catch(() => undefined))
      const h = o.how, all = h && h.from === undefined && h.to === undefined, asks = h ? { kind: h.kind as Exclude<How["kind"], "mp3">, ...(h.codec && h.codec !== "prores" ? { codec: CODECS[h.codec] } : {}), fps: h.fps, bitrate: bitsOf(h), muted: !h.sound, soundBits: h.soundBits, ...(h.at !== undefined ? { from: Math.floor(h.at * h.fps + 1e-3) } : all ? {} : { from: Math.round((h.from ?? 0) * h.fps), ...(h.to === undefined ? {} : { to: Math.round(h.to * h.fps) }) }) } : {}
      yield* pictures.ask("export", { name: o.name, height: o.height, print: o.print, ...asks }, { say: on }).pipe(Effect.mapError((x) => explain(x, "export")), Effect.ensuring(Effect.promise(async () => { await lock?.release().catch(() => {}) })))
      const file = yield* Effect.tryPromise({ try: async () => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("exports")).getFileHandle(o.name)).getFile(), catch: (x) => explain(x, "export") })
      return { file: new File([file], o.name, { type: TYPES[h?.kind ?? "mp4"] ?? "video/mp4" }), name: o.name, bytes: file.size }
    }),
    can: (width, height, fps) => pictures.ask("can", { width, height, fps }).pipe(Effect.map(({ codecs, sounds }): Can => { const has = (c: "avc" | "hevc" | "av1" | "vp9") => codecs.includes(c), mp4 = has("avc") || has("hevc") || has("av1"); return { codecs: [...(has("avc") ? ["h264" as const] : []), ...(has("hevc") ? ["h265" as const] : []), ...(has("av1") ? ["av1" as const] : []), ...(has("vp9") ? ["vp9" as const] : [])], kinds: [...(mp4 ? ["mp4" as const] : []), ...(has("avc") || has("hevc") ? ["mov" as const] : []), ...(has("vp9") || has("av1") ? ["webm" as const] : []), ...(codecs.length ? ["mkv" as const] : []), ...sounds, "png", "jpg", "webp"] } }), Effect.orElseSucceed((): Can => ({ kinds: ["wav", "png", "jpg"], codecs: [] }))),
    forget: (r) => Effect.promise(async () => { await (await (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true })).removeEntry(r.name) }).pipe(Effect.ignore),
    save: (r) => Effect.sync(() => { if (!r.file) return; const a = document.createElement("a"), url = URL.createObjectURL(r.file); a.href = url; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3) }),
    share: (r) => r.file ? Effect.promise(() => navigator.share({ files: [r.file!] }).then(() => true, () => false)) : Effect.succeed(false),
  })
}))

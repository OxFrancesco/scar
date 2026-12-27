// The finished video. Here the browser makes it, with the device's own video chip where there is one.
import { Context, Effect, Layer } from "effect"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Problem, explain, noRoom, problem } from "./Problem.ts"
import { Stage } from "./Stage.ts"

export interface Order { readonly projectId: string; readonly name: string; readonly height: number; readonly width: number; readonly fps: number; readonly seconds: number; /** Names the edit: a stopped export goes on only when it's still the same. */ readonly print: string; readonly draft?: boolean | undefined }
export interface Ready { readonly file?: File | undefined; readonly name: string; readonly bytes: number; readonly folder?: string | undefined }
interface Shape {
  /** About how large it will be. */
  readonly bytes: (o: Order) => number
  readonly run: (o: Order, on: (p: ExportProgress) => void) => Effect.Effect<Ready, Problem>
  readonly save: (r: Ready) => Effect.Effect<void>
  /** Hands it to another app, where the device can. */
  readonly share: (r: Ready) => Effect.Effect<boolean>
  readonly shares: boolean
}
export class Export extends Context.Service<Export, Shape>()("scar/Export") {}
const bytes = (o: Order) => (o.width * o.height * o.fps * 0.08 + 192e3) / 8 * o.seconds * 1.04
export const ExportHere = Layer.effect(Export, Effect.gen(function* () {
  const { pictures } = yield* Stage
  return Export.of({
    bytes, shares: matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [new File([], "a.mp4", { type: "video/mp4" })] }),
    run: Effect.fn("Export.run")(function* (o: Order, on: (p: ExportProgress) => void) {
      if (typeof VideoEncoder === "undefined") return yield* problem("This browser can't export", "It has no way to write video. Open the same page in a newer Chrome, Edge or Safari.")
      const e = yield* Effect.promise(() => navigator.storage.estimate()); if ((e.quota ?? 0) - (e.usage ?? 0) < bytes(o) * 1.05) return yield* noRoom(bytes(o))
      const lock = yield* Effect.promise(async () => navigator.wakeLock?.request("screen").catch(() => undefined))
      yield* pictures.ask("export", { name: o.name, height: o.height, print: o.print }, { say: on }).pipe(Effect.mapError((x) => explain(x, "export")), Effect.ensuring(Effect.promise(async () => { await lock?.release().catch(() => {}) })))
      const file = yield* Effect.tryPromise({ try: async () => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("exports")).getFileHandle(o.name)).getFile(), catch: (x) => explain(x, "export") })
      return { file: new File([file], o.name, { type: "video/mp4" }), name: o.name, bytes: file.size }
    }),
    save: (r) => Effect.sync(() => { if (!r.file) return; const a = document.createElement("a"), url = URL.createObjectURL(r.file); a.href = url; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3) }),
    share: (r) => r.file ? Effect.promise(() => navigator.share({ files: [r.file!] }).then(() => true, () => false)) : Effect.succeed(false),
  })
}))

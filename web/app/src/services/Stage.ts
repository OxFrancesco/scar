// The two workers, asked as effects. Interrupting an effect stops the work.
import { Context, Effect, Layer, Schema } from "effect"
import type { Answer, Args, Aside, Ask, Done, EarsCalls, Event, Reason, Say, StageCalls } from "../stage/protocol.ts"

export class StageError extends Schema.TaggedError<StageError>()("StageError", { reason: Schema.String, message: Schema.String }) {
  get why() { return this.reason as Reason }
}
type Options<C, K extends keyof C> = { readonly say?: (s: Say<C, K>) => void; readonly move?: ReadonlyArray<Transferable> }
export interface Line<C> {
  readonly ask: <K extends keyof C & string>(what: K, args: Args<C, K>, options?: Options<C, K>) => Effect.Effect<Done<C, K>, StageError>
  /** For what a finger asks for sixty times a second: nobody waits for an answer. */
  readonly tell: <K extends keyof C & string>(what: K, args: Args<C, K>) => void
  readonly aside: (a: Aside) => void
}
/** A worker, started now and ended with the scope. */
export const lineTo = <C>(file: string, on: (e: Event) => void = () => {}) => Effect.acquireRelease(Effect.sync(() => {
  const worker = new Worker(file, { type: "module" }), waiting = new Map<number, { done: (v: unknown) => void; failed: (e: StageError) => void; say: ((s: never) => void) | undefined }>(); let ids = 0
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if ("event" in data) { on(data.event); return }
    const w = waiting.get(data.id); if (!w) return
    if ("say" in data) return w.say?.(data.say as never)
    waiting.delete(data.id); if ("error" in data) w.failed(new StageError(data.error)); else w.done(data.done)
  }
  worker.onerror = (e) => { e.preventDefault(); const x = new StageError({ reason: "broken", message: e.message || "The part that shows pictures stopped" }); for (const w of waiting.values()) w.failed(x); waiting.clear() }
  const send = (what: string, args: unknown, move: ReadonlyArray<Transferable> = []) => { const id = ++ids; worker.postMessage({ id, do: what, args } satisfies Ask, [...move]); return id }
  const it: Line<C> = {
    aside: (a) => worker.postMessage(a), tell: (what, args) => void send(what, args),
    ask: (what, args, o = {}) => Effect.callback((resume) => {
      const id = send(what, args, o.move); waiting.set(id, { done: (v) => resume(Effect.succeed(v as never)), failed: (e) => resume(Effect.fail(e)), say: o.say as never })
      return Effect.sync(() => { waiting.delete(id); worker.postMessage({ cancel: id } satisfies Aside) })
    }),
  }
  return { it, worker }
}), ({ worker }) => Effect.sync(() => worker.terminate())).pipe(Effect.map((x) => x.it))
interface Shape { readonly pictures: Line<StageCalls>; readonly ears: Line<EarsCalls>; readonly events: Set<(e: Event) => void> }
export class Stage extends Context.Service<Stage, Shape>()("scar/Stage") {
  static readonly layer = Layer.effect(Stage, Effect.gen(function* () {
    const events = new Set<(e: Event) => void>()
    const line = <C>(file: string) => lineTo<C>(file, (e) => { for (const f of events) f(e) })
    return Stage.of({ pictures: yield* line<StageCalls>("stage.js"), ears: yield* line<EarsCalls>("ears.js"), events })
  }))
}

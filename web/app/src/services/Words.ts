// Speech to text. Here the device does it itself, so the sound never leaves it. Only the model is fetched, once, after the person chose it.
import { Context, Effect, Layer, Queue, Stream } from "effect"
import type { Part } from "../../../words/src/make.ts"
import { has, type ModelId, MODELS } from "../../../words/src/models.ts"
import type { ScribeCalls } from "../stage/protocol.ts"
import type { Ref } from "./Footage.ts"
import { explain, type Problem } from "./Problem.ts"
import { lineTo } from "./Stage.ts"
import * as Store from "./Store.ts"

export type { ModelId }
export interface Model { readonly id: ModelId; readonly bytes: number; readonly here: boolean }
/** While the model comes, and then after every part: the words so far, as the JSON that `words` in the timeline names. */
export type Heard = { readonly loading: { readonly bytes: number; readonly of: number } } | { readonly part: number; readonly json: string; readonly said: number }
interface Shape {
  readonly models: Effect.Effect<ReadonlyArray<Model>>
  /** Goes on where it was stopped, with the model it was started with. */
  readonly make: (recording: { readonly file: Blob; readonly ref: Ref }, model: ModelId) => Stream.Stream<Heard, Problem>
}
export class Words extends Context.Service<Words, Shape>()("scar/Words") {}

interface Row { readonly sum: string; readonly model: ModelId; readonly parts: ReadonlyArray<Part> }
/** As `transcript` in web/words writes it, which can't come along here without its engine. */
const jsonOf = (parts: ReadonlyArray<Part>, model: ModelId, length: number) => { const last = parts[parts.length - 1]!; return JSON.stringify({ words: parts.flatMap((p) => p.words), language: last.language, made: { by: MODELS.find((m) => m.id === model)!.name, where: "device", until: last.until, done: last.until >= length - 0.05 } }) }
export const WordsHere = Layer.succeed(Words, Words.of({
  models: Effect.promise(() => Promise.all(MODELS.map(async (m) => ({ id: m.id, bytes: m.bytes, here: await has(m.id).catch(() => false) })))),
  make: ({ file, ref }, model) => Stream.callback<Heard, Problem>(Effect.fnUntraced(function* (queue) {
    const kept = yield* Store.get<Row>("heard", ref.sum).pipe(Effect.orElseSucceed(() => undefined)), parts = kept?.model === model ? [...kept.parts] : [], scribe = yield* lineTo<ScribeCalls>("scribe.js")
    const tell = (length: number) => Queue.offerUnsafe(queue, { part: Math.min(1, parts[parts.length - 1]!.until / length), json: jsonOf(parts, model, length), said: parts.reduce((n, p) => n + p.words.length, 0) })
    yield* scribe.ask("write", { file, model, parts: [...parts] }, { say: (s) => { if ("loading" in s) return void Queue.offerUnsafe(queue, s); parts.push(s.part); void Effect.runPromise(Store.put("heard", { sum: ref.sum, model, parts: [...parts] }).pipe(Effect.ignore)); tell(s.length) } }).pipe(
      Effect.mapError((e) => explain(e, "write down the words", ref.name)), Effect.matchEffect({ onFailure: (p) => Queue.fail(queue, p), onSuccess: ({ length }) => Effect.sync(() => { if (parts.length) tell(length) }).pipe(Effect.andThen(Queue.end(queue))) }))
  }, Effect.scoped)),
}))

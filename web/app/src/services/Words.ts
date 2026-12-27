// Speech to text. Nobody makes one yet: web/words is being built, and the panel offers it once there's a model to pick.
import { Context, Effect, Layer, Stream } from "effect"
import type { Problem } from "./Problem.ts"

export interface Model { readonly id: string; readonly name: string; readonly bytes: number; readonly here: boolean }
/** One recording's words so far, as the caption JSON that `of` reads. `part` is how far it has come, 0 to 1. */
export interface Heard { readonly part: number; readonly json: string }
interface Shape { readonly models: Effect.Effect<ReadonlyArray<Model>>; readonly make: (file: Blob, model: string) => Stream.Stream<Heard, Problem> }
export class Words extends Context.Service<Words, Shape>()("scar/Words") {}
export const WordsNone = Layer.succeed(Words, Words.of({ models: Effect.succeed([]), make: () => Stream.empty }))

import { Effect, Schema } from "effect"

export const Reason = Schema.Literals(["unreadable", "no picture track", "codec", "decoder", "encoder", "disk full", "disk", "stopped"])
export type Reason = typeof Reason.Type

export class MediaError extends Schema.TaggedError<MediaError>()("MediaError", { reason: Reason, message: Schema.String }) {}

export const fail = (reason: Reason, message: string) => new MediaError({ reason, message })

const told = (e: unknown, reason: Reason) => {
  if (e instanceof MediaError) return e
  const name = e instanceof Error ? e.name : ""
  if (name === "AbortError") return fail("stopped", "Stopped")
  if (name === "QuotaExceededError") return reason === "decoder" ? fail("decoder", (e as Error).message) : fail("disk full", "This device has no space left for the video")
  return fail(reason, e instanceof Error ? e.message : String(e))
}

/** Runs browser code as an effect whose failures are MediaErrors. Interrupting the effect aborts the signal. */
export const attempt = <A>(reason: Reason, run: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, MediaError> =>
  Effect.tryPromise({ try: run, catch: (e) => told(e, reason) })

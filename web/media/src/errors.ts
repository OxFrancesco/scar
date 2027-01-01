import { Effect, Schema } from "effect"

export const Reason = Schema.Literals(["unreadable", "no picture track", "codec", "decoder", "encoder", "size", "graphics", "disk full", "disk", "stopped", "broken"])
export type Reason = typeof Reason.Type

export class MediaError extends Schema.TaggedError<MediaError>()("MediaError", { reason: Reason, message: Schema.String }) {}

export const fail = (reason: Reason, message: string) => new MediaError({ reason, message })

export const told = (e: unknown, reason: Reason) => {
  if (e instanceof MediaError) return e
  const name = e instanceof Error ? e.name : ""
  if (name === "AbortError") return fail("stopped", "Stopped")
  // Browsers use the same name for a full disk and for a video chip they take back from a page that's idle in the background.
  if (name === "QuotaExceededError" && /reclaim/i.test((e as Error).message)) return fail(reason, "The browser took the video chip back. Carry on to finish")
  // Decoders and encoders use it too, when they run out of something else. What writes to the disk says itself when that is full.
  if (name === "QuotaExceededError") return fail(reason, (e as Error).message)
  return fail(reason, e instanceof Error ? e.message : String(e))
}

/** Runs browser code as an effect whose failures are MediaErrors. Interrupting the effect aborts the signal. */
export const attempt = <A>(reason: Reason, run: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, MediaError> =>
  Effect.tryPromise({ try: run, catch: (e) => told(e, reason) })

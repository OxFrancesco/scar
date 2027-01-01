// What the page and its two workers say to each other. Every question has a number and gets one answer, or an error in words.
import type { Facts, Play } from "../../../core/core.ts"
import type { Loudness } from "../../../core/mixer.ts"
import type { Footage } from "../../../media/src/bytes.ts"
import type { Made } from "../../../media/src/deliver.ts"
import type { Part } from "../../../words/src/make.ts"
import type { ModelId } from "../../../words/src/models.ts"

export type Reason = "unreadable" | "codec" | "decoder" | "encoder" | "size" | "graphics" | "disk full" | "disk" | "stopped" | "model" | "broken"

/** What's in a file somebody chose, and whether this browser can show it. */
export interface Known { readonly facts: Facts; readonly playable: boolean; readonly codec: string }
export interface Side { readonly file: string; readonly t: number }
export type Codec = "avc" | "hevc" | "av1" | "vp9" | "vp8"
/** The finished video, of the timeline in `text`, which needn't be the open one any more. `texts` are its small files as they were. `name` is what the file is
 *  called in the page's storage. Without the rest it's an MP4 in H.264 at the timeline's own rate, all of it. `from` and `to` are frames at the rate `fps`, the last one
 *  not included, and `bitrate` is bits a second. For a picture `kind` says its form, and `from` which frame. */
export interface ExportOptions {
  readonly name: string; readonly text: string; readonly texts?: Readonly<Record<string, Uint8Array>>; readonly height: number; readonly print: string; readonly kind?: "mp4" | "mov" | "webm" | "mkv" | "wav" | "m4a" | "ogg" | "flac" | "png" | "jpg" | "webp"; readonly codec?: Codec; readonly fps?: number; readonly from?: number; readonly to?: number
  readonly bitrate?: number; readonly muted?: boolean; readonly soundBits?: number; /** How many work at once. As many as this device is good for when left out. */ readonly lanes?: number
}
/** What a helper needs to draw a film by itself. */
export interface Helping { readonly text: string; readonly height: number; readonly fps?: number | undefined; readonly base: number; readonly config: VideoEncoderConfig; readonly first: number; readonly count: number }
export interface ExportProgress { readonly part: number; readonly bytes: number; readonly speed: number }
export interface Exported { readonly name: string; readonly bytes: number; readonly seconds: number; /** Pictures taken over as they were filmed, of how many. */ readonly copied: number; readonly frames: number }

export type ScopeId = "waveform" | "parade" | "vectorscope" | "histogram"
/** Which node of which clip or layer somebody looks at. `who` counts as `Core.peek` does. */
export interface NodeAt { readonly who: number; readonly node: number }

/** The worker for pictures. */
export interface StageCalls {
  screen: { args: { canvas: OffscreenCanvas; height: number }; done: void }
  size: { args: { height: number }; done: void }
  /** `as` says what the video is that this file is only a smaller copy of, when that one can't be shown itself. */
  add: { args: { name: string; file: Footage; as?: Facts; /** Only to be looked at by itself: no small pictures of it are made. */ alone?: boolean }; done: Known }
  drop: { args: { name: string }; done: void }
  /** A smaller copy of a video that was added, with the same pictures at the same moments. It takes the video's place everywhere but in exports. */
  light: { args: { name: string; file: Footage }; done: boolean }
  /** A whole small file for the core: a transcript, a font. */
  give: { args: { name: string; bytes: Uint8Array }; done: void }
  /** What the page's core was told about a file that isn't here now. */
  facts: { args: { name: string; facts: Facts | string }; done: void }
  timeline: { args: { text: string }; done: void }
  show: { args: { t: number; moving: boolean }; done: void }
  sides: { args: { a: Side | null; b: Side | null; width: number }; done: { a: ImageBitmap | null; b: ImageBitmap | null } | null }
  small: { args: { file: string; t: number }; done: { picture: ImageBitmap; time: number } | null }
  /** A few moments of another timeline that shows the same files, side by side in one picture, for the samples of effects and titles. `times` are its seconds.
   *  Nothing when there's more important work. */
  sample: { args: { text: string; times: ReadonlyArray<number>; width: number }; done: ImageBitmap | null }
  /** The picture as it was filmed, without green screens and effects, while somebody picks a colour from it. */
  bare: { args: { on: boolean }; done: void }
  /** The colour around a place of the picture that's shown, 0 to 1 across and down. */
  colour: { args: { x: number; y: number }; done: readonly [number, number, number] | null }
  /** While something else needs the memory: no pictures are made ahead. */
  rest: { args: { on: boolean }; done: void }
  /** What the picture shows until it's told otherwise: everything, nothing graded, or what one node picks. */
  view: { args: { plain: boolean; mask: (NodeAt & { how: "grey" | "mask" }) | null }; done: void }
  /** The colour a node gets at a spot of the picture, 0 to 1 across and down, a few pixels averaged. */
  taste: { args: NodeAt & { t: number; x: number; y: number }; done: readonly [number, number, number] | null }
  /** The picture at `t`, `width` pixels wide. A quick one may come from the previews. `with` draws it with another timeline. */
  still: { args: { t: number; width: number; quick?: boolean; with?: string }; done: ImageBitmap | null }
  /** Draws a scope of the picture on a canvas from now on. Without a canvas it changes its kind or its size, and without a kind it goes. */
  scope: { args: { id: number; kind: ScopeId | null; width: number; height: number; dark: boolean; canvas?: OffscreenCanvas }; done: void }
  poster: { args: { width: number }; done: Blob | null }
  play: { args: { from: number }; done: void }
  stop: { args: null; done: { shown: number; late: number } }
  export: { args: ExportOptions; done: Exported; say: ExportProgress }
  /** Encodes a stretch of a film for the worker that writes it. */
  make: { args: Helping; done: void; say: Made }
  /** What this browser can encode at a size, and which sound it can write. */
  can: { args: { width: number; height: number; fps: number }; done: { readonly codecs: ReadonlyArray<Codec>; readonly sounds: ReadonlyArray<"wav" | "m4a" | "ogg" | "flac"> } }
  /** Deletes what an export wrote, as soon as nothing writes there any more. */
  forget: { args: { name: string }; done: void }
}
/** All that's heard in a timeline, and how the desk mixes it. */
export interface Plays { readonly plays: ReadonlyArray<Play>; readonly files: ReadonlyArray<string>; readonly fps: number; readonly numbers: Float64Array }
/** The worker for sound. */
export interface EarsCalls {
  add: { args: { name: string; file: Footage }; done: Known }
  drop: { args: { name: string }; done: void }
  levels: { args: { name: string }; done: Float32Array; say: number }
  plays: { args: Plays; done: void }
  /** Every track by itself, before the mixing desk: one after another, both sides in turn. */
  dry: { args: { first: number; count: number; rate: number }; done: Float32Array }
  /** How loud a clip, a layer or a piece of audio is by itself between two seconds of the video, before its track. */
  loudness: { args: { plays: Plays; of: Play["of"]; item: number; from: number; to: number }; done: Loudness; say: number }
  /** How loud the whole video is. */
  whole: { args: { plays: Plays; seconds: number }; done: Loudness; say: number }
  /** The finished mix, as an export has it. */
  block: { args: { first: number; count: number; rate: number }; done: { left: Float32Array; right: Float32Array } }
}
/** The worker that writes down what's said. It lives only while it does. */
export interface ScribeCalls {
  /** Goes on after the last of `parts`. */
  write: { args: { file: Blob; model: ModelId; parts: ReadonlyArray<Part> }; done: { length: number }; say: { readonly loading: { readonly bytes: number; readonly of: number } } | { readonly part: Part; readonly length: number } }
}
/** The worker that makes smaller copies. It says how far it is, from 0 to 1. */
export interface CopierCalls {
  copy: { args: { file: Footage; name: string }; done: { bytes: number }; say: number }
  rest: { args: { on: boolean }; done: void }
}
/** Said without being asked. `clock` is the moment that's heard at `now`, on the clock both sides share. */
export type Aside = { readonly clock: { readonly audible: number; readonly now: number } } | { readonly cancel: number }
export type Event = { readonly missing: ReadonlyArray<string> } | { readonly trouble: string }

export interface Ask { readonly id: number; readonly do: string; readonly args: unknown }
export type Answer = { readonly id: number; readonly done: unknown } | { readonly id: number; readonly error: { reason: Reason; message: string } } | { readonly id: number; readonly say: unknown } | { readonly event: Event }

export type Args<C, K extends keyof C> = C[K] extends { args: infer A } ? A : never
export type Done<C, K extends keyof C> = C[K] extends { done: infer A } ? A : never
export type Say<C, K extends keyof C> = C[K] extends { say: infer A } ? A : never
export type Work<C> = { readonly [K in keyof C]: (args: Args<C, K>, signal: AbortSignal, say: (s: Say<C, K>) => void) => Promise<Done<C, K>> | Done<C, K> }

const reasonOf = (e: unknown): Reason => {
  const said = typeof e === "object" && e !== null && "reason" in e ? String(e.reason) : e instanceof Error ? e.name : ""
  if (["codec", "decoder", "encoder", "size", "graphics", "disk full", "disk", "stopped", "unreadable", "model"].includes(said)) return said as Reason
  return said === "no picture track" ? "unreadable" : said === "AbortError" ? "stopped" : said === "QuotaExceededError" ? "disk full" : "broken"
}
/** The worker's end: answers questions with `work`, several at once, and stops one when the page no longer wants it. */
export const answer = <C>(work: Work<C>, aside: (a: Aside) => void = () => {}) => {
  const post = (m: Answer, move: ReadonlyArray<Transferable> = []) => (self as unknown as Worker).postMessage(m, [...move])
  const running = new Map<number, AbortController>()
  self.onmessage = async ({ data }: MessageEvent<Ask | Aside>) => {
    if ("cancel" in data) return running.get(data.cancel)?.abort()
    if (!("id" in data)) return aside(data)
    const stop = new AbortController(); running.set(data.id, stop)
    try {
      const done: unknown = await work[data.do as keyof C](data.args as never, stop.signal, (say) => post({ id: data.id, say }))
      post({ id: data.id, done }, movable(done))
    } catch (e) { post({ id: data.id, error: { reason: stop.signal.aborted ? "stopped" : reasonOf(e), message: e instanceof Error ? e.message || e.name : String(e) } }) }
    finally { running.delete(data.id) }
  }
  return { tell: (event: Event) => post({ event }) }
}
/** What can be handed over instead of copied. */
const movable = (x: unknown): Transferable[] => {
  if (typeof x !== "object" || x === null) return []
  if (x instanceof ImageBitmap) return [x]
  if (ArrayBuffer.isView(x)) return [x.buffer as ArrayBuffer]
  return Object.getPrototypeOf(x) === Object.prototype ? Object.values(x).flatMap(movable) : []
}

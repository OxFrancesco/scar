// Speech to text on the device: Whisper in WebAssembly, or on the graphics chip where the browser has WebGPU. Run it in a worker of its own, because
// it keeps a thread busy. Nothing leaves the device; only the model is downloaded, once.

import { type AutomaticSpeechRecognitionPipeline, env, pipeline, Tensor } from "@huggingface/transformers"
import { fail } from "../../media/src/errors.ts"
import { cut, type Quiet, quiet, RATE, settle, speaks, type Word } from "./hear.ts"
import { type ModelId, modelOf } from "./models.ts"

export interface Options {
  readonly model: ModelId
  /** Seconds into the recording to go on from: the `until` of the last part that came. */
  readonly from?: number
  /** As a code such as "it". Left out, the first words decide. */
  readonly language?: string | undefined
  /** Where the page keeps the files of onnxruntime-web. */
  readonly engine: string
  /** What the person wants to know while a model loads. */
  readonly onLoad?: (p: { readonly bytes: number; readonly of: number }) => void
}
/** The next words. Everything before `until` is done. */
export interface Part { readonly words: ReadonlyArray<Word>; readonly until: number; readonly language: string; readonly on: "graphics chip" | "processor" }

/** `count` samples from a second on, 16,000 a second. */
export type Sound = (from: number, count: number) => Promise<Float32Array>

interface Loaded { readonly id: string; readonly ask: AutomaticSpeechRecognitionPipeline; readonly on: Part["on"] }
let loaded: Loaded | undefined

const gpu = async () => {
  const g = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ features: Set<string>; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu
  const a = await g?.requestAdapter().catch(() => null)
  return !!a && a.features.has("shader-f16") && !a.info?.isFallbackAdapter
}

const load = async (o: Options): Promise<Loaded> => {
  if (loaded?.id === o.model) return loaded
  await loaded?.ask.dispose(); loaded = undefined
  const model = modelOf(o.model), sizes = new Map<string, number>()
  env.allowLocalModels = false
  const wasm = env.backends.onnx.wasm!
  wasm.wasmPaths = o.engine
  // One thread fewer than there are, so the page stays quick. Without the page's isolation headers there's only one anyway.
  wasm.numThreads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(6, navigator.hardwareConcurrency - 1)) : 1
  const start = async (on: Part["on"]) => {
    const of = on === "processor" ? model.bytes : model.bytesWithGpu
    const ask = await pipeline("automatic-speech-recognition", model.repo, {
      ...(on === "processor" ? { device: "wasm", dtype: "q8" } : { device: "webgpu", dtype: "fp16" }),
      progress_callback: (p: { status: string; file?: string; loaded?: number }) => { if (p.status === "progress" && p.file) { sizes.set(p.file, p.loaded ?? 0); o.onLoad?.({ bytes: Math.min(of, [...sizes.values()].reduce((a, b) => a + b, 0)), of }) } }
    })
    return { id: o.model, ask: ask as AutomaticSpeechRecognitionPipeline, on }
  }
  loaded = await gpu() ? await start("graphics chip").catch(() => start("processor")) : await start("processor")
  // With times for words this version of the library forgets to give back what it remembered of each part, 100 MB at a time (their issue 1967).
  const kind = Object.getPrototypeOf(Object.getPrototypeOf(loaded.ask.model)) as { generate: (o: unknown) => Promise<{ sequences?: unknown; past_key_values?: { dispose: () => Promise<void> } }>; tidy?: boolean }
  if (!kind.tidy) {
    const generate = kind.generate; kind.tidy = true
    kind.generate = async function (this: unknown, x: unknown) { const out = await generate.call(this as never, x); if (out?.sequences && out.past_key_values) await out.past_key_values.dispose(); return out }
  }
  return loaded
}

/** Gives the memory back. */
export const unload = async () => { const l = loaded; loaded = undefined; await l?.ask.dispose() }

/** Which language is spoken, by asking for nothing but the first word of Whisper's answer. */
const languageOf = async ({ ask }: Loaded, x: Float32Array): Promise<string> => {
  const model = ask.model as unknown as ((i: unknown) => Promise<{ logits: Tensor }>) & { generation_config: { lang_to_id: Record<string, number>; decoder_start_token_id: number } }
  const { input_features } = await (ask.processor as unknown as (x: Float32Array) => Promise<{ input_features: Tensor }>)(x)
  const { logits } = await model({ input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(model.generation_config.decoder_start_token_id)]), [1, 1]) })
  const data = logits.data as Float32Array
  let best = "en", most = -Infinity
  for (const [token, id] of Object.entries(model.generation_config.lang_to_id)) if (data[id]! > most) { most = data[id]!; best = token.slice(2, -2) }
  return best
}

/** Whisper takes "l'acqua" and "well-known" apart. Those belong together, or a cut could go through them. */
const whole = (chunks: ReadonlyArray<{ text: string; timestamp: [number, number | null] }>, last: number): Word[] => {
  const out: { text: string; start: number; end: number }[] = []
  for (const { text, timestamp: [a, b] } of chunks) {
    const before = out[out.length - 1], t = text.trim()
    if (!t) continue
    if (before && (/^['’-]\p{L}/u.test(t) || /['’-]$/.test(before.text) && !/^\s/.test(text))) { before.text += t; before.end = b ?? last } else out.push({ text: t, start: a ?? 0, end: b ?? last })
  }
  return out
}

/** Seconds in a part. Whisper hears 30 at once. */
const LEAST = 12, MOST = 28

/** The words of a recording that lasts `length` seconds, part by part. Stop it with the signal and go on later with `from`. */
export async function* make(sound: Sound, length: number, o: Options, signal?: AbortSignal): AsyncGenerator<Part> {
  const l = await load(o).catch((e: unknown) => { throw fail("disk", `The speech model couldn't be loaded: ${e instanceof Error ? e.message : String(e)}`) })
  let at = o.from ?? 0, language = o.language
  while (at < length - 0.05) {
    signal?.throwIfAborted()
    const x = await sound(at, Math.ceil(Math.min(MOST + 2, length - at) * RATE)), q: Quiet = quiet(x), first = speaks(q)
    if (first < 0) { at = Math.min(length, at + Math.max(1, x.length / RATE - 1)); yield { words: [], until: at, language: language ?? "en", on: l.on }; continue }
    // Whisper makes things up in long silences, so a part starts with a voice.
    if (first > 100) { at += first / 100 - 0.3; continue }
    const last = at + x.length / RATE >= length - 0.05, end = last && q.power.length <= MOST * 100 ? q.power.length : cut(q, LEAST * 100, MOST * 100), part = x.subarray(0, end * RATE / 100)
    language ??= await languageOf(l, part)
    signal?.throwIfAborted()
    const said = await l.ask(part, { return_timestamps: "word", language, task: "transcribe" }) as { chunks?: { text: string; timestamp: [number, number | null] }[] }
    const own: Quiet = { power: q.power.subarray(0, end), floor: q.floor }, raw = whole(said.chunks ?? [], end / 100)
    const words = settle(raw, own).map((w) => ({ text: w.text, start: round(at + w.start), end: round(at + w.end) }))
    at = Math.min(length, at + end / 100)
    yield { words, until: at, language, on: l.on }
  }
}
const round = (x: number) => Math.round(x * 1000) / 1000

/** What a transcript is kept as. Scar reads it like the answer of a speech service, and the rest says who made it. */
export interface Transcript { readonly words: ReadonlyArray<Word>; readonly language: string; readonly made: { readonly by: string; readonly where: "device" | "cloud"; readonly until: number; readonly done: boolean } }
export const transcript = (parts: ReadonlyArray<Part>, model: ModelId, length: number): Transcript => {
  const last = parts[parts.length - 1]
  return { words: parts.flatMap((p) => p.words), language: last?.language ?? "en", made: { by: modelOf(model).name, where: "device", until: last?.until ?? 0, done: (last?.until ?? 0) >= length - 0.05 } }
}

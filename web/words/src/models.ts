// The two models a person can choose between. Both know about a hundred languages and give a time for each word.

export type ModelId = "fast" | "better"
export interface Model {
  readonly id: ModelId
  readonly name: string
  readonly repo: string
  /** What's downloaded once, in bytes, without a graphics chip and with one. */
  readonly bytes: number
  readonly bytesWithGpu: number
}
export const MODELS: ReadonlyArray<Model> = [
  { id: "fast", name: "Whisper base", repo: "onnx-community/whisper-base_timestamped", bytes: 77e6, bytesWithGpu: 146e6 },
  { id: "better", name: "Whisper small", repo: "onnx-community/whisper-small_timestamped", bytes: 249e6, bytesWithGpu: 485e6 }
]
export const modelOf = (id: ModelId) => MODELS.find((m) => m.id === id)!

const CACHE = "transformers-cache"
const mine = async (repo: string) => (await (await caches.open(CACHE)).keys()).filter((r) => r.url.includes(`/${repo}/`))
/** Whether a model is on this device already. */
export const has = async (id: ModelId): Promise<boolean> => (await mine(modelOf(id).repo)).some((r) => /decoder_model_merged/.test(r.url)) && (await mine(modelOf(id).repo)).some((r) => /encoder_model/.test(r.url))
/** Deletes it, to make room. */
export const forget = async (id: ModelId): Promise<void> => { const c = await caches.open(CACHE); for (const r of await mine(modelOf(id).repo)) await c.delete(r) }

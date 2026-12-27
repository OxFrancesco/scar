// The page the proofs run in: the core and the drawing, with footage read by mediabunny. The editor reads footage with `web/media` instead.
import { ALL_FORMATS, Input, UrlSource, VideoSampleSink } from "mediabunny"
import { type Answer, Core, type Facts, step, sumOf } from "../core/core"
import { coloursOf } from "../core/colour"
import { Draw, type Picture } from "../draw/draw"

interface Footage { readonly sink: VideoSampleSink; readonly turn: number; readonly width: number; readonly height: number; readonly start: number }
/** The first pictures' track, with a decoder that's told what the video says about its colours. */
const trackOf = async (name: string) => {
  const track = (await new Input({ source: new UrlSource(`/file?${encodeURIComponent(name)}`), formats: ALL_FORMATS }).getPrimaryVideoTrack())!
  const config = await track.getDecoderConfig()
  const d = config?.description, avcc = d ? ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer) : undefined
  if (config && track.codec === "avc") track.getDecoderConfig = async () => ({ ...config, colorSpace: coloursOf(avcc, track.codedHeight) })
  return track
}
const canvas = document.querySelector("canvas")!
const bytes = async (path: string) => { const r = await fetch(`/file?${encodeURIComponent(path)}`); return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined }

let core: Core, draw: Draw, answer: Answer, planes = false
const footage = new Map<string, Footage>()
const photos = new Map<string, ImageBitmap>()
const tried = new Set<string>()

const bring = async (want: string) => {
  if (tried.has(want)) return
  tried.add(want)
  if (want.endsWith(" levels")) { core.levels(want.slice(0, -7), new Float32Array(await (await fetch(`/levels?${encodeURIComponent(want.slice(0, -7))}`)).arrayBuffer())); return }
  if (/\.(mp4|mkv|mov|webm|mp3|wav|m4a|png|jpe?g|webp)$/.test(want)) {
    const f = await (await fetch(`/probe?${encodeURIComponent(want)}`)).json() as Facts | string
    core.facts(want, f)
    if (typeof f === "string") return
    if (f.kind === "picture") photos.set(want, await createImageBitmap(new Blob([(await bytes(want))! as BlobPart]), { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" }))
    if (f.kind !== "video") return
    const track = await trackOf(want)
    footage.set(want, { sink: new VideoSampleSink(track), turn: track.rotation, width: track.displayWidth, height: track.displayHeight, start: await track.getFirstTimestamp() })
  } else {
    const b = await bytes(want)
    if (b) core.file(want, b)
  }
}

const picture = async (name: string, t: number): Promise<Picture | undefined> => {
  const photo = photos.get(name)
  if (photo) return { image: photo, width: photo.width, height: photo.height, key: "photo" }
  const f = footage.get(name)
  const s = await f?.sink.getSample(f.start + t + 1e-4)
  if (!f || !s) return undefined
  const v = s.toVideoFrame()
  s.close()
  const size = { width: f.width, height: f.height, turn: f.turn, key: String(v.timestamp) }
  if (!planes) return { image: v, ...size }
  const data = new Uint8Array(v.allocationSize()), at = await v.copyTo(data)
  const p = { image: { format: v.format as "I420", data, offsets: at.map((x) => x.offset), strides: at.map((x) => x.stride), matrix: v.colorSpace.matrix, fullRange: v.colorSpace.fullRange }, ...size }
  v.close()
  return p
}

const page = {
  async open(doc: string, asPlanes = false, scale = 1) {
    planes = asPlanes
    core = await Core.open(fetch("/core.wasm"), scale)
    footage.clear(); photos.clear(); tried.clear()
    answer = core.load(doc)
    for (let i = 0; i < 8 && answer.wants.length; i++) { for (const w of answer.wants) await bring(w); answer = core.load(doc) }
    if (answer.ok) {
      canvas.width = Math.round(answer.width * scale / 2) * 2; canvas.height = Math.round(answer.height * scale / 2) * 2
      draw = new Draw(canvas, core, { preserveDrawingBuffer: true })
    }
    return answer
  },
  async show(n: number, wait = false) {
    const a = performance.now(), list = Float64Array.from(core.frame(n)), told = performance.now() - a
    const have = new Map<string, Picture>()
    for (const s of Draw.sources(list)) { const p = await picture(answer.files[s.file]!, s.t); if (p) have.set(`${s.file} ${s.t}`, p) }
    const b = performance.now()
    draw.draw(list, (file, t) => have.get(`${file} ${t}`))
    const sent = performance.now() - b
    if (wait) draw.gl.readPixels(0, 0, 1, 1, draw.gl.RGBA, draw.gl.UNSIGNED_BYTE, new Uint8Array(4))
    const done = performance.now() - b
    for (const p of have.values()) if (p.image instanceof VideoFrame) p.image.close()
    const e = draw.gl.getError()
    if (e) throw new Error(`WebGL error ${e}`)
    return { missing: draw.missing.length, entries: list.length, told, sent, done }
  },
  make: async (module: WebAssembly.Module) => new Core(await WebAssembly.instantiate(module, {})),
  /** What the browser thinks of a file's colours: what the file says, and what a decoded picture says. */
  async space(name: string) {
    const track = await trackOf(name)
    const s = (await new VideoSampleSink(track).getSample(await track.getFirstTimestamp()))!, v = s.toVideoFrame()
    const r = { file: await track.getColorSpace(), picture: v.colorSpace.toJSON(), format: v.format, turn: track.rotation }
    v.close(); s.close()
    return r
  },
  png: () => canvas.toDataURL("image/png"),
  bring, step,
  sum: async (path: string) => sumOf(new File([(await bytes(path))! as BlobPart], path)),
  get core() { return core },
  get draw() { return draw },
  get answer() { return answer },
}
export type Page = typeof page
Object.assign(globalThis, { page })

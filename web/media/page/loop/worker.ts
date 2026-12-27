// The test page's own way of playing and exporting a timeline, to measure the parts on a real device without the whole app. web/app has the one that
// ships. Two of these workers run: one has the canvas, the pictures and the export, the other one only sound.

import { Effect, Exit, Scope } from "effect"
import { type Answer, Core, type Facts as CoreFacts, type Play } from "../../../core/core.ts"
import { fail, MediaError, type Reason } from "../../src/errors.ts"
import { Footage, type Material } from "./footage.ts"
import { type Heard, listen } from "../../src/heard.ts"
import { Mix } from "./mix.ts"
import type { Disk } from "../../src/mp4.ts"
import { Previews } from "../../src/previews.ts"
import { adopt } from "../../src/reader.ts"
import { type Clock, Show } from "./show.ts"
import { AHEAD, open, type Source } from "../../src/source.ts"
import { type Film, type Options, type Progress, write } from "../../src/write.ts"

export interface Known { readonly facts: CoreFacts; /** A video whose jumps are slow in this browser, because it can't start at the file's keyframes. */ readonly slow: boolean; readonly bytes: number }
export interface Exported extends Progress { readonly name: string; readonly seconds: number; readonly resumedAt: number; readonly copied: number; readonly hardware: string }
type Say = (x: unknown, move?: Transferable[]) => void

const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)

/** Files by the name the timeline has for them. */
interface Thing { readonly scope: Scope.Closeable; readonly file: File; readonly facts: CoreFacts | undefined; readonly material: Material | undefined; readonly heard: Heard | undefined; previews: Promise<Previews> | undefined }
export const things = new Map<string, Thing>()
const material = (name: string) => things.get(name)?.material
const heard = (name: string) => { const h = things.get(name)?.heard; if (!h) throw fail("unreadable", `${name} has no sound`); return h }

const photo = async (file: File): Promise<Material | undefined> => {
  try { return { photo: await createImageBitmap(file, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" }) } } catch { return undefined }
}
const forCore = (s: Source): CoreFacts => {
  const f = s.facts, a = f.sound
  return { kind: "video", width: f.width, height: f.height, rotation: f.rotation, codec: f.codec, hdr: f.hdr, seconds: f.length, fps: f.fps, sound: a && { codec: a.codec, channels: a.channels, rate: a.rate, seconds: a.length } }
}
const shut = async (name: string) => {
  const t = things.get(name)
  if (!t) return
  things.delete(name)
  show?.footage.close(name); asks.close(name);
  (await t.previews?.catch(() => undefined))?.close()
  if (t.material && "photo" in t.material) t.material.photo.close()
  await Effect.runPromise(Scope.close(t.scope, Exit.void))
}

const openFile = async ({ name, file }: { name: string; file: File }): Promise<Known> => {
  await shut(name)
  const scope = Effect.runSync(Scope.make()), run = <A>(e: Effect.Effect<A, MediaError, Scope.Scope>) => Effect.runPromise(Effect.provideService(e, Scope.Scope, scope))
  const put = (t: Omit<Thing, "scope" | "file" | "previews">) => { things.set(name, { ...t, scope, file, previews: undefined }); if (t.facts && show) show.core.facts(name, t.facts) }
  if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(file.name)) {
    const m = await photo(file)
    if (!m || !("photo" in m)) throw fail("unreadable", "This picture can't be read")
    const facts: CoreFacts = { kind: "picture", width: m.photo.width, height: m.photo.height, codec: file.type.replace("image/", "") }
    put({ facts, material: m, heard: undefined })
    return { facts, slow: false, bytes: file.size }
  }
  const s = await run(open(file)).catch((e: unknown) => { if (e instanceof MediaError && e.reason === "no picture track") return undefined; throw e })
  if (s) {
    if (!s.facts.playable) throw fail("codec", `This device can't show videos in this format (${s.facts.codec.split(".")[0]})`)
    const facts = forCore(s)
    put({ facts, material: s, heard: undefined })
    return { facts, slow: !s.facts.startable, bytes: file.size }
  }
  const h = await run(listen(file))
  if (!h.info.playable) throw fail("codec", `This device can't play sound in this format (${h.info.codec})`)
  const facts: CoreFacts = { kind: "sound", sound: { codec: h.info.codec, channels: h.info.channels, rate: h.info.rate, seconds: h.info.length } }
  put({ facts, material: undefined, heard: h })
  return { facts, slow: false, bytes: file.size }
}
/** The sound worker opens every file only for its sound. */
const openSound = async ({ name, file }: { name: string; file: File }) => {
  await shut(name)
  const scope = Effect.runSync(Scope.make())
  const h = await Effect.runPromise(Effect.provideService(listen(file), Scope.Scope, scope)).catch(() => undefined)
  things.set(name, { scope, file, facts: undefined, material: undefined, heard: h, previews: undefined })
}

// ---------------------------------------------------------------- the canvas

export let show: Show | undefined
let wasm: WebAssembly.Module, scale = 1, doc = ""
/** Files the core reads whole, and answers about fonts, for every core that's made here. */
const given = new Map<string, Uint8Array>()
const newCore = async (at: number) => {
  const core = new Core(await WebAssembly.instantiate(wasm, {}), at)
  for (const [name, bytes] of given) core.file(name, bytes)
  for (const [name, t] of things) if (t.facts) core.facts(name, t.facts)
  return core
}
const asks = new Footage(material, 1, 2)

/** One newest wish at a time: a finger moves faster than pictures come. */
const wishes = new Map<string, AbortController>()
const wish = (who: string) => { wishes.get(who)?.abort(); const c = new AbortController(); wishes.set(who, c); return c.signal }

const previewsOf = (name: string) => {
  const t = things.get(name), m = t?.material
  if (!t || !m || "photo" in m) return undefined
  return t.previews ??= Previews.open(m, t.file)
}
const rest = (go: boolean) => { for (const t of things.values()) void t.previews?.then((p) => go ? p.go() : p.pause(), () => {}) }

const at = async ({ t, moving }: { t: number; moving: boolean }) => {
  const s = show!, signal = wish("canvas"), n = s.at(t)
  if (!s.answer || s.playing) return
  rest(false)
  if (moving) {
    // The nearest small pictures stand in at once, with titles and captions as they are.
    const list = s.list(n), needs = s.needs(list), small = new Map()
    await Promise.all(needs.map(async (x) => {
      const m = material(x.file)
      if (m && "photo" in m) return void small.set(x, { image: m.photo, width: m.photo.width, height: m.photo.height, key: `${x.file} photo` })
      const p = await (await previewsOf(x.file)?.catch(() => undefined))?.near(x.t)
      if (p) small.set(x, { image: p.picture, width: p.picture.width, height: p.picture.height, key: `${x.file} small ${p.time}` })
    }))
    if (!signal.aborted && needs.every((x) => small.has(x))) s.paint(list, small)
    for (const p of small.values()) if (!things.has(p.key.slice(0, -6))) p.image.close?.()
  }
  try { await s.exact(n, signal) } finally { if (!signal.aborted) rest(true) }
}

/** Exact pictures of files by themselves, as for both sides of a cut. */
const pictures = async ({ asked, width, who }: { asked: { name: string; t: number }[]; width: number; who: string }, say: Say) => {
  const signal = wish(who)
  const needs = asked.map((a) => ({ file: a.name, t: a.t })), got = await asks.exact(needs, signal)
  const out = await Promise.all(needs.map(async (n) => {
    const p = got.get(n)
    if (!p) return undefined
    const turn = p.turn ?? 0, h = Math.round(width * p.height / p.width), c = new OffscreenCanvas(width, h), g = c.getContext("2d", { alpha: false })!
    g.translate(width / 2, h / 2); g.rotate(turn * Math.PI / 180)
    const [w, k] = turn % 180 ? [h, width] : [width, h]
    g.drawImage(p.image as CanvasImageSource, -w / 2, -k / 2, w, k)
    return c.transferToImageBitmap()
  }))
  say(out, out.filter((x) => x !== undefined))
}

const beat = () => new Promise<void>((r) => typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => r()) : setTimeout(r, 8))
const run = async (_: unknown, say: Say, signal: AbortSignal) => {
  const s = show!
  let told = -1
  while (s.tick()) {
    if (signal.aborted) break
    if (s.frame !== told) { told = s.frame; post({ time: s.frame / s.fps }) }
    const w = s.wrong; if (w) post({ trouble: words(w) })
    await beat()
  }
  const t = s.stop(); rest(true)
  say({ t: Math.min(t, s.frames / s.fps), over: t >= s.frames / s.fps, tally: s.tally })
}

// ---------------------------------------------------------------- sound

let mix: Mix | undefined
const sounds = ({ plays, files, fps }: { plays: Play[]; files: string[]; fps: number }) => { mix = new Mix(plays, fps, (n, from, count, rate, speed) => heard(files[n]!).sound(from, count, rate, speed)) }

// ---------------------------------------------------------------- export

const exportFilm = async (o: { name: string; doc: string; options: Options; copy: boolean }, say: Say, signal: AbortSignal): Promise<Exported> => {
  const canvas = new OffscreenCanvas(16, 16), core = await newCore(1), dir = await navigator.storage.getDirectory()
  const s = new Show(canvas, core, material, 4), handle = async (n: string): Promise<Disk> => (await dir.getFileHandle(n, { create: true })).createSyncAccessHandle()
  let files: { data: Disk; log: Disk } | undefined
  try {
    const a: Answer = s.load(o.doc)
    if (!a.ok) throw fail("encoder", a.errors[0]?.message ?? "The video has a mistake in it")
    canvas.width = a.width & ~1; canvas.height = a.height & ~1
    const m = new Mix(s.sounds(), a.fps, (n, from, count, rate, speed) => Effect.runPromise(ownSound(a.files[n]!)).then((h) => h.sound(from, count, rate, speed)))
    const film: Film = {
      print: `${o.name} ${await sum(o.doc)}`, width: canvas.width, height: canvas.height, fps: a.fps, frames: a.frames,
      picture: async (n, stop) => { await s.exact(n, stop); return adopt(new VideoFrame(canvas, { timestamp: Math.round(n / a.fps * 1e6), duration: Math.round(1e6 / a.fps) })) },
      ...(o.copy ? { original: (n: number) => { const p = s.plain(s.list(n), canvas.width, canvas.height), x = p && material(p.file); return p && x && !("photo" in x) ? { source: x, t: p.t } : undefined } } : {}),
      ...(m.plays.length ? { sound: (first, count, rate) => m.block(first, count, rate) } : {})
    }
    files = { data: await handle(o.name), log: await handle(`${o.name}.log`) }
    const r = await Effect.runPromise(write(film, files.data, files.log, { ...o.options, onProgress: (p) => say({ ...p, frames: a.frames }) }), { signal })
    await dir.removeEntry(`${o.name}.log`).catch(() => {})
    return { ...r, name: o.name, seconds: a.seconds }
  } finally { s.close(); for (const [, h] of own) await Effect.runPromise(Scope.close(h.scope, Exit.void)); own.clear() }
}
const own = new Map<string, { scope: Scope.Closeable; heard: Heard }>()
const ownSound = (name: string) => Effect.promise(async () => {
  let h = own.get(name)
  if (!h) { const scope = Effect.runSync(Scope.make()); h = { scope, heard: await Effect.runPromise(Effect.provideService(listen(things.get(name)!.file), Scope.Scope, scope)) }; own.set(name, h) }
  return h.heard
})
const sum = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("")

// ---------------------------------------------------------------- what the page can ask

const words = (e: unknown): { reason: Reason | "stopped"; message: string } => e instanceof MediaError ? { reason: e.reason, message: e.message } : e instanceof DOMException && e.name === "AbortError" ? { reason: "stopped", message: "Stopped" } : { reason: "decoder", message: e instanceof Error ? e.message : String(e) }

/** The test page adds some of its own. */
export const jobs: Record<string, (args: never, say: Say, signal: AbortSignal) => unknown> = {
  start: async (a: { canvas: OffscreenCanvas; core: string; width: number; height: number }) => {
    wasm = await WebAssembly.compileStreaming(fetch(a.core))
    a.canvas.width = a.width; a.canvas.height = a.height
    show = new Show(a.canvas, await newCore(1), material, 1)
  },
  file: openFile, soundFile: openSound, close: ({ name }: { name: string }) => shut(name),
  give: ({ name, bytes }: { name: string; bytes: Uint8Array }) => { given.set(name, bytes); show?.core.file(name, bytes) },
  /** The canvas keeps the video's shape and draws at that size, so text is sharp and nothing is worked out twice. */
  size: async ({ scale: to }: { scale: number }) => {
    if (!show || to === scale) return
    scale = to
    const { canvas } = show, old = show
    old.stop(); old.footage.close()
    const next = new Show(canvas, await newCore(to), material, 1)
    show = next
    if (doc) load(doc)
  },
  show: ({ text }: { text: string }) => { doc = text; return load(text) },
  at, pictures,
  small: async ({ name, t }: { name: string; t: number }, say: Say) => { const p = await (await previewsOf(name))?.near(t); say(p && { picture: p.picture, time: p.time }, p ? [p.picture] : []) },
  previews: async ({ name }: { name: string }, say: Say) => { const p = await previewsOf(name); if (p) await p.make((made, of) => { if (made % 10 === 0 || made === of) say({ made, of }) }) },
  ready: async ({ from }: { from: number }) => { wish("canvas"); rest(false); return show!.start(from, AHEAD) },
  clock: (c: Clock) => { if (show) show.clock = c },
  run, sounds, soundsOf: () => ({ plays: show!.sounds(), files: show!.answer?.files ?? [], fps: show!.fps }),
  block: async (a: { first: number; count: number; rate: number }, say: Say) => { const b = await mix!.block(a.first, a.count, a.rate); say(b, [b[0].buffer, b[1].buffer]) },
  levels: ({ name }: { name: string }, say: Say, signal: AbortSignal) => heard(name).levels((all, from, to) => say({ from, part: all.slice(from, to) }), signal),
  export: exportFilm
}
const load = (text: string) => {
  const s = show!, a = s.load(text)
  if (a.ok) { const w = Math.round(a.width * scale / 2) * 2, h = Math.round(a.height * scale / 2) * 2; if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h } }
  return a
}

const running = new Map<number, AbortController>()
self.onmessage = async ({ data }: MessageEvent<{ id: number; do: string; args: never }>) => {
  if (data.do === "stop") return running.get(data.args as number)?.abort()
  const stop = new AbortController()
  if (data.id) running.set(data.id, stop)
  // A job that answers through `last` sends things over instead of copying them.
  let last: { x: unknown; move: Transferable[] } | undefined
  const moves = data.do === "pictures" || data.do === "small" || data.do === "block" || data.do === "run"
  const say: Say = (x, move = []) => { if (moves) last = { x, move }; else post({ id: data.id, say: x }, move) }
  try { const r = await jobs[data.do]!(data.args, say, stop.signal); if (data.id) post({ id: data.id, done: last ? last.x : r }, last?.move) }
  catch (e) { if (data.id) post({ id: data.id, error: words(stop.signal.aborted ? new DOMException("Stopped", "AbortError") : e) }) }
  finally { running.delete(data.id) }
}

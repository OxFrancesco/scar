// The worker for pictures: turns the core's draw lists into what's on screen, at a standstill, under a finger, while playing, and for the export.
import { Effect, Exit, Scope } from "effect"
import { CLEAR, Core, type Facts, type Place, SOURCE } from "../../../core/core.ts"
import { Draw, type Picture } from "../../../draw/draw.ts"
import { slowUploads } from "../../../draw/uploads.ts"
import { bareOf } from "../../../draw/effects.ts"
import type { Footage } from "../../../media/src/bytes.ts"
import { fail } from "../../../media/src/errors.ts"
import { type Disk, put as store } from "../../../media/src/mp4.ts"
import { Previews } from "../../../media/src/previews.ts"
import { adopt, drop, Reader } from "../../../media/src/reader.ts"
import { open, type Playing, type Source } from "../../../media/src/source.ts"
import type { Hand } from "../../../media/src/deliver.ts"
import { answer, type Answer, type Codec, type Known, type StageCalls } from "./protocol.ts"
import { Mixer } from "../../../core/mixer.ts"
import { Samples } from "./samples.ts"
import { Scopes } from "./scopes.ts"
import { Mixdown, mixerModule, openSound, type Sound } from "./sounds.ts"

interface Video { readonly kind: "video"; readonly file: Footage; readonly source: Source; readonly scope: Scope.Closeable; previews: Previews | undefined; pair: Partial<Record<"a" | "b", ReturnType<Source["single"]>>>; /** A smaller copy with the same pictures. */ light: Source | undefined }
interface Photo { readonly kind: "picture"; readonly file: Footage; readonly image: ImageBitmap }
type Held = Video | Photo | { readonly kind: "sound"; readonly file: Footage }

/** Counts what happened to a name. A file that takes long to open mustn't replace one that came later, as when another project is opened quickly. */
const opens = new Map<string, number>()
const files = new Map<string, Held>(), facts = new Map<string, Facts | string>(), whole = new Map<string, Uint8Array>()
const modules = new Map<boolean, Promise<WebAssembly.Module>>(), pages = (text: string) => /"type"\s*:\s*"html"/.test(text)
let full = false, canvas: OffscreenCanvas | undefined, core: Core | undefined, draw: Draw | undefined, scale = 0, height = 720, text = ""

/** The small core first. Only a timeline with an html layer needs the full one. */
const compiled = (large: boolean) => { let m = modules.get(large); if (!m) modules.set(large, m = WebAssembly.compileStreaming(fetch(new URL(large ? "core.wasm" : "core-small.wasm", self.location.href)))); return m }
/** `texts` are small files that take the place of those that are open now. */
const coreAt = async (scale: number, words = text, texts: Readonly<Record<string, Uint8Array>> = {}) => {
  const c = new Core(await WebAssembly.instantiate(await compiled(full || pages(words)), {}), scale)
  for (const [n, b] of whole) c.file(n, b)
  for (const [n, b] of Object.entries(texts)) c.file(n, b)
  for (const [n, f] of facts) c.facts(n, f)
  if (words) c.load(words)
  return c
}

// ---- which pictures a frame shows

interface Need { readonly file: number; readonly t: number }
const keyOf = (s: Need) => `${s.file} ${s.t}`
const nameOf = (c: Core, file: number) => c.answer?.files[file] ?? ""
/** What a video is shown from: its smaller copy as soon as there is one. */
const eye = (v: Video) => v.light ?? v.source
/** The copy is gone or broken, such as when somebody emptied its folder. The video takes its place again. */
const dim = (v: Video, copy: Source) => { if (v.light !== copy) return; v.light = undefined; v.pair.a?.close(); v.pair.b?.close(); v.pair = {} }
/** A name for every file that was opened. Its number in the timeline changes when clips do, and the graphics chip mustn't take one file's picture for another's. */
const marks = new WeakMap<Held, number>(); let marked = 0
const markOf = (h: Held) => { let n = marks.get(h); if (n === undefined) marks.set(h, n = ++marked); return n }
/** A small copy stands upright already. Its pictures have the same times as the video's, so their names say which they are. */
const pictureOf = (v: Video, f: VideoFrame | ImageBitmap, from = eye(v)): Picture => ({ image: f, width: from.facts.width, height: from.facts.height, ...(f instanceof VideoFrame ? { turn: from.facts.rotation, key: `${markOf(v)} ${from === v.source ? "" : "light "}${f.timestamp}` } : { key: `small ${Math.random()}` }) })
const photoOf = (p: Photo): Picture => ({ image: p.image, width: p.image.width, height: p.image.height, key: `photo ${markOf(p)}` })

// ---- at a standstill, and under a finger

/** The pictures of the moment that's shown, and what each was read from. */
interface Shot { readonly frame: VideoFrame; readonly from: Source }
const held = new Map<string, Shot>()
/** How long it has to rest before the video itself takes the place of its smaller copy. */
const REST = 350
let stir = () => {}
let want: { t: number; moving: boolean } | undefined, busy = false, playing: Player | undefined, last = 0
const frameAt = (c: Core, t: number) => Math.min(Math.max(0, Math.floor(t * (c.answer?.fps ?? 30) + 1e-4)), Math.max(0, (c.answer?.frames ?? 1) - 1))

let bare = false
const scopes = new Scopes()
/** What every picture on the screen goes through: the scopes take theirs from it. */
const seen = (d: Draw) => (frame: WebGLFramebuffer) => { scopes.read(d.gl, frame, d.canvas.width, d.canvas.height); return false }
const put = (c: Core, d: Draw, n: number, quick?: Map<string, ImageBitmap>, see = seen(d)) => {
  d.draw(bare ? bareOf(c.frame(n)) : c.frame(n), (file, t) => {
    const h = files.get(nameOf(c, file)), k = `${file} ${t}`
    if (h?.kind === "picture") return photoOf(h)
    if (h?.kind !== "video") return undefined
    const s = held.get(k), q = quick?.get(k)
    return s ? pictureOf(h, s.frame, s.from) : q && pictureOf(h, q)
  }, see)
}
const run = async () => {
  if (busy) return
  busy = true
  try {
    while (want && core && draw && !playing) {
      const w = want, c = core, d = draw, n = frameAt(c, w.t); want = undefined; last = w.t
      if (!c.answer?.ok) break
      const need = Draw.sources(c.frame(n)), gone = need.map((s) => nameOf(c, s.file)).filter((x) => !files.has(x)), missing = need.filter((s) => !held.has(keyOf(s)) && files.get(nameOf(c, s.file))?.kind === "video")
      if (gone.length) tell({ missing: [...new Set(gone)] })
      // A small copy is there as soon as its preview would be.
      if (w.moving && missing.some((s) => !(files.get(nameOf(c, s.file)) as Video).light)) {
        const quick = new Map<string, ImageBitmap>()
        for (const s of missing) { const v = files.get(nameOf(c, s.file)) as Video, p = await near(v, s.t); if (p) quick.set(keyOf(s), p.picture) }
        if (c === core) put(c, d, n, quick)
        for (const b of quick.values()) b.close()
      }
      if (w.moving && want) continue
      // The exact ones. A finger that has gone far away in the meantime stops them.
      const stop = new AbortController(), watch = setInterval(() => { if (want && Math.abs(want.t - w.t) > 1) stop.abort() }, 20)
      const read = async (s: Need) => {
        const v = files.get(nameOf(c, s.file)); if (v?.kind !== "video") return
        const of = (from: Source) => Effect.runPromise(from.picture(s.t), { signal: stop.signal }).then((frame) => ({ frame, from })), first = eye(v)
        const { frame, from } = await of(first).catch((e) => { if (first === v.source || stop.signal.aborted) throw e; dim(v, first); return of(v.source) }), old = held.get(keyOf(s)); if (old) drop(old.frame); held.set(keyOf(s), { frame, from })
      }
      // Videos have a decoder each, so they're read side by side. All have to be over before the next moment, also when one fails.
      try { for (const r of await Promise.allSettled(missing.map(read))) if (r.status === "rejected") throw r.reason }
      catch (e) { if (!stop.signal.aborted) tell({ trouble: e instanceof Error ? e.message : String(e) }) } finally { clearInterval(watch) }
      if (c === core && !playing) { put(c, d, n); scopes.then(() => { if (!want && !playing && c === core && scopes.late) put(c, d, frameAt(c, last)) }) }
      const keep = new Set(need.map(keyOf)); for (const [k, s] of held) if (!keep.has(k)) { drop(s.frame); held.delete(k) }
      if (!w.moving) await sharpen(c, d, n, need)
    }
  } finally { busy = false }
}
/** Once it rests, the video's own pictures come in for those of its smaller copy, so what stands still is what an export has. */
const sharpen = async (c: Core, d: Draw, n: number, need: ReadonlyArray<Need>) => {
  const small = need.filter((s) => { const v = files.get(nameOf(c, s.file)), h = held.get(keyOf(s)); return v?.kind === "video" && v.source.facts.playable && h && h.from !== v.source })
  const stop = new AbortController(), off = () => want !== undefined || !!playing || c !== core
  if (!small.length || off()) return
  await new Promise<void>((done) => { const t = setTimeout(done, REST); stir = () => { clearTimeout(t); stop.abort(); done() } })
  try {
    for (const s of small) {
      if (off()) return
      const v = files.get(nameOf(c, s.file)); if (v?.kind !== "video") return
      const frame = await Effect.runPromise(v.source.picture(s.t), { signal: stop.signal }), k = keyOf(s), old = held.get(k)
      if (!old) { drop(frame); return }
      drop(old.frame); held.set(k, { frame, from: v.source })
    }
    if (!off()) put(c, d, n)
  } catch { /* It moved on, or the video itself can't be read here. The copy stays. */ } finally { stir = () => {} }
}
const show = (t: number, moving: boolean) => { want = { t, moving }; stir(); void run() }
/** Samples for the panels, made when nothing else is asked for. */
const samples = new Samples({
  files: () => ({ whole, facts }), busy: () => busy || !!playing || !!want,
  picture: async (name, t) => { const h = files.get(name), p = h?.kind === "video" ? await near(h, t) : undefined; return h?.kind === "picture" ? { ...photoOf(h), key: `photo ${name}` } : h?.kind === "video" && p ? { ...pictureOf(h, p.picture), key: `${name} ${p.time}`, close: () => p.picture.close() } : undefined },
})
/** After the timeline or the files changed, the same moment may look different. */
const again = () => { for (const s of held.values()) drop(s.frame); held.clear(); if (!playing) show(want?.t ?? last, false) }

const near = async (v: Video, t: number) => {
  const p = v.previews; if (!p) return undefined
  const got = await p.near(t).catch(() => undefined)
  if (got && Math.abs(got.time - t) < 3) return got
  await p.grab(t).catch(() => undefined)
  got?.picture.close()
  return p.near(t).catch(() => undefined)
}

// ---- playing

/** One stretch of one file: a piece of a clip, or a video that lies over it. */
interface Lane { readonly id: string; readonly file: string; readonly from: number; readonly start: number; readonly end: number; readonly rate: number; /** When the file's last picture starts. That one stays when a layer is longer than its file. */ readonly last: number; readonly playing: Playing; /** What it reads. */ readonly eye: Source; /** What `shown` was read from, which is something else for a moment when the copy went away. */ seen: Source; /** Whether its first picture came. */ began: boolean; shown: VideoFrame | undefined; next: VideoFrame | undefined; /** The last picture that went to the graphics chip ahead of time. */ sent: number; failed: boolean }
type Stretch = Omit<Lane, "playing" | "eye" | "seen" | "began" | "shown" | "next" | "sent" | "failed">
/** Seconds before it's needed that the next decoder starts. A jump to the last picture of a long group takes the longest. */
const READY = 3

/** Every stretch of footage in the order of the video. */
const stretches = (c: Core, words = text): ReadonlyArray<Stretch> => {
  const doc = JSON.parse(words) as { clips: Array<Record<string, unknown>>; layers?: Array<Record<string, unknown>> }, places = c.places(), all: Stretch[] = []
  const put = (p: Place, id: string, item: Record<string, unknown> | undefined) => { const src = item?.src, f = typeof src === "string" ? files.get(src) : undefined; if (typeof src === "string" && !item?.off && f?.kind === "video" && (id[0] === "c" || item?.type === "video")) all.push({ id, file: src, start: p.start, end: p.end, from: p.from, last: f.source.facts.last, /* One that's frozen stays at one picture. */ rate: p.end > p.start ? Math.max(0, p.to - p.from) / (p.end - p.start) : 1 }) }
  places.clips.forEach((p, i) => put(p, `c${i}`, doc.clips[p.item])); places.layers.forEach((p, i) => put(p, `l${i}`, doc.layers?.[p.item]))
  return all.sort((a, b) => a.start - b.start)
}
/** The stretch that shows a file's second `t` on this frame, `most` seconds away from where it should be. */
const laneFor = <L extends Stretch>(all: Iterable<L>, file: string, t: number, now: number, most = 0.2) => { let best: L | undefined, off = Infinity; for (const l of all) { if (l.file !== file || now < l.start - 0.1 || now > l.end + 1.1) continue; const d = Math.abs(Math.min(l.from + (now - l.start) * l.rate, l.last) - Math.min(t, l.last)); if (d < off) { off = d; best = l } } return off < most ? best : undefined }

class Player {
  shown = 0; late = 0
  private readonly lanes = new Map<string, Lane>(); private readonly all: ReadonlyArray<Stretch>
  private clock: { audible: number; now: number } | undefined; private n = -1; private stopped = false
  constructor(private readonly core: Core, /** Another one after the graphics chip was reset. */ public draw: Draw, private readonly from: number) { this.all = stretches(core) }
  private lane(s: Stretch, t: number) {
    const v = files.get(s.file); if (v?.kind !== "video") return undefined
    const e = eye(v), l: Lane = { ...s, playing: e.play(Math.max(0, t)), eye: e, seen: e, began: false, shown: undefined, next: undefined, sent: -1, failed: false }; this.lanes.set(s.id, l)
    return l
  }
  /** Goes on with the video itself where its copy can't be read any more. */
  private async instead(l: Lane) {
    const v = files.get(l.file); if (this.stopped || v?.kind !== "video" || l.eye === v.source || this.lanes.get(l.id) !== l) return false
    // The last picture stays until the video's own is there.
    const { shown, seen } = l; l.shown = undefined; dim(v, l.eye); this.end(l)
    const next = this.lane(l, l.from + Math.max(0, this.now() - l.start) * l.rate); if (!next) { drop(shown); return true }
    next.shown = shown; next.seen = seen; await this.start(next)
    return true
  }
  private async start(l: Lane): Promise<void> { try { const f = await l.playing.first(); if (this.lanes.get(l.id) === l) { drop(l.shown); l.shown = f; l.seen = l.eye; l.began = true } else drop(f) } catch (e) { if (await this.instead(l)) return; l.failed = true; if (!this.stopped) tell({ trouble: e instanceof Error ? e.message : String(e) }) } }
  private end(l: Lane) { this.lanes.delete(l.id); drop(l.shown); drop(l.next); l.playing.close() }
  /** Decodes the first pictures. Sound starts after this. */
  async ready() { const now = this.from; await Promise.all(this.all.filter((s) => now >= s.start && now < s.end).map((s) => { const l = this.lane(s, s.from + (now - s.start) * s.rate); return l && this.start(l) })) }
  set at(c: { audible: number; now: number }) { const first = !this.clock; this.clock = c; if (first) this.tick() }
  now() { return this.clock ? Math.max(this.from, this.clock.audible + (performance.timeOrigin + performance.now() - this.clock.now) / 1000) : this.from }
  private tick = () => {
    if (this.stopped) return
    requestAnimationFrame(this.tick)
    const c = this.core, now = this.now(), fps = c.answer!.fps, n = Math.floor(now * fps + 1e-4)
    for (const l of [...this.lanes.values()]) if (now > l.end + 1) this.end(l); else if (l.shown && l.playing.failed()) void this.instead(l)
    for (const s of this.all) { if (s.start > now + READY) break; if (s.end > now && !this.lanes.has(s.id)) { const l = this.lane(s, s.from + Math.max(0, now - s.start) * s.rate); if (l) void this.start(l) } }
    if (n === this.n) return this.ahead(now)
    if (n >= c.answer!.frames) return
    this.n = n
    const list = Float64Array.from(c.frame(n)); let late = false
    for (const s of Draw.sources(list)) {
      const l = laneFor(this.lanes.values(), nameOf(c, s.file), s.t, now); if (!l) continue
      const us = s.t * 1e6 + 100
      while (l.shown && l.began && (l.next ??= l.playing.take(us / 1e6)) && l.next.timestamp <= us) { drop(l.shown); l.shown = l.next; l.next = undefined }
      if (!l.shown || !l.playing.ended() && us - l.shown.timestamp - (l.shown.duration ?? 33e3) > 2000) late = true
    }
    if (late) this.late++
    // The graphics chip is still at an earlier frame. The decoders went on, so the next one is on time.
    if (this.draw.behind) return void this.late++
    this.draw.draw(list, (file, t) => { const h = files.get(nameOf(c, file)); if (h?.kind === "picture") return photoOf(h); const l = laneFor(this.lanes.values(), nameOf(c, file), t, now); return h?.kind === "video" && l?.shown ? pictureOf(h, l.shown, l.seen) : undefined }, seen(this.draw))
    this.shown++; this.ahead(now)
  }
  /** Sends the pictures that come next to the graphics chip, while there's nothing to draw. Then a picture is there when its moment comes, and a slow one
   *  has the time of the one before too. */
  private ahead(now: number) {
    if (this.draw.behind) return
    for (const l of this.lanes.values()) {
      if (!l.shown || !l.began) continue
      // A clip that starts soon shows its first picture.
      const f = now < l.start ? l.shown : l.next ??= l.playing.take(l.from + (now - l.start) * l.rate), h = files.get(l.file), i = this.core.answer!.files.indexOf(l.file)
      if (!f || l.sent === f.timestamp || h?.kind !== "video" || i < 0) continue
      l.sent = f.timestamp; this.draw.ahead(i, pictureOf(h, f, l.eye)); return
    }
  }
  stop() { this.stopped = true; last = Math.min(this.now(), core?.answer?.seconds ?? 0); for (const l of [...this.lanes.values()]) this.end(l); return { shown: this.shown, late: this.late } }
}

// ---- the export

/** The file and second a frame shows when it's one whole picture and nothing else, so the file's own can take its place. */
const plain = (list: Float64Array, width: number, height: number): Need | undefined => {
  let found: Need | undefined
  for (let i = 0; i < list.length; i += 2 + list[i + 1]!) {
    if (list[i] === CLEAR && !found) continue
    if (list[i] !== SOURCE || found) return undefined
    const at = (k: number) => list[i + 2 + k]!
    if (Math.abs(at(2)) > 0.01 || Math.abs(at(3)) > 0.01 || Math.abs(at(4) - width) > 0.01 || Math.abs(at(5) - height) > 0.01) return undefined
    if (at(10) >= 0 && (at(8) > 0 || at(9) > 0 || at(8) + at(10) < width || at(9) + at(11) < height)) return undefined
    if (at(6) < 1 || at(7) !== 0 || [1, 0, 0, 0, 1, 0, 0, 0, 1].some((m, k) => at(12 + k) !== m) || at(21) !== 0 || at(23) !== 0 || at(24) !== 0 || at(25) !== 0) return undefined
    found = { file: at(0), t: at(1) }
  }
  return found
}
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true })
const EVEN = (x: number) => Math.round(x / 2) * 2

/** The timeline at another frame rate. Every time in it is in seconds, so nothing else has to change. */
const paced = (text: string, fps: number | undefined) => { if (!fps) return text; const d = JSON.parse(text) as Record<string, unknown>; return d.fps === fps ? text : JSON.stringify({ ...d, fps }) }
/** A decoded picture as its planes. */
const planesOf = async (f: VideoFrame): Promise<Picture["image"]> => { const data = new Uint8Array(f.allocationSize()), l = await f.copyTo(data), format = f.format as "I420" | "NV12"; return { format, data, offsets: l.map((p) => p.offset), strides: l.map((p) => p.stride), matrix: f.colorSpace.matrix, fullRange: f.colorSpace.fullRange } }
/** A film that's drawn for an export, by itself: nothing here touches what's on the screen. Its own frame `base` is the first of the export. */
const reelOf = async (text: string, texts: Readonly<Record<string, Uint8Array>> | undefined, height: number, fps: number | undefined, first: number) => {
  const words = paced(text, fps), one = await coreAt(1, words, texts), k = one.answer?.ok ? height / one.answer.height : 1, why = one.answer?.ok ? "" : one.load(words).errors.map((e) => e.message).join(" "), mine = k === 1 ? one : await coreAt(k, words, texts), a = mine.answer; if (!a?.ok) throw fail("unreadable", `This video can't be put together. ${why}`)
  // At the very end there's no picture any more, so it's the last one.
  const base = Math.min(first, Math.max(0, a.frames - 1)), width = EVEN(a.width * k), tall = EVEN(a.height * k), sheet = new OffscreenCanvas(width, tall), readers = new Map<string, Reader>(), all = stretches(mine, words); let pen: Draw | undefined, slow: boolean | undefined, straight: { source: Source; reader: Reader } | undefined
  const stamp = (n: number) => ({ timestamp: Math.round(n / a.fps * 1e6), duration: Math.round(1e6 / a.fps) }), original = (n: number) => { const p = plain(mine.frame(n + base), width, tall), v = p && files.get(nameOf(mine, p.file)); return v?.kind === "video" ? { source: v.source, t: p!.t } : undefined }
  /** A chip that was reset draws nothing and says nothing, and the picture is only black. */
  const sure = () => { if (pen?.gl.isContextLost()) throw fail("graphics", "The graphics chip was reset") }
  const paint = async (n: number, stop: AbortSignal) => {
    try { pen ??= new Draw(sheet, mine) } catch (e) { throw fail("graphics", e instanceof Error ? e.message : String(e)) } const at = n + base, list = Float64Array.from(mine.frame(at)), now = at / a.fps, got = new Map<string, VideoFrame>(), flat = new Map<string, Picture["image"]>()
    for (const [id, x] of readers) { const s = all.find((s) => s.id === id); if (s && now > s.end + 1) { x.close(); readers.delete(id) } }
    try {
      for (const s of Draw.sources(list)) {
        const name = nameOf(mine, s.file), v = files.get(name); if (v?.kind !== "video") continue
        const id = laneFor(all, name, s.t, now, Infinity)?.id ?? `file ${name}`, x = readers.get(id) ?? v.source.reader(6); readers.set(id, x); const f = await x.at(s.t, stop); got.set(keyOf(s), f)
        if ((f.format === "I420" || f.format === "NV12") && (slow ??= softly() && slowUploads(pen.gl, f))) flat.set(keyOf(s), await planesOf(f))
      }
      pen.draw(mine.frame(at), (file, t) => { const h = files.get(nameOf(mine, file)), f = got.get(`${file} ${t}`); return h?.kind === "picture" ? photoOf(h) : h?.kind === "video" && f ? { ...pictureOf(h, f, h.source), ...(flat.has(`${file} ${t}`) ? { image: flat.get(`${file} ${t}`)! } : {}) } : undefined })
      sure()
    } finally { for (const f of got.values()) drop(f) }
  }
  return {
    a, base, width, tall, sheet, paint, sure, original, core: mine,
    /** Picture `n` of the export. One that shows a file as it is goes to the encoder without being drawn. */
    picture: async (n: number, stop: AbortSignal) => {
      const x = original(n)
      if (x && x.source.original && x.source.facts.width === width && x.source.facts.height === tall) {
        if (straight?.source !== x.source) { straight?.reader.close(); straight = { source: x.source, reader: x.source.reader(6) } }
        const f = await straight.reader.at(x.t, stop); try { return adopt(new VideoFrame(f, stamp(n))) } finally { drop(f) }
      }
      await paint(n, stop); const f = adopt(new VideoFrame(sheet, stamp(n))); try { sure() } catch (e) { drop(f); throw e } return f
    },
    close: () => { for (const x of readers.values()) x.close(); straight?.reader.close(); pen?.close() },
  }
}
/** Somebody who draws and encodes stretches of an export: another one of this worker. It can be sent away before it has opened everything. */
const helper = (texts: Readonly<Record<string, Uint8Array>> = {}) => {
  const w = new Worker(self.location.href, { type: "module" }), waiting = new Map<number, { done: (x: unknown) => void; failed: (e: unknown) => void; say?: ((x: never) => void) | undefined }>(); let ids = 0
  w.onmessage = ({ data }: MessageEvent<Answer>) => { if ("event" in data) return; const q = waiting.get(data.id); if (!q) return; if ("say" in data) return q.say?.(data.say as never); waiting.delete(data.id); if ("error" in data) q.failed(fail(data.error.reason as "encoder", data.error.message)); else q.done(data.done) }
  w.onerror = (e) => { e.preventDefault(); for (const q of waiting.values()) q.failed(fail("encoder", e.message || "A part of the export stopped")); waiting.clear() }
  const ask = <K extends keyof StageCalls & string>(what: K, args: StageCalls[K]["args"], signal?: AbortSignal, say?: (x: never) => void) => new Promise<StageCalls[K]["done"]>((done, failed) => {
    // One that's stopped isn't waited for: it ends with the export.
    const id = ++ids, stopped = () => { waiting.delete(id); w.postMessage({ cancel: id }); failed(new DOMException("Stopped", "AbortError")) }; if (signal?.aborted) return stopped()
    waiting.set(id, { done: done as (x: unknown) => void, failed, say }); signal?.addEventListener("abort", stopped, { once: true }); w.postMessage({ id, do: what, args })
  })
  for (const [name, bytes] of [...whole, ...Object.entries(texts)]) void ask("give", { name, bytes }); for (const [name, f] of facts) if (!["video", "picture"].includes(files.get(name)?.kind ?? "")) void ask("facts", { name, facts: f })
  const ready = Promise.all([...files].filter(([, h]) => h.kind !== "sound").map(async ([name, h]) => { await ask("add", { name, file: h.file, alone: true }); const f = facts.get(name); if (f) await ask("facts", { name, facts: f }) }))
  ready.catch(() => {})
  return { ask, end: () => w.terminate(), /** Once it has all files, or as soon as `stop` says so. */ ready: (stop: AbortSignal) => new Promise<void>((done, failed) => { const off = () => failed(new DOMException("Stopped", "AbortError")); if (stop.aborted) return off(); stop.addEventListener("abort", off, { once: true }); ready.then(() => done(), failed) }) }
}
/** Whether there's no graphics chip, and the processor draws. */
let software: boolean | undefined
const softly = () => { if (software === undefined) { const g = new OffscreenCanvas(1, 1).getContext("webgl2"), i = g?.getExtension("WEBGL_debug_renderer_info"); software = !g || /swiftshader|llvmpipe|software|basic render/i.test(String(g.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : g.RENDERER))); g?.getExtension("WEBGL_lose_context")?.loseContext() } return software }
/** How many can work at once. A video chip is busy with two, and otherwise there are the processor's cores, as far as memory goes. */
const lanesFor = (config: VideoEncoderConfig) => { const cores = navigator.hardwareConcurrency || 4, memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8, large = config.width * config.height > 4e6; if (/Android|iPhone|iPad/.test(navigator.userAgent)) return 1; const most = config.hardwareAcceleration === "prefer-hardware" ? 2 : large ? 4 : 6; return Math.max(1, Math.min(most, Math.floor(cores / 2), Math.floor(memory / (large ? 2 : 1)))) }

const exportOnce: (a: StageCalls["export"]["args"], signal: AbortSignal, say: (p: StageCalls["export"]["say"]) => void) => Promise<StageCalls["export"]["done"]> = async (o, signal, say) => {
  // Only an export needs the writer and its encoder for sound.
  const [{ deliver, deliverSound, Hand: Encoding }, { pictureSettings }] = await Promise.all([import("../../../media/src/deliver.ts"), import("../../../media/src/write.ts")])
  signal.throwIfAborted(); const kind = o.kind ?? "mp4", words = o.text, film = await reelOf(words, o.texts, o.height, o.fps, o.from ?? 0), { a, base, width, tall } = film, frames = Math.max(1, Math.min(a.frames, o.to ?? a.frames) - base), seconds = frames / a.fps, sounds = new Map<string, Sound>(), helpers: Array<ReturnType<typeof helper>> = []
  const dir = await folder(), disk = async (n: string): Promise<Disk> => (await dir.getFileHandle(n, { create: true })).createSyncAccessHandle(), began = performance.now(); let first = -1, data: Disk | undefined, log: Disk | undefined, handed = false, alone: Hand | undefined
  const tell = (part: number, bytes: number) => { if (first < 0) first = part; say({ part, bytes, speed: (part - first) * seconds / Math.max(0.001, (performance.now() - began) / 1000) }) }
  for (const v of files.values()) if (v.kind === "video") v.previews?.pause()
  try {
    signal.throwIfAborted()
    const lost = a.files.filter((f) => !files.has(f) && !whole.has(f)); if (lost.length) throw fail("unreadable", `${lost.join(", ")} isn't here`)
    if (kind === "png" || kind === "jpg" || kind === "webp") {
      await film.paint(0, signal); const b = await film.sheet.convertToBlob({ type: `image/${kind === "jpg" ? "jpeg" : kind}`, quality: 0.95 }); film.sure(); signal.throwIfAborted(); data = await disk(o.name); data.truncate(0); store(data, new Uint8Array(await b.arrayBuffer()), 0); data.flush()
      return { name: o.name, bytes: b.size, seconds: 0, copied: 0, frames: 1 }
    }
    const plays = o.muted ? [] : film.core.sounds(); for (const p of plays) { signal.throwIfAborted(); const n = a.files[p.file]!; if (!sounds.has(n)) sounds.set(n, await openSound(files.get(n)!.file)) }
    // The mixing desk starts a little before the part that's exported, so its compressors are where they would be.
    const mixed = plays.length ? new Mixdown(new Mixer(await mixerModule()), plays, film.core.desk().numbers, a.fps, (f) => sounds.get(a.files[f]!)) : undefined
    const sound = async (from: number, count: number, rate: number): Promise<[Float32Array, Float32Array]> => { if (!mixed) return [new Float32Array(count), new Float32Array(count)]; const m = await mixed.block(Math.round(base / a.fps * rate) + from, count, rate); return [m.left, m.right] }
    if (kind === "wav" || kind === "m4a" || kind === "ogg" || kind === "flac") { data = await disk(o.name); handed = true; const r = await Effect.runPromise(deliverSound(kind, seconds, o.soundBits ?? 192000, sound, data, tell), { signal }); return { name: o.name, bytes: r.bytes, seconds, copied: 0, frames: 0 } }
    const codec = o.codec ?? (kind === "webm" ? "vp9" : "avc"), bitrate = o.bitrate ?? Math.round(width * tall * a.fps * 0.08), config = await pictureSettings(codec, width, tall, a.fps, bitrate); if (!config) throw fail("size", `This browser can't write ${codec} at ${width} by ${tall}`)
    // Where the processor draws, everybody waits for the same one, so several only help when most pictures aren't drawn.
    const some = Array.from({ length: 24 }, (_, i) => film.original(Math.floor(i * frames / 24))).filter((x) => x?.source.original).length, lanes = Math.max(1, Math.min(o.lanes ?? (softly() && some < 20 ? 1 : lanesFor(config)), Math.ceil(frames / (a.fps * 2))))
    signal.throwIfAborted(); data = await disk(o.name); if (kind === "mp4") log = await disk(`${o.name}.log`); handed = true
    const r = await Effect.runPromise(deliver({
      print: `${o.print} ${kind} ${codec} ${bitrate} ${a.fps} ${base} ${frames} ${o.muted ? "" : o.soundBits ?? 192000}`, container: kind, codec, width, height: tall, fps: a.fps, frames, lanes, soundBits: o.soundBits ?? 192000,
      // One alone works right here, where the film is open already.
      make: async (lane, from, count, on, stop) => { if (lanes === 1) return (alone ??= new Encoding(config)).run(from, count, a.fps, film.picture, on, stop); const h = helpers[lane] ??= helper(o.texts); await h.ready(stop); await h.ask("make", { text: words, height: o.height, fps: o.fps, base, config, first: from, count }, stop, on as (x: never) => void) },
      ...(codec === "avc" ? { original: film.original } : {}), ...(plays.length ? { sound } : {}),
    }, data, log, tell), { signal })
    if (kind === "mp4") await dir.removeEntry(`${o.name}.log`).catch(() => {})
    return { name: o.name, bytes: r.bytes, seconds, copied: r.copied, frames }
  } finally {
    if (!handed) { try { data?.close() } catch {} try { log?.close() } catch {} }
    alone?.close(); for (const h of helpers) h?.end(); for (const s of sounds.values()) s?.close()
    film.close(); for (const v of files.values()) if (v.kind === "video") v.previews?.go()
  }
}
/** What's over a moment later. A graphics chip that was reset is there again. And now and then Chrome refuses a write for want of space while it says itself that there's plenty. */
const passes = async (e: unknown) => { const why = (e as { reason?: unknown } | undefined)?.reason; if (why === "graphics") return true; if (why !== "disk full") return false; const { quota = 0, usage = 0 } = await navigator.storage.estimate(); return quota - usage > 1e9 }
/** An MP4 goes on from its last whole piece then, and anything else starts over. */
const exportTo: typeof exportOnce = async (o, signal, say) => { for (let again = 0;; again++) try { return await exportOnce(o, signal, say) } catch (e) { if (again === 2 || signal.aborted || !await passes(e)) throw e; console.warn(`The export goes on after: ${(e as Error).message}`); await new Promise((r) => setTimeout(r, 500 + again * 1500)); signal.throwIfAborted() } }
/** The film a helper is at work on, and its encoder. */
let helping: { key: string; film: Awaited<ReturnType<typeof reelOf>>; hand: Hand } | undefined

// ---- answers

let exporting: Promise<unknown> = Promise.resolve()

/** What somebody looks at in place of the finished picture. */
let viewed: StageCalls["view"]["args"] = { plain: false, mask: null }
const look = () => { const m = viewed.mask; if (draw) draw.grades.view = { plain: viewed.plain, node: m?.node ?? -1, how: m?.how ?? "grey" }; core?.peek(m?.who ?? 0, m?.node ?? 0, m ? "node" : undefined) }
const read = (gl: WebGL2RenderingContext, frame: WebGLFramebuffer, x: number, y: number, w: number, h: number) => { const b = new Uint8ClampedArray(w * h * 4); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frame); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b }
/** A finished picture as a bitmap, `width` pixels wide or as large as it is. */
const shrunk = (d: Draw, frame: WebGLFramebuffer, width: number) => { const w = d.canvas.width, h = d.canvas.height, k = Math.min(1, width / w); return createImageBitmap(new ImageData(read(d.gl, frame, 0, 0, w, h), w, h), k < 1 ? { resizeWidth: Math.max(1, Math.round(w * k)), resizeHeight: Math.max(1, Math.round(h * k)), resizeQuality: "medium" } : {}) }
/** A second core with a canvas of its own, for pictures of a timeline that isn't the open one. */
let another: { readonly core: Core; readonly draw: Draw } | undefined, anotherScale = 0
const otherWith = async (doc: string, like: Core) => {
  if (!another || anotherScale !== scale || another.draw.gl.isContextLost()) { another?.draw.close(); const c = await coreAt(scale); another = { core: c, draw: new Draw(new OffscreenCanvas(16, 16), c) }; anotherScale = scale }
  for (const [n, b] of whole) another.core.file(n, b)
  for (const [n, f] of facts) another.core.facts(n, f)
  return another.core.load(doc).ok && like.answer ? another.core : undefined
}

let drawing: Promise<unknown> = Promise.resolve()
/** One at a time: they share the second core. */
const stillOf = async ({ t, width, quick, with: other }: StageCalls["still"]["args"]): Promise<ImageBitmap | null> => {
  await settle(); const c = core, d = draw; if (!c?.answer?.ok || !d || playing) return null
  let o: Promise<ImageBitmap> | undefined; const own = other ? await otherWith(other, c) : c; if (!own) return null
  const n = frameAt(own, t), small = new Map<string, ImageBitmap>(), exact: Shot[] = [], names = new Map<string, Shot>()
  try {
    for (const s of Draw.sources(own.frame(n))) {
      const v = files.get(nameOf(own, s.file)); if (v?.kind !== "video" || held.has(keyOf(s))) continue
      const p = quick ? await near(v, s.t) : undefined; if (p) { small.set(keyOf(s), p.picture); continue }
      const frame = await Effect.runPromise(eye(v).picture(s.t)).catch(() => undefined); if (frame) { const x = { frame, from: eye(v) }; exact.push(x); names.set(keyOf(s), x) }
    }
    if (playing || draw !== d) return null
    // Another timeline may name its files in another order, so its tables have to come from its own core.
    const pen = own === c ? d : another!.draw
    if (own !== c) { pen.canvas.width = d.canvas.width; pen.canvas.height = d.canvas.height }
    pen.grades.view = { plain: false, node: -1, how: "grey" }; own.peek(0, 0)
    pen.draw(own.frame(n), (file, at) => { const h = files.get(nameOf(own, file)), k = `${file} ${at}`, s = names.get(k) ?? held.get(k), q = small.get(k); return h?.kind === "picture" ? photoOf(h) : h?.kind !== "video" ? undefined : s ? pictureOf(h, s.frame, s.from) : q && pictureOf(h, q) }, (frame) => { o = shrunk(pen, frame, width); return true })
    return await o ?? null
  } finally { look(); for (const b of small.values()) b.close(); for (const s of exact) drop(s.frame) }
}

const fit = async () => {
  if (!canvas || !core?.answer) return
  // Whole steps, so that a window being pulled larger doesn't start the core again at every pixel.
  const a = core.answer, need = Math.min(1, height / a.height), step = [0.125, 0.25, 0.375, 0.5, 0.75, 1].find((s) => s >= need - 0.02) ?? 1
  if (step !== scale || !draw) { scale = step; core = await coreAt(step); draw = undefined }
  const w = EVEN(a.width * scale), h = EVEN(a.height * scale)
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  if (!draw) { draw = new Draw(canvas, core); look() }
}
/** A graphics chip that was reset gives the canvas back empty, and everything that lay on it is gone. */
const watched = (c: OffscreenCanvas) => {
  c.addEventListener("webglcontextlost", (e) => e.preventDefault())
  c.addEventListener("webglcontextrestored", () => void inTurn(async () => { if (c !== canvas) return; draw = undefined; scopes.lost(); await fit(); if (playing && draw) playing.draw = draw; again() }))
  return c
}
/** A wheel that's turned sends more timelines than there are pictures. Those that wait together are one, the newest. */
let due = false; const soon = new MessageChannel()
const settle = () => { if (!due) return turn; due = false; return inTurn(async () => {
  if (!full && pages(text)) { full = true; core = draw = undefined; scale = 0 }
  core ??= await coreAt(1)
  const before = core.answer?.files.join("\n")
  if (!core.load(text).ok) return
  // The same files have the same pictures, so nothing is read again.
  await fit(); if (before === core.answer?.files.join("\n") && !playing) show(want?.t ?? last, false); else again()
}) }
soon.port1.onmessage = () => void settle()
let turn: Promise<unknown> = Promise.resolve()
const inTurn = <A>(f: () => Promise<A>): Promise<A> => { const p = turn.then(f, f); turn = p.catch(() => {}); return p }

const { tell } = answer<StageCalls>({
  screen: (a) => inTurn(async () => { canvas = watched(a.canvas); height = a.height; draw = undefined; await fit(); again() }),
  size: (a) => inTurn(async () => { height = a.height; await fit(); again() }),
  add: async ({ name, file, as, alone }): Promise<Known> => {
    const going = letGo(name), mine = opens.get(name); await going; const late = () => opens.get(name) !== mine, gone = () => fail("stopped", `${name} is another file now`)
    const isImage = file instanceof Blob ? file.type.startsWith("image/") : /\.(png|jpe?g|webp|avif|gif)$/i.test(file.name ?? "")
    if (isImage) {
      const blob = file instanceof Blob ? file : await fetch(file.url, file.headers ? { headers: { ...file.headers } } : undefined).then((r) => { if (!r.ok) throw fail("unreadable", "This picture can't be read"); return r.blob() })
      const image = await createImageBitmap(blob, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" }).catch(() => { throw fail("unreadable", "This picture can't be read") }); if (late()) { image.close(); throw gone() }
      const mime = blob.type || `image/${(file instanceof Blob ? "" : file.name ?? "").split(".").pop()?.toLowerCase() ?? "png"}`
      const f: Facts = { kind: "picture", width: image.width, height: image.height, codec: mime.slice(6), alpha: /png|webp|avif|gif/.test(mime) }
      files.set(name, { kind: "picture", file, image }); facts.set(name, f); core?.facts(name, f)
      return { facts: f, playable: true, codec: f.codec! }
    }
    const scope = Effect.runSync(Scope.make()), source = await Effect.runPromise(Effect.exit(Effect.provideService(open(file, !!as), Scope.Scope, scope)))
    if (late()) { await Effect.runPromise(Scope.close(scope, Exit.void)); throw gone() }
    if (Exit.isFailure(source)) {
      await Effect.runPromise(Scope.close(scope, Exit.void))
      const s = await openSound(file); s.close(); if (late()) throw gone(); files.set(name, { kind: "sound", file }); facts.set(name, s.facts); core?.facts(name, s.facts)
      return { facts: s.facts, playable: s.playable, codec: s.codec }
    }
    const s = source.value, x = s.facts, f: Facts = as ?? { kind: "video", width: x.width, height: x.height, rotation: x.rotation, codec: x.codec, hdr: x.hdr, seconds: x.length, fps: x.fps, sound: x.sound && { codec: x.sound.codec, channels: x.sound.channels, rate: x.sound.rate, seconds: x.length } }
    const v: Video = { kind: "video", file, source: s, scope, previews: undefined, pair: {}, light: undefined }; files.set(name, v); facts.set(name, f); core?.facts(name, f)
    if (x.playable && !alone) v.previews = await Previews.open(s, file).then((p) => { if (late()) { p.close(); return undefined } void p.make().catch(() => {}); return p }, () => undefined)
    if (late()) throw gone(); return { facts: f, playable: x.playable, codec: x.codec }
  },
  drop: ({ name }) => letGo(name),
  light: async ({ name, file }) => {
    const v = files.get(name); if (v?.kind !== "video" || v.light) return false
    const got = await Effect.runPromise(Effect.exit(Effect.provideService(open(file, true), Scope.Scope, v.scope)))
    // It has to have all pictures of the same video, and be one this browser can show. A video that was cut without care can begin with a few that
    // ffmpeg leaves out, and then every moment of the copy would be another one.
    if (Exit.isFailure(got) || files.get(name) !== v || !got.value.facts.playable || Math.abs(got.value.facts.last - v.source.facts.last) > 0.4 / Math.max(1, v.source.facts.fps)) return false
    v.light = got.value; v.pair.a?.close(); v.pair.b?.close(); v.pair = {}
    if (!playing) again()
    return true
  },
  give: ({ name, bytes }) => { whole.set(name, bytes); core?.file(name, bytes); if (/\.(ttf|otf)$/i.test(name)) draw?.afresh() },
  facts: ({ name, facts: f }) => { facts.set(name, f); core?.facts(name, f) },
  timeline: (a) => { text = a.text; if (!due) { due = true; soon.port2.postMessage(0) } },
  show: ({ t, moving }) => show(t, moving),
  sides: async ({ a, b, width }, signal) => {
    const one = async (s: { file: string; t: number } | null, side: "a" | "b") => {
      const v = s && files.get(s.file); if (!s || v?.kind !== "video") return null
      const read = async (): Promise<{ f: VideoFrame; from: Source }> => {
        const from = eye(v), own = v.pair[side] ??= from.single()
        // `rest` can close it in the middle, and then nothing is wrong with the copy.
        try { return { f: await own.at(Math.max(0, s.t), signal), from } } catch (e) { if (signal.aborted) throw e; if (v.pair[side] !== own) return read(); if (from === v.source) throw e; dim(v, from); return read() }
      }
      const { f, from } = await read(), { rotation: r, width: w, height: h } = from.facts, k = Math.min(1, width / w), c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k)), g = c.getContext("2d")!
      g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 180); const [x, y] = r % 180 ? [c.height, c.width] : [c.width, c.height]; g.drawImage(f, -x / 2, -y / 2, x, y); drop(f)
      return c.transferToImageBitmap()
    }
    // Each side has a decoder of its own, so the one that's dragged goes on in its own.
    const [x, y] = await Promise.all([one(a, "a"), one(b, "b")]); return x || y ? { a: x, b: y } : null
  },
  small: async ({ file, t }) => { const h = files.get(file); return h?.kind === "picture" ? { picture: await createImageBitmap(h.image), time: t } : h?.kind === "video" ? await near(h, t) ?? null : null },
  sample: (a, signal) => samples.make(a.text, a.times, a.width, signal),
  bare: ({ on }) => { if (bare === on) return; bare = on; if (!playing) show(last, false) },
  colour: ({ x, y }) => {
    if (!canvas || !draw || !core?.answer?.ok || playing) return null
    // A canvas keeps its picture only until the page shows it, so it's drawn once more.
    const was = bare; bare = true; put(core, draw, frameAt(core, last)); bare = was
    const c = new OffscreenCanvas(5, 5), g = c.getContext("2d", { willReadFrequently: true })!, w = canvas.width, h = canvas.height
    g.drawImage(canvas, Math.min(Math.max(Math.round(x * w) - 2, 0), w - 5), Math.min(Math.max(Math.round(y * h) - 2, 0), h - 5), 5, 5, 0, 0, 5, 5); if (!bare) put(core, draw, frameAt(core, last))
    const all = g.getImageData(0, 0, 5, 5).data, sum = [0, 0, 0]; for (let i = 0; i < all.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += all[i + k]!
    return [sum[0]! / 25, sum[1]! / 25, sum[2]! / 25] as const
  },
  rest: ({ on }) => { for (const v of files.values()) if (v.kind === "video") { if (on) { v.previews?.pause(); v.pair.a?.close(); v.pair.b?.close(); v.pair = {} } else v.previews?.go() } },
  view: ({ plain, mask }) => { viewed = { plain, mask }; look(); if (!playing) show(want?.t ?? last, false) },
  taste: async ({ t, x, y, who, node }) => {
    await settle(); const c = core, d = draw; if (!c?.answer?.ok || !d) return null
    let got: readonly [number, number, number] | null = null; const n = frameAt(c, t), list = Draw.sources(c.frame(n)); if (list.some((s) => files.get(nameOf(c, s.file))?.kind === "video" && !held.has(keyOf(s)))) return null
    d.grades.view = { plain: false, node: -1, how: "grey" }; c.peek(who, node, "before")
    try { put(c, d, n, undefined, (frame) => { const w = d.canvas.width, h = d.canvas.height, r = Math.max(1, Math.round(h / 270)), b = read(d.gl, frame, Math.min(Math.max(0, Math.round(x * w) - r), w - 2 * r - 1), Math.min(Math.max(0, Math.round(y * h) - r), h - 2 * r - 1), 2 * r + 1, 2 * r + 1), all = [0, 0, 0]; for (let i = 0; i < b.length; i++) if (i % 4 < 3) all[i % 4]! += b[i]!; got = all.map((v) => v / (b.length / 4) / 255) as unknown as typeof got; return true }) } finally { look() }
    return got
  },
  still: (a) => { const r = drawing.then(() => stillOf(a)); drawing = r.catch(() => {}); return r },
  scope: ({ id, kind, width, height, dark, canvas: sheet }) => {
    scopes.dark = dark; if (!kind) return scopes.drop(id); if (sheet) { sheet.width = width; sheet.height = height; scopes.put(id, kind, sheet) } else { scopes.size(id, width, height); scopes.kind(id, kind) }
    scopes.paint(); if (sheet && !playing) show(want?.t ?? last, false)
  },
  poster: async ({ width }) => { await settle(); if (viewed.plain || viewed.mask) return null; if (!canvas || !draw || !core?.answer?.ok) return null; const c0 = core, n = frameAt(c0, last); /* Without its pictures it would only be black. */ if (Draw.sources(c0.frame(n)).some((s) => files.get(nameOf(c0, s.file))?.kind === "video" && !held.has(keyOf(s)))) return null; put(c0, draw, n); const c = new OffscreenCanvas(width, Math.round(width * canvas.height / canvas.width)); c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height); return c.convertToBlob({ type: "image/jpeg", quality: 0.8 }) },
  play: async ({ from }) => {
    playing?.stop(); playing = undefined; stir(); await settle(); if (!core?.answer || !draw) return
    for (const v of files.values()) if (v.kind === "video") v.previews?.pause()
    const p = playing = new Player(core, draw, from); await p.ready()
  },
  stop: () => { const r = playing?.stop() ?? { shown: 0, late: 0 }; playing = undefined; for (const v of files.values()) if (v.kind === "video") v.previews?.go(); return r },
  // A stopped one lets go of its files first.
  export: (a, signal, say) => { const r = exporting.then(() => exportTo(a, signal, say)); exporting = r.catch(() => {}); return r },
  make: async (o, signal, say) => {
    const key = JSON.stringify([o.text, o.height, o.fps, o.base, o.config]); if (helping?.key !== key) { helping?.film.close(); helping?.hand.close(); helping = undefined; const { Hand } = await import("../../../media/src/deliver.ts"); helping = { key, film: await reelOf(o.text, undefined, o.height, o.fps, o.base), hand: new Hand(o.config) } }
    const { film, hand } = helping!; await hand.run(o.first, o.count, film.a.fps, film.picture, say, signal)
  },
  can: async ({ width, height, fps }) => {
    const [{ pictureSettings }, { soundKinds }] = await Promise.all([import("../../../media/src/write.ts"), import("../../../media/src/deliver.ts")]), codecs: Codec[] = []
    if (typeof VideoEncoder !== "undefined") for (const c of ["avc", "hevc", "av1", "vp9"] as const) if (await pictureSettings(c, width, height, fps, 8e6)) codecs.push(c); return { codecs, sounds: await soundKinds() }
  },
  // One that was just stopped still holds its files, and may even make them now.
  forget: async ({ name }) => { const rid = async () => { const dir = await folder(); for (const n of [name, `${name}.log`]) await dir.removeEntry(n).catch(() => {}) }; await rid(); await exporting; await rid() },
}, (a) => { if ("clock" in a && playing) playing.at = a.clock })

async function letGo(name: string) {
  opens.set(name, (opens.get(name) ?? 0) + 1)
  const h = files.get(name); files.delete(name); if (!h) return
  for (const [k, s] of held) { drop(s.frame); held.delete(k) }
  if (h.kind === "picture") h.image.close()
  if (h.kind === "video") { h.pair.a?.close(); h.pair.b?.close(); h.previews?.close(); await Effect.runPromise(Scope.close(h.scope, Exit.void)) }
}

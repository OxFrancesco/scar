// Every test runs in this worker, so the page stays free for the finger. Each answers with one sentence and its numbers.

import { Effect, Exit, Scope } from "effect"
import { adopt, AHEAD, type Clip, clipAt, type Cuts, cuts, type Disk, drop, type Film, makeRoom, mix, open, openFrames, Playback, Previews, type Progress, type Reader, share, type Source, write, pictureSettings } from "../src/index.ts"
import { long } from "./make.ts"
import { read } from "./pattern.ts"

export interface Answer { readonly words: string; readonly numbers: Record<string, unknown>; readonly ok: boolean }
export type Say = (words: string) => void

const ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`
const mb = (n: number) => n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
const clock = (s: number) => s >= 59.5 ? `${Math.floor(Math.round(s) / 60)} min ${Math.round(s) % 60} s` : `${s.toFixed(1)} s`
const spread = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), at = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0
  return { middle: at(0.5), most: at(0.95), worst: at(1) }
}
const pause = (n: number) => new Promise((r) => setTimeout(r, n))

let scope: Scope.Closeable | undefined
let source: Source | undefined
let file: File | undefined
let previews: Previews | undefined
let making: Promise<void> | undefined
/** Pictures after which the numbers in the test video start again. */
let again = 0
let screen: OffscreenCanvasRenderingContext2D | undefined

export const setScreen = (c: OffscreenCanvas) => { screen = c.getContext("2d", { alpha: false, desynchronized: true })! }

const show = (f: VideoFrame | ImageBitmap) => {
  if (!screen) return
  const turn = f instanceof VideoFrame ? source?.facts.rotation ?? 0 : 0
  const [fw, fh] = f instanceof VideoFrame ? [f.displayWidth, f.displayHeight] : [f.width, f.height]
  const { width, height } = screen.canvas, [w, h] = turn % 180 ? [fh, fw] : [fw, fh], k = Math.min(width / w, height / h)
  screen.save(); screen.translate(width / 2, height / 2); screen.rotate(turn * Math.PI / 180)
  screen.drawImage(f, -fw * k / 2, -fh * k / 2, fw * k, fh * k); screen.restore()
}

const need = () => { if (!source || !file) throw new Error("Open a video first"); return { source, file } }
const picture = (s: Source, t: number, signal?: AbortSignal) => Effect.runPromise(s.picture(t), signal ? { signal } : {})
const folder = () => navigator.storage.getDirectory()

export const support = async (): Promise<Answer> => {
  const dec = (codec: string, hardwareAcceleration: HardwareAcceleration) => typeof VideoDecoder === "undefined" ? false : VideoDecoder.isConfigSupported({ codec, codedWidth: 3840, codedHeight: 2160, hardwareAcceleration }).then((r) => !!r.supported, () => false)
  const how = async (codec: string) => await dec(codec, "prefer-hardware") ? "with the video chip" : await dec(codec, "no-preference") ? "in software" : "no"
  const enc = async (codec: "avc" | "hevc" | "av1") => { const c = typeof VideoEncoder === "undefined" ? undefined : await pictureSettings(codec, 3840, 2160, 30, 2e7); return c ? c.hardwareAcceleration === "prefer-hardware" ? "with the video chip" : "in software" : "no" }
  const numbers = {
    "open H.264": await how("avc1.640033"), "open HEVC": await how("hvc1.1.6.L153.B0"), "open HEVC 10-bit": await how("hvc1.2.4.L153.B0"), "open AV1": await how("av01.0.13M.08"), "open AV1 10-bit": await how("av01.0.13M.10"),
    "write H.264": await enc("avc"), "write HEVC": await enc("hevc"), "write AV1": await enc("av1"),
    sound: typeof AudioDecoder !== "undefined" && typeof AudioEncoder !== "undefined" ? "yes" : "no",
    storage: await navigator.storage.estimate().then((e) => `${mb((e.quota ?? 0) - (e.usage ?? 0))} free`, () => "unknown"),
    cores: navigator.hardwareConcurrency, browser: navigator.userAgent
  }
  const { browser: _, ...said } = numbers
  return { ok: numbers["open H.264"] !== "no" && numbers["write H.264"] !== "no", numbers, words: Object.entries(said).map(([k, v]) => `${k[0]!.toUpperCase()}${k.slice(1)}: ${v}`).join(". ") + "." }
}

export const make = async (args: { minutes: number; fps: number; codec: "avc" | "hevc"; height: number }, signal: AbortSignal, say: Say): Promise<Answer & { name: string }> => {
  const width = args.height * 16 / 9, { quota = 0, usage = 0 } = await navigator.storage.estimate()
  const bitrate = Math.min(12e6 * (args.height / 2160), (quota - usage) * 0.4 * 8 / (args.minutes * 60))
  if (bitrate < 1e6) throw new Error("There isn't enough free space on this device for a video that long")
  const name = `test-${args.minutes}min-${args.height}p${args.fps}-${args.codec}.mp4`
  const r = await long(await folder(), name, args.minutes, args.fps, args.codec, width, args.height, bitrate, signal, say)
  return { ok: true, name, numbers: { ...r }, words: `Made ${args.minutes} minutes of ${width} by ${args.height} at ${args.fps} pictures a second, ${mb(r.bytes)}. This device encodes at ${r.speed.toFixed(1)} times real time (${r.encoder === "prefer-hardware" ? "video chip" : "the browser's choice, probably software"}). Writing took ${clock(r.seconds)}.` }
}

const close = async () => {
  previews?.close(); previews = undefined; making = undefined
  if (scope) await Effect.runPromise(Scope.close(scope, Exit.void))
  scope = source = undefined
}

export const openFile = async (f: File | string, repeat: number): Promise<Answer> => {
  await close()
  file = typeof f === "string" ? await (await (await folder()).getFileHandle(f)).getFile() : f
  const began = performance.now()
  scope = Effect.runSync(Scope.make())
  const s = source = await Effect.runPromise(Effect.provideService(open(file), Scope.Scope, scope))
  const opened = performance.now() - began, index = s.read(), { facts } = s
  const base = { opened, index, length: facts.length, fps: facts.fps, codec: facts.codec, width: facts.width, height: facts.height, container: facts.container, startable: facts.startable, bytes: facts.bytes, keyframes: facts.keyframes }
  const about = `${clock(facts.length)} of ${facts.width} by ${facts.height} at ${facts.fps.toFixed(2).replace(/\.00$/, "")} pictures a second, ${mb(facts.bytes)}, ${facts.container}, ${facts.codec}, keyframes ${Number.isFinite(facts.keyframes) ? `every ${facts.keyframes.toFixed(1)} s` : "only at the start"}${facts.startable ? "" : ", which this browser can't start at"}${facts.rotation ? `, turned ${facts.rotation} degrees` : ""}${facts.sound ? "" : ", no sound"}`
  if (!facts.playable) return { ok: false, numbers: base, words: `Read the index in ${ms(opened)}, but this browser can't decode the pictures. ${about}.` }
  const p = await picture(s, 0); if (screen) show(p); again = await read(p) === undefined ? 0 : repeat * Math.round(facts.fps); drop(p)
  const first = performance.now() - began
  return { ok: true, numbers: { ...base, first, read: s.read() }, words: `First picture after ${ms(first)}. Reading the index took ${ms(opened)} and ${mb(index)} of the file. ${about}.` }
}

/** The number that belongs to a moment. Matroska keeps times in whole milliseconds, so there a picture can start half a millisecond late. */
const expected = (s: Source, t: number) => Math.floor((Math.min(t, s.facts.length - 0.5 / s.facts.fps) + 1e-4) * s.facts.fps + 1e-6) % again

/** Moments that go wrong most easily: on both sides of keyframes, at both ends, and anywhere. */
const moments = async (s: Source, places: number) => {
  const { length, fps } = s.facts, one = 1 / fps, ts = [0, one / 2, one, length - one / 2, length + 1]
  for (let i = 0; i < places; i++) {
    const key = await s.key(length * (i + Math.random()) / places, "time")
    if (!key) continue
    for (const n of [-2, -1, -0.5, 0, 0.5, 1, 2]) ts.push(key.timestamp + n * one)
    ts.push(Math.random() * length)
  }
  return ts.filter((t) => t >= 0).map((t) => t + (Number.isInteger(t * fps) ? 0 : 1e-6))
}

export const exact = async (args: { places: number }, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { source: s } = need(), wait: number[] = [], wrong: string[] = []
  const jumps: number[] = [], steps: number[] = []
  let ts = await moments(s, args.places)
  ts = ts.map((t) => [Math.random(), t] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1])
  const check = async (t: number, into: number[]) => {
    signal.throwIfAborted()
    const began = performance.now(), f = await picture(s, t, signal), took = performance.now() - began
    into.push(took); wait.push(took)
    const stamp = f.timestamp / 1e6, n = again ? await read(f) : undefined
    const off = stamp > t + 2e-4 && t >= 0.1 || t - stamp > 1.01 / s.facts.fps + 2e-4 && t < s.facts.length
    const near = s.facts.container === "Matroska" && n === expected(s, t - 6e-4)
    if (off || again && n !== expected(s, t) && !near) wrong.push(`${t.toFixed(4)} s showed ${n} from ${stamp.toFixed(4)} s instead of ${again ? expected(s, t) : "the one there"}`)
    if (into.length % 10 === 0) { show(f); say(`Checked ${wait.length} moments`) }
    drop(f)
  }
  for (const t of ts) await check(t, jumps)
  // One by one across keyframes, forwards and then backwards.
  const from = Math.random() * Math.max(0, s.facts.length - 4)
  for (let i = 0; i < 90; i++) await check(from + (i + 0.5) / s.facts.fps, steps)
  const back: number[] = []
  for (let i = 90; i > 60; i--) await check(from + (i + 0.5) / s.facts.fps, back)
  const j = spread(jumps), st = spread(steps), b = spread(back)
  return { ok: !wrong.length, numbers: { trouble: s.trouble(), checked: wait.length, wrong: wrong.slice(0, 20), wrongCount: wrong.length, jumps: j, steps: st, back: b },
    words: `${wrong.length ? `${wrong.length} of ${wait.length} pictures were wrong, for example ${wrong[0]}` : `All ${wait.length} pictures were the right one${again ? "" : " by their time (this video has no numbers to read)"}`}. A jump takes ${ms(j.middle)}, up to ${ms(j.worst)}. One picture forwards takes ${ms(st.middle)}, one backwards ${ms(b.middle)}.` }
}

/** Decoding by itself, without drawing: ten seconds one after the other, then the same only as far as a decoder has to. */
export const decoding = async (_: unknown, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { source: s } = need(), r = s.reader(AHEAD), from = s.facts.length / 2, count = Math.round(s.facts.fps * 10)
  previews?.pause(); say("Decoding ten seconds")
  try {
    drop(await r.at(from))
    const began = performance.now()
    let n = 0
    for (; n < count; n++) { signal.throwIfAborted(); const f = await r.next(signal); if (!f) break; drop(f) }
    const took = (performance.now() - began) / 1000, speed = n / s.facts.fps / took
    return { ok: speed > 1.5, numbers: { pictures: n, took, speed }, words: `Decodes ${Math.round(n / took)} pictures a second, ${speed.toFixed(1)} times real time. Playing across cuts needs more than 1.5, because the next clip is decoded meanwhile.` }
  } finally { r.close(); previews?.go() }
}

// ---------------------------------------------------------------- scrubbing

let newest = 0
let exactly: AbortController | undefined
const scrubbed = { small: [] as number[], far: [] as number[], full: [] as number[] }

/** A finger at `t`. Shows the nearest small picture at once and the exact one as soon as it's decoded, unless the finger has moved on. */
export const scrub = async (t: number, moved: number): Promise<void> => {
  const { source: s } = need(), mine = ++newest
  exactly?.abort(); const stop = exactly = new AbortController()
  previews?.pause()
  const near = await previews?.near(t)
  if (near) {
    if (mine === newest) { show(near.picture); scrubbed.small.push(performance.timeOrigin + performance.now() - moved); scrubbed.far.push(Math.abs(t - near.time)) }
    near.picture.close()
  }
  if (previews && (!near || t - near.time > Math.max(2.5, Math.min(s.facts.keyframes, 1e9) * 1.1) || near.time > t + 1) && await previews.grab(t) && mine === newest) {
    const made = await previews.near(t)
    if (made && mine === newest) { show(made.picture); scrubbed.small.push(performance.timeOrigin + performance.now() - moved); scrubbed.far.push(Math.abs(t - made.time)) }
    made?.picture.close()
  }
  try {
    const f = await picture(s, t, stop.signal)
    if (mine === newest) { show(f); scrubbed.full.push(performance.timeOrigin + performance.now() - moved); previews?.go() }
    drop(f)
  } catch (e) { if (!stop.signal.aborted) throw e }
}

const scrubWords = (moves: number) => {
  const a = spread(scrubbed.small), b = spread(scrubbed.full), far = spread(scrubbed.far)
  return { numbers: { moves, small: { count: scrubbed.small.length, ...a }, secondsOff: far, exact: { count: scrubbed.full.length, ...b } },
    words: `${scrubbed.small.length ? `${scrubbed.small.length} of ${moves} moves showed a small picture, after ${ms(a.middle)}, 95 of 100 within ${ms(a.most)}. It was ${far.middle.toFixed(1)} s off, at most ${far.worst.toFixed(1)} s.` : "There were no small pictures yet."} ${scrubbed.full.length} moves showed the exact picture, after ${ms(b.middle)}, 95 of 100 within ${ms(b.most)}.` }
}

export const sweep = async (_: unknown, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { source: s, file: f } = need(), { length } = s.facts
  previews ??= await Previews.open(s, f)
  for (const k of ["small", "far", "full"] as const) scrubbed[k] = []
  let moves = 0
  const move = (t: number) => { moves++; void scrub(Math.min(length - 0.1, Math.max(0, t)), performance.timeOrigin + performance.now()).catch((e) => say(String(e))) }
  // A finger that sweeps over the whole video, turns round, slows down, and rests eight times.
  for (let i = 0; i < 480; i++) {
    signal.throwIfAborted()
    move(length * (0.5 - 0.5 * Math.cos(i / 480 * Math.PI * 3)) + Math.sin(i / 7) * 3)
    await pause(16)
    if (i % 60 === 59) { await pause(700); say(`Moved ${moves} times`) }
  }
  await pause(500)
  const w = scrubWords(moves)
  return { ok: spread(scrubbed.small).most < 50, ...w }
}

export const makePreviews = async (args: { seconds: number }, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { source: s, file: f } = need()
  previews ??= await Previews.open(s, f)
  const p = previews, had = p.count, began = performance.now()
  let far = 0, of = 1, error: unknown
  making ??= p.make((n, total) => { far = n; of = total }).catch((e) => { error = e }).finally(() => { making = undefined })
  let done = false; void making.then(() => { done = true })
  while (!done && performance.now() - began < args.seconds * 1000) {
    if (signal.aborted) { p.pause(); signal.throwIfAborted() }
    p.go(); say(`${p.count} small pictures, ${Math.round(far / of * 100)} % done after ${clock((performance.now() - began) / 1000)}`); await pause(250)
  }
  if (!done) p.pause()
  if (error) throw error
  const took = (performance.now() - began) / 1000, each = p.made ? took / p.made : 0, size = p.count ? p.bytes / p.count : 0
  const numbers = { had, made: p.made, count: p.count, seconds: took, each: each * 1000, bytes: p.bytes, perPicture: size, finished: done, memoryOnly: p.full }
  return { ok: true, numbers, words: `${had && had === p.count ? `All ${had} small pictures were still on the device from before.` : `Made ${p.count - had} small pictures in ${clock(took)}, ${ms(each * 1000)} each.`} They take ${mb(p.bytes)}, ${(size / 1000).toFixed(1)} kB each.${done ? "" : ` That's ${Math.round(far / of * 100)} % of the video. The rest goes on while nothing else happens.`}${p.full ? " The disk is full, so new ones stay in memory." : ""}` }
}

export const dropPreviews = async (): Promise<Answer> => {
  previews?.close(); previews = undefined
  const gone = await makeRoom(1e12)
  return { ok: true, numbers: { gone }, words: `Deleted ${mb(gone)} of small pictures.` }
}

// ---------------------------------------------------------------- playing

/** Clips from all over the video, whose first pictures lie right before, on and after keyframes and in the middle between two. */
const edit = async (s: Source, count: number, length: number): Promise<Clip[]> => {
  const out: Clip[] = [], one = 1 / s.facts.fps
  for (let i = 0; i < count; i++) {
    const at = (s.facts.length - length - 2) * ((i * 0.381966 + 0.07) % 1)
    const key = await s.key(at, "time")
    const off = [-one, 0, one, Math.min(1, s.facts.keyframes) / 2][i % 4]!
    const from = Math.max(0, Math.round(((key?.timestamp ?? at) + off) * s.facts.fps) * one)
    out.push({ source: s, in: from, out: from + Math.min(s.facts.length - from, Math.round(length * s.facts.fps) * one) })
  }
  return out
}

let player: Playback | undefined
let sheet: Cuts | undefined

/** Gets the first pictures ready. The page then asks for sound, starts its clock and tells it to `setClock`. */
export const prepare = async (args: { clips: number; seconds: number; blind?: boolean }): Promise<{ length: number }> => {
  const { source: s } = need(); previews?.pause()
  sheet = cuts(await edit(s, args.clips, args.seconds))
  wrongs = 0; which = []
  player = new Playback(sheet, 0, (f, i, t) => {
    if (args.blind) return
    show(f)
    const c = sheet!.clips[i]!
    // The picture drawn has to be the one of this moment, give or take the one before when it's late.
    if (!again) return
    const at = expected(s, c.in + t - c.start), own = share(f)
    void read(own).then((n) => { if (n !== at) { wrongs++; if (which.length < 12) which.push(`clip ${i}, ${(t - c.start).toFixed(3)} s in: ${n} instead of ${at}`) } drop(own) })
  })
  await player.ready()
  return { length: sheet.length }
}
let wrongs = 0, which: string[] = []

/** The same cuts in the worker that only does sound, so drawing can never hold it up. */
export const prepareSound = async (args: { clips: number; seconds: number }) => { sheet = cuts(await edit(need().source, args.clips, args.seconds)) }

export const soundBlock = (first: number, count: number, rate: number) => mix(sheet!, first, count, rate)
export const setClock = (audible: number, now: number) => { if (player) player.clock = { audible, now } }

export const run = async (_: unknown, signal: AbortSignal): Promise<Answer> => {
  const p = player!, frames: number[] = []
  let last = performance.now()
  const beat = typeof requestAnimationFrame === "function" ? () => new Promise((r) => requestAnimationFrame(r)) : () => pause(8)
  const before = openFrames.most = openFrames.now
  while (p.tick()) {
    if (signal.aborted) { p.stop(); break }
    await beat()
    const now = performance.now(); frames.push(now - last); last = now
  }
  player = undefined; previews?.go()
  const { shown, late, cuts: gaps, drift } = p.tally, g = spread(gaps), wanted = Math.round(p.cuts.length * need().source.facts.fps)
  const beats = spread(frames), ok = late <= wanted * 0.01 && g.worst < Math.max(34, beats.most * 1.2)
  return { ok, numbers: { shown, wanted, late, wrongs, which, cuts: gaps.map((x) => +x.toFixed(1)), drift, screen: beats, mostFrames: openFrames.most - before, ahead: AHEAD },
    words: `Drew ${shown} of ${wanted} pictures over ${gaps.length} cuts. ${late ? `${late} times the next picture wasn't ready, at worst ${ms(drift)} behind the sound` : "None came late"}. The first picture after a cut came ${ms(g.middle)} after its moment, at worst ${ms(g.worst)}, with the screen redrawn every ${ms(beats.middle)}. ${wrongs ? `${wrongs} pictures were off by one or more` : "Each was the picture of its moment"}. At most ${openFrames.most} decoded pictures were in memory.` }
}

// ---------------------------------------------------------------- sound

const beeps = (x: Float32Array, rate: number, into: number[], from: number, state: { quiet: number }) => {
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) > 0.08) { if (state.quiet > rate * 0.2) into.push((from + i) / rate); state.quiet = 0 } else state.quiet++
  }
}

/** Where beeps should be heard: at every whole second of the test video that a clip shows. */
const due = (c: Cuts) => c.clips.flatMap((x) => { const out: number[] = []; for (let k = Math.ceil(x.in - 1e-6); k < x.out - 0.03; k++) if (k - x.in > 0.02) out.push(x.start + k - x.in); return out })

const listen = async (c: Cuts, block: (first: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>) => {
  const heard: number[] = [], state = { quiet: 1e9 }, rate = 48000
  for (let n = 0; n < c.length * rate; n += rate) beeps((await block(n, Math.min(rate, Math.ceil(c.length * rate) - n), rate))[0], rate, heard, n, state)
  const want = due(c), off = want.map((w) => heard.reduce((b, h) => Math.abs(h - w) < Math.abs(b) ? h - w : b, 9) * 1000)
  const near = off.filter((o) => Math.abs(o) <= 200).map(Math.abs)
  return { heard: heard.length, want: want.length, middle: spread(near).middle, missed: off.filter((o) => Math.abs(o) > 200).length, worst: spread(near).worst }
}

// ---------------------------------------------------------------- export

let written: { name: string; cuts: Cuts; fps: number } | undefined

export const filmOf = (s: Source, c: Cuts, print: string, label: boolean): { film: Film; close: () => void } => {
  const { fps: raw, width, height } = s.facts, fps = Math.round(raw)
  const canvas = new OffscreenCanvas(width, height), g = canvas.getContext("2d", { alpha: false })!
  let reader: Reader | undefined, clip = -1
  return {
    close: () => reader?.close(),
    film: {
      print, width, height, fps, frames: Math.round(c.length * fps),
      picture: async (n, signal) => {
        const t = (n + 0.5) / fps, i = clipAt(c, t), x = c.clips[i]!
        if (i !== clip) { reader?.close(); reader = s.reader(6); clip = i }
        const f = await reader!.at(x.in + t - x.start, signal)
        g.drawImage(f, 0, 0, width, height); drop(f)
        if (label) { g.fillStyle = "#e8654f"; g.fillRect(200, height - 300, 700, 140); g.fillStyle = "#1d1c1a"; g.font = "90px sans-serif"; g.fillText(`Clip ${i + 1}`, 240, height - 200) }
        return adopt(new VideoFrame(canvas, { timestamp: Math.round(n / fps * 1e6), duration: Math.round(1e6 / fps) }))
      },
      sound: (first, count, rate) => mix(c, first, count, rate)
    }
  }
}

export const exportFilm = async (args: { seconds: number; codec: "avc" | "hevc"; fresh: boolean }, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { source: s } = need(); previews?.pause()
  const each = Math.min(4, s.facts.length / 3), c = cuts(await edit(s, Math.max(2, Math.round(args.seconds / each)), each))
  const dir = await folder(), name = "export.mp4"
  const handle = async (n: string): Promise<Disk> => (await dir.getFileHandle(n, { create: true })).createSyncAccessHandle()
  const data = await handle(name), log = await handle(`${name}.log`)
  if (args.fresh) log.truncate(0)
  const { film, close } = filmOf(s, c, `${s.facts.name} ${s.facts.bytes} ${args.seconds}`, true)
  const began = performance.now()
  let last: Progress | undefined, from = -1
  try {
    const r = await Effect.runPromise(write(film, data, log, { codec: args.codec, onProgress: (p) => {
      if (from < 0) from = p.frame
      last = p; say(`${Math.round(p.frame / film.frames * 100)} %, ${mb(p.bytes)}, ${((p.frame - from) / film.fps / ((performance.now() - began) / 1000)).toFixed(2)} times real time`)
    } }), { signal })
    await dir.removeEntry(`${name}.log`)
    written = { name, cuts: c, fps: film.fps }
    const took = (performance.now() - began) / 1000, did = film.frames - r.resumedAt, speed = did / film.fps / took
    return { ok: true, numbers: { seconds: c.length, took, speed, resumedAt: r.resumedAt, frames: film.frames, bytes: r.bytes, picture: r.picture / did, encoder: r.encoder / did, hardware: r.hardware },
      words: `Wrote ${clock(c.length)} of video, ${mb(r.bytes)}, in ${clock(took)}: ${speed.toFixed(2)} times real time${r.hardware === "prefer-hardware" ? " with the video chip" : ""}.${r.resumedAt ? ` It carried on at ${clock(r.resumedAt / film.fps)}.` : ""} An hour would take ${clock(3600 / speed)}. For each picture it waited ${ms(r.picture / did)} for decoding and drawing and ${ms(r.encoder / did)} for the encoder.` }
  } catch (e) {
    if (!signal.aborted) throw e
    return { ok: true, numbers: { stoppedAt: last?.frame ?? 0, bytes: last?.bytes ?? 0 }, words: `Stopped at ${clock((last?.frame ?? 0) / film.fps)}. "Carry on" goes on from the last whole two seconds, also after closing the page.` }
  } finally { close(); previews?.go() }
}

/** Opens the exported file and compares its pictures and sound with what the cuts say. */
export const checkExport = async (_: unknown, signal: AbortSignal, say: Say): Promise<Answer> => {
  if (!written || !source) throw new Error("Export something first")
  const f = await (await (await folder()).getFileHandle(written.name)).getFile(), own = source, { cuts: c, fps } = written
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const s = yield* open(f)
    return yield* Effect.promise(async () => {
      let wrong = 0, seen = 0
      const which: string[] = []
      const frames = Math.round(c.length * fps), step = Math.max(1, Math.floor(frames / 600)), r = s.reader(4)
      for (let n = 0; n < frames; n += step) {
        signal.throwIfAborted()
        const p = await r.at((n + 0.5) / fps), t = (n + 0.5) / fps, x = c.clips[clipAt(c, t)]!
        if (again) { const n = await read(p), m = expected(own, x.in + t - x.start); if (n !== m) { wrong++; if (which.length < 12) which.push(`clip ${c.clips.indexOf(x)}, ${(t - x.start).toFixed(3)} s in: ${n} instead of ${m}`) } }
        if (seen++ % 30 === 0) { show(p); say(`Checked ${seen} pictures`) }
        drop(p)
      }
      r.close()
      const heard = again ? await listen(c, (a, b, rate) => s.sound(a / rate, b, rate)) : undefined
      return { ok: !wrong && !heard?.missed && (heard?.middle ?? 0) < 12 && Math.abs(s.facts.length - c.length) < 0.05, numbers: { seen, wrong, which, heard, length: s.facts.length, meant: c.length },
        words: `${wrong ? `${wrong} of ${seen} pictures are wrong` : `All ${seen} pictures checked are ${again ? "the right ones" : "there"}`}. ${heard ? `${heard.want - heard.missed} of ${heard.want} beeps are where they belong, usually ${ms(heard.middle)} off and at most ${ms(heard.worst)}. ` : ""}The file is ${clock(s.facts.length)} long.` }
    })
  })))
}

export const checkSound = async (): Promise<Answer> => {
  const { source: s } = need(), c = cuts(await edit(s, 12, 2.5)), began = performance.now()
  const h = await listen(c, (a, b, rate) => mix(c, a, b, rate)), took = (performance.now() - began) / 1000
  return { ok: !h.missed && h.middle < 5, numbers: { ...h, speed: c.length / took }, words: `${h.want - h.missed} of ${h.want} beeps across 11 cuts are where they belong, at most ${ms(h.worst)} off. Sound is decoded at ${Math.round(c.length / took)} times real time.` }
}

export const exported = async () => written && (await (await folder()).getFileHandle(written.name)).getFile()

// ---------------------------------------------------------------- losing the decoder, and long use

export const loseDecoder = async (): Promise<Answer> => {
  const { source: s } = need(), r = s.reader(4)
  try {
    const t = s.facts.length / 3
    drop(await r.at(t)); drop(await r.next())
    r.letGo()
    const began = performance.now(), f = await r.next(), took = performance.now() - began
    const n = f && again ? await read(f) : undefined, ok = !!f && (!again || n === (expected(s, t) + 2) % again)
    drop(f)
    return { ok, numbers: { took, lost: r.lost }, words: ok ? `The decoder was closed in the middle of playing. The next picture came after ${ms(took)}, and it was the right one.` : "After the decoder was closed, the next picture was missing or wrong." }
  } finally { r.close() }
}

export const memory = () => ({ frames: openFrames.now, mostFrames: openFrames.most, heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize })

export const clean = async (): Promise<Answer> => {
  await close()
  const dir = await folder(); let gone = 0
  for await (const [name] of dir.entries()) { await dir.removeEntry(name, { recursive: true }).then(() => { gone++ }, () => {}) }
  return { ok: true, numbers: { gone }, words: "Deleted everything this page kept on the device." }
}

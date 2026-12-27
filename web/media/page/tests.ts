// Every test runs in this worker, so the page stays free for the finger. Each answers with one sentence and its numbers.

import { Effect } from "effect"
import type { Place } from "../../core/core.ts"
import { listen as openSound } from "../src/heard.ts"
import { drop, open as openFrames, share } from "../src/reader.ts"
import { makeRoom, Previews } from "../src/previews.ts"
import { Show } from "./loop/show.ts"
import { AHEAD, open, type Source } from "../src/source.ts"
import { show, things } from "./loop/worker.ts"
import { pictureSettings } from "../src/write.ts"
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

/** The video under test, under the name every test timeline has for it. */
export const NAME = "video.mp4"
/** Pictures after which the numbers in the test video start again. */
let again = 0

const need = () => { const t = things.get(NAME), m = t?.material; if (!t || !m || "photo" in m) throw new Error("Open a video first"); return { source: m, file: t.file, previews: () => t.previews ??= Previews.open(m, t.file) } }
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

/** Reads the open video's facts and finds out whether its pictures have numbers. */
export const about = async (args: { repeat: number; took: number }): Promise<Answer> => {
  const { source: s } = need(), { facts } = s, index = s.read()
  const p = await picture(s, 0); again = await read(p) === undefined ? 0 : args.repeat * Math.round(facts.fps); drop(p)
  const words = `${clock(facts.length)} of ${facts.width} by ${facts.height} at ${facts.fps.toFixed(2).replace(/\.00$/, "")} pictures a second, ${mb(facts.bytes)}, ${facts.container}, ${facts.codec}, keyframes ${Number.isFinite(facts.keyframes) ? `every ${facts.keyframes.toFixed(1)} s` : "only at the start"}${facts.startable ? "" : ", which this browser can't start at"}${facts.rotation ? `, turned ${facts.rotation} degrees` : ""}${facts.sound ? "" : ", no sound"}`
  return { ok: true, numbers: { took: args.took, index, length: facts.length, fps: facts.fps, width: facts.width, height: facts.height, startable: facts.startable, keyframes: facts.keyframes, bytes: facts.bytes }, words: `Shown after ${ms(args.took)}, having read ${mb(index)} of the file. ${words}.` }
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
    if (into.length % 10 === 0) say(`Checked ${wait.length} moments`)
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
  say("Decoding ten seconds")
  try {
    drop(await r.at(from))
    const began = performance.now()
    let n = 0
    for (; n < count; n++) { signal.throwIfAborted(); const f = await r.next(signal); if (!f) break; drop(f) }
    const took = (performance.now() - began) / 1000, speed = n / s.facts.fps / took
    return { ok: speed > 1.5, numbers: { pictures: n, took, speed }, words: `Decodes ${Math.round(n / took)} pictures a second, ${speed.toFixed(1)} times real time. Playing across cuts needs more than 1.5, because the next clip is decoded meanwhile.` }
  } finally { r.close() }
}

// ---------------------------------------------------------------- small pictures

export const makePreviews = async (args: { seconds: number }, signal: AbortSignal, say: Say): Promise<Answer> => {
  const p = await need().previews(), had = p.count, began = performance.now()
  let far = 0, of = 1, error: unknown
  let done = false
  void p.make((n, total) => { far = n; of = total }).catch((e) => { error = e }).then(() => { done = true })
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
  const t = things.get(NAME); (await t?.previews)?.close(); if (t) t.previews = undefined
  const gone = await makeRoom(1e12)
  return { ok: true, numbers: { gone }, words: `Deleted ${mb(gone)} of small pictures.` }
}

// ---------------------------------------------------------------- playing

/** A timeline of clips from all over the video, whose first pictures lie right before, on and after keyframes and in the middle between two. */
export const edit = async (args: { clips: number; seconds: number; title: boolean }): Promise<string> => {
  const { source: s } = need(), fps = Math.round(s.facts.fps), length = Math.min(args.seconds, s.facts.length / 3), out = []
  for (let i = 0; i < args.clips; i++) {
    const at = (s.facts.length - length - 2) * ((i * 0.381966 + 0.07) % 1), key = await s.key(at, "time")
    const off = [-1 / fps, 0, 1 / fps, Math.min(1, s.facts.keyframes) / 2][i % 4]!, from = Math.max(0, Math.round(((key?.timestamp ?? at) + off) * fps) / fps)
    out.push({ id: `c${i}`, src: NAME, in: +from.toFixed(6), out: +(from + Math.min(s.facts.length - from, Math.round(length * fps) / fps)).toFixed(6) })
  }
  return JSON.stringify({ size: [s.facts.width, s.facts.height], fps, clips: out })
}

let wrongs = 0, which: string[] = [], drawn = 0
/** From here on every picture that's drawn is compared with the moment it was drawn for. */
export const watch = () => {
  wrongs = drawn = 0; which = []
  const { source: s } = need()
  Show.seen = (all) => {
    for (const [n, p] of all) {
      if (!again || !(p.image instanceof VideoFrame)) continue
      const at = expected(s, n.t), own = share(p.image)
      void read(own).then((k) => { drawn++; if (k !== at) { wrongs++; if (which.length < 12) which.push(`${n.t.toFixed(3)} s showed ${k} instead of ${at}`) } drop(own) })
    }
  }
}
export const watched = () => { Show.seen = undefined; return { wrongs, which, drawn, frames: openFrames.now, most: openFrames.most } }

// ---------------------------------------------------------------- sound

const beeps = (x: Float32Array, rate: number, into: number[], from: number, state: { quiet: number }) => {
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) > 0.08) { if (state.quiet > rate * 0.2) into.push((from + i) / rate); state.quiet = 0 } else state.quiet++
  }
}

/** Where beeps should be heard: at every whole second of the test video that a clip shows. */
const due = (c: ReadonlyArray<Place>) => c.flatMap((x) => { const out: number[] = []; for (let k = Math.ceil(x.from - 1e-6); k < x.to - 0.03; k++) if (k - x.from > 0.02) out.push(x.start + k - x.from); return out })

const listen = async (c: ReadonlyArray<Place>, seconds: number, block: (first: number, count: number, rate: number) => Promise<[Float32Array, Float32Array]>) => {
  const heard: number[] = [], state = { quiet: 1e9 }, rate = 48000
  for (let n = 0; n < seconds * rate; n += rate) beeps((await block(n, Math.min(rate, Math.ceil(seconds * rate) - n), rate))[0], rate, heard, n, state)
  const want = due(c), off = want.map((w) => heard.reduce((b, h) => Math.abs(h - w) < Math.abs(b) ? h - w : b, 9) * 1000)
  const near = off.filter((o) => Math.abs(o) <= 200).map(Math.abs)
  return { heard: heard.length, want: want.length, middle: spread(near).middle, missed: off.filter((o) => Math.abs(o) > 200).length, worst: spread(near).worst }
}

// ---------------------------------------------------------------- the exported file

/** Opens the exported file and compares its pictures and sound with what the timeline on the canvas says. */
export const checkExport = async (args: { name: string }, signal: AbortSignal, say: Say): Promise<Answer> => {
  const f = await (await (await folder()).getFileHandle(args.name)).getFile(), own = need().source, w = show!, fps = w.fps, seconds = w.answer!.seconds
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const s = yield* open(f)
    return yield* Effect.promise(async () => {
      let wrong = 0, seen = 0
      const bad: string[] = [], frames = w.frames, step = Math.max(1, Math.floor(frames / 600)), r = s.reader(4)
      for (let n = 0; n < frames; n += step) {
        signal.throwIfAborted()
        const p = await r.at((n + 0.5) / fps), t = w.needs(w.list(n))[0]!.t
        if (again) { const k = await read(p), m = expected(own, t); if (k !== m) { wrong++; if (bad.length < 12) bad.push(`frame ${n}: ${k} instead of ${m}`) } }
        if (seen++ % 30 === 0) say(`Checked ${seen} pictures`)
        drop(p)
      }
      r.close()
      const heard = again ? await listen(w.core.places().clips, seconds, (a, b, rate) => s.sound(a / rate, b, rate)) : undefined
      return { ok: !wrong && !heard?.missed && (heard?.middle ?? 0) < 12 && Math.abs(s.facts.length - seconds) < 0.05, numbers: { seen, wrong, bad, heard, length: s.facts.length, meant: seconds },
        words: `${wrong ? `${wrong} of ${seen} pictures are wrong` : `All ${seen} pictures checked are ${again ? "the right ones" : "there"}`}. ${heard ? `${heard.want - heard.missed} of ${heard.want} beeps are where they belong, usually ${ms(heard.middle)} off and at most ${ms(heard.worst)}. ` : ""}The file is ${clock(s.facts.length)} long.` }
    })
  })))
}

// ---------------------------------------------------------------- loudness, and two pictures at once

export const loudness = async (_: unknown, signal: AbortSignal, say: Say): Promise<Answer> => {
  const { file } = need(), began = performance.now()
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const h = yield* openSound(file), index = h.read()
    return yield* Effect.promise(async () => {
      let first = 0
      const all = await h.levels((_, from, to) => { first ||= performance.now() - began; say(`Heard ${clock(to / 100)}`) }, signal), took = (performance.now() - began) / 1000
      // The beep is 50 ms at half the full loudness, so each second has five loud steps of 0.125 and 95 quiet ones.
      let loud = 0, quiet = 0, off = 0
      const lasts = Math.floor(all.length / 100)
      if (again) for (let s = 1; s < lasts - 1; s++) for (let i = 0; i < 100; i++) { const x = all[s * 100 + i]!; if (i < 5) { loud += x; if (x < 0.06) off++ } else { quiet = Math.max(quiet, i > 8 && i < 96 ? x : 0) } }
      return { ok: !off && quiet < 0.01, numbers: { steps: all.length, took, first, read: h.read() - index, loud: loud / Math.max(1, (lasts - 2) * 5), quiet, off, some: Array.from(all.subarray(100, 112), (x) => +x.toFixed(4)) },
        words: `Measured ${clock(all.length / 100)} of sound in ${clock(took)}, the first minute after ${ms(first)}, and read ${mb(h.read() - index)} for it.${again ? ` ${off ? `${off} steps are too quiet` : "Every beep is where it belongs"}.` : ""}` }
    })
  })))
}

// ---------------------------------------------------------------- losing the decoder, and long use

/** The same file from an address instead of from the disk: pictures, small pictures and sound have to come out the same. */
export const remote = async (args: { url: string; size: number }): Promise<Answer> => {
  const { source: own, file } = need(), from = { url: args.url, size: file.size, name: file.name, headers: { "x-scar-key": "test" } }
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const began = performance.now(), s = yield* open(from), h = yield* openSound(from), mine = yield* openSound(file)
    const first = yield* s.picture(0); drop(first)
    const opened = performance.now() - began
    return yield* Effect.promise(async () => {
      let wrong = 0
      const took: number[] = []
      for (let i = 0; i < 20; i++) { const t = own.facts.length * ((i * 0.381966) % 1), a = performance.now(), f = await picture(s, t); took.push(performance.now() - a); if (again && await read(f) !== expected(own, t)) wrong++; drop(f) }
      const a = await h.sound(1000, 48000, 48000), b = await mine.sound(1000, 48000, 48000), same = a[0].every((x, i) => x === b[0][i])
      const at = performance.now(), all = await h.levels(), heard = (performance.now() - at) / 1000
      const j = spread(took)
      return { ok: !wrong && same, numbers: { opened, wrong, same, jumps: j, heard, steps: all.length }, words: `From an address the first picture takes ${ms(opened)} and a jump ${ms(j.middle)}. ${wrong ? `${wrong} of 20 pictures are wrong` : "All 20 pictures are right"}, and the sound is ${same ? "the same" : "different"}. Its loudness takes ${clock(heard)}.` }
    })
  })))
}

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
  const dir = await folder(); let gone = 0
  for await (const [name] of dir.entries()) { await dir.removeEntry(name, { recursive: true }).then(() => { gone++ }, () => {}) }
  return { ok: true, numbers: { gone }, words: "Deleted everything this page kept on the device." }
}

// The page for trying this on a real device: one row for each test, and its answer in words. It uses `Media`, as the editor does.

import type { Progress } from "../src/write.ts"
import { Media } from "./loop/media.ts"
import type { Tally } from "./loop/show.ts"
import type { Answer } from "./tests.ts"

type Say = (w: string) => void
/** Gets the function that stops what's running. */
type Job = (stop: () => void) => void

const el = <K extends keyof HTMLElementTagNameMap>(name: K, props: Record<string, unknown> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(name)
  Object.assign(e, props); e.append(...inside)
  return e
}
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E

const NAME = "video.mp4", OUT = "export.mp4"
const results: Record<string, unknown> = { when: new Date().toISOString() }
const query = new URLSearchParams(location.search)
let length = 0, trouble = ""
let ended: ((x: { t: number; over: boolean; tally: Tally }) => void) | undefined
const media = await Media.open({
  canvas: $<HTMLCanvasElement>("screen"), core: "core.wasm", worker: "worker.js",
  ended: (t, how) => ended?.({ t, ...how }), trouble: (w) => { trouble = w.message }
})
Object.assign(window, { results, media })
const test = async (what: string, args: unknown, say?: Say, job?: Job): Promise<Answer> => { const t = media.extra<Answer>("eyes", `t ${what}`, args, say); job?.(t.stop); return t.answer }
const ask = <A>(what: string, args?: unknown) => media.extra<A>("eyes", `t ${what}`, args).answer
const ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`
const spread = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), at = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0; return { middle: at(0.5), most: at(0.95), worst: at(1) } }
const pause = (n: number) => new Promise((r) => setTimeout(r, n))

/** The canvas is as big as it's shown, and never bigger than the video. */
const fit = (width: number) => media.size(Math.min(1, Math.round($("screen").clientWidth * devicePixelRatio) / width))

interface Test { readonly key: string; readonly name: string; readonly button: string; readonly go: (say: Say, job: Job) => Promise<Answer>; readonly all?: boolean; readonly needsVideo?: boolean }

// ---------------------------------------------------------------- playing, scrubbing, exporting

const play = async (clips: number, seconds: number, job: Job): Promise<Answer> => {
  const a = await media.show(await ask<string>("edit", { clips, seconds, title: false }))
  if (!a.ok) throw new Error(a.errors[0]!.message)
  trouble = ""
  if (!query.has("blind")) await ask("watch")
  const over = new Promise<{ t: number; over: boolean; tally: Tally }>((r) => { ended = r })
  await media.play(0); job(() => void media.pause())
  const { tally: { shown, late, busy, cuts, work } } = await over
  await pause(300)
  const seen = query.has("blind") ? { wrongs: 0, which: [], drawn: 0, frames: 0, most: 0 } : await ask<{ wrongs: number; which: string[]; drawn: number; frames: number; most: number }>("watched")
  const g = spread(cuts), w = spread(work)
  return { ok: !trouble && late <= a.frames * 0.01 && g.worst < 60, numbers: { shown, wanted: a.frames, late, busy, cuts: cuts.map((x) => +x.toFixed(1)), work: w, trouble, ...seen },
    words: `Drew ${shown} of ${a.frames} frames over ${cuts.length} cuts. ${late ? `${late} times a picture wasn't ready` : "None came late"}. A new clip came ${ms(g.middle)} after its moment, at worst ${ms(g.worst)}. A frame takes ${ms(w.middle)} to put together, 95 of 100 within ${ms(w.most)}. ${seen.wrongs ? `${seen.wrongs} pictures were off by one or more` : "Each was the picture of its moment"}. At most ${seen.most} decoded pictures were in memory.${trouble ? ` ${trouble}.` : ""}` }
}

/** A finger that sweeps over the whole video, turns round, slows down, and rests eight times. */
const sweep = async (say: Say, job: Job): Promise<Answer> => {
  let stopped = false; job(() => { stopped = true })
  const a = await media.show(JSON.stringify({ clips: [{ src: NAME }] }))
  if (!a.ok) throw new Error(a.errors[0]!.message)
  const exact: number[] = []
  let moves = 0
  for (let i = 0; i < 480 && !stopped; i++) {
    const t = Math.min(length - 0.1, Math.max(0, length * (0.5 - 0.5 * Math.cos(i / 480 * Math.PI * 3)) + Math.sin(i / 7) * 3)), began = performance.now()
    moves++; media.at(t, { moving: true }).then(() => exact.push(performance.now() - began), () => {})
    await pause(16)
    if (i % 60 === 59) { await pause(700); say(`Moved ${moves} times`) }
  }
  await pause(500)
  const e = spread(exact)
  return { ok: exact.length >= 8 && e.most < 1000, numbers: { moves, exact: { count: exact.length, ...e } }, words: `${exact.length} of ${moves} moves showed the exact picture, after ${ms(e.middle)}, 95 of 100 within ${ms(e.most)}. The others showed a small one until the finger had moved on.` }
}

const film = async (seconds: number, codec: "avc" | "hevc", copy: boolean, say: Say, job: Job, fresh = true): Promise<Answer> => {
  const each = Math.min(4, length / 3), doc = await ask<string>("edit", { clips: Math.max(2, Math.round(seconds / each)), seconds: each, title: false }), a = await media.show(doc)
  if (!a.ok) throw new Error(a.errors[0]!.message)
  if (fresh) await (await navigator.storage.getDirectory()).removeEntry(`${OUT}.log`).catch(() => {})
  const began = performance.now()
  let last: (Progress & { frames: number }) | undefined, from = -1
  const x = media.export(OUT, doc, { codec, copy }, (p) => { if (from < 0) from = p.frame; last = p; say(`${Math.round(p.frame / p.frames * 100)} %, ${(p.bytes / 1e6).toFixed(0)} MB, ${((p.frame - from) / a.fps / ((performance.now() - began) / 1000)).toFixed(2)} times real time`) })
  job(x.stop)
  try {
    const r = await x.answer, took = (performance.now() - began) / 1000, did = a.frames - r.resumedAt, speed = did / a.fps / took, hour = 60 / speed
    return { ok: true, numbers: { took, speed, frames: a.frames, ...r },
      words: `Wrote ${a.seconds.toFixed(1)} s of video, ${(r.bytes / 1e6).toFixed(0)} MB, in ${took.toFixed(1)} s: ${speed.toFixed(2)} times real time${r.hardware === "prefer-hardware" ? " with the video chip" : ""}.${r.resumedAt ? ` It carried on at ${(r.resumedAt / a.fps).toFixed(0)} s.` : ""}${r.copied ? ` ${Math.round(r.copied / a.frames * 100)} % was copied as it was filmed.` : ""} An hour would take ${Math.round(hour)} min. For each picture it waited ${ms(r.picture / did)} for decoding and drawing and ${ms(r.encoder / did)} for the encoder.` }
  } catch (e) {
    if ((e as { reason?: string }).reason !== "stopped") throw e
    return { ok: true, numbers: { stoppedAt: last?.frame ?? 0 }, words: `Stopped at ${((last?.frame ?? 0) / a.fps).toFixed(1)} s. "Carry on" goes on from the last whole two seconds, also after closing the page.` }
  }
}

/** Both sides of a cut, over and over, as while trimming. */
const pairs = async (): Promise<Answer> => {
  const took: number[] = [], one: number[] = []
  let missing = 0
  for (let i = 0; i < 30; i++) {
    const a = length * 0.2 + i / 30, b = length * 0.7 - i / 30, began = performance.now()
    const p = await media.pictures([{ name: NAME, t: a }, { name: NAME, t: b }], 480)
    took.push(performance.now() - began); if (p.some((x) => !x)) missing++; for (const x of p) x?.close()
  }
  for (let i = 0; i < 10; i++) { const began = performance.now(); for (const x of await media.pictures([{ name: NAME, t: length * 0.4 + i * 7 }], 480)) x?.close(); one.push(performance.now() - began) }
  const t = spread(took), o = spread(one)
  return { ok: !missing, numbers: { both: t, jump: o, missing }, words: `Two exact pictures at once take ${ms(t.middle)} while a cut is dragged, one side forwards and the other backwards, 95 of 100 within ${ms(t.most)}. A jump somewhere else takes ${ms(o.middle)}.${missing ? ` ${missing} were missing.` : ""}` }
}

// ---------------------------------------------------------------- what only a page knows

const support = async (): Promise<Answer> => {
  const a = await ask<Answer>("support")
  const share = (() => { try { return navigator.canShare?.({ files: [new File(["x"], "x.mp4", { type: "video/mp4" })] }) ?? false } catch { return false } })()
  const more = { "pick a place to save": "showSaveFilePicker" in window, "share a file": share, "keep the screen on": "wakeLock" in navigator, "keep files for good": await navigator.storage.persisted?.() ?? false, "measure memory": crossOriginIsolated }
  return { ...a, numbers: { ...a.numbers, ...more, screen: `${screen.width}x${screen.height}@${devicePixelRatio}` }, words: `${a.words} ${Object.entries(more).map(([k, v]) => `${k[0]!.toUpperCase()}${k.slice(1)}: ${v ? "yes" : "no"}`).join(". ")}.` }
}

const weigh = async () => {
  const p = performance as unknown as { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> }
  const all = crossOriginIsolated && p.measureUserAgentSpecificMemory ? await Promise.race([p.measureUserAgentSpecificMemory().then((m) => m.bytes, () => undefined), new Promise<undefined>((r) => setTimeout(r, 45000))]) : undefined
  return { all: all ?? (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize, ...await ask<{ frames: number; mostFrames: number; heap?: number }>("memory") }
}

/** Everything a person does while editing, over and over, with the memory after each round. */
const use = async (minutes: number, say: Say, job: Job): Promise<Answer> => {
  const rounds: { at: number; all?: number | undefined; frames: number; heap?: number | undefined }[] = [], began = performance.now(), problems: string[] = []
  let n = 0, stopped = false
  const own: Job = (stop) => job(() => { stopped = true; stop() })
  const step = async (what: () => Promise<Answer>) => { if (stopped) return; try { const a = await what(); if (!a.ok) problems.push(a.words) } catch (e) { if (!stopped) problems.push((e as Error).message) } }
  while (!stopped && performance.now() - began < minutes * 60000) {
    n++
    await step(() => sweep(() => {}, own)); await step(() => play(6, 1.5, own)); await step(() => test("exact", { places: 4 }, undefined, own)); await step(() => film(6, "avc", true, () => {}, own))
    const m = await weigh(); rounds.push({ at: (performance.now() - began) / 1000, ...m })
    say(`Round ${n}, ${Math.round((performance.now() - began) / 6000) / 10} of ${minutes} minutes${m.all ? `, ${Math.round(m.all / 1e6)} MB` : ""}, ${m.frames} pictures open`)
  }
  const from = rounds[0]?.all, to = rounds.at(-1)?.all, left = rounds.at(-1)?.frames ?? 0
  return { ok: !problems.length && left <= 12, numbers: { rounds, problems: problems.slice(0, 10) }, words: `${n} rounds of scrubbing, playing, jumping and exporting in ${Math.round((performance.now() - began) / 60000)} minutes. ${problems.length ? `${problems.length} of ${n * 4} steps had a problem, the first: ${problems[0]}` : "No step failed."} ${from && to ? `The page's memory was ${Math.round(from / 1e6)} MB after the first round and ${Math.round(to / 1e6)} MB after the last, without decoded pictures.` : "This browser doesn't tell how much memory the page uses."} ${left} pictures were left open.` }
}

/** Exports while the person is away, to see what the system lets it do. */
const away = async (say: Say, job: Job): Promise<Answer> => {
  const seen: { at: number; hidden: boolean }[] = [], beats: { at: number; frame: string }[] = []
  const watch = () => seen.push({ at: performance.now(), hidden: document.hidden })
  document.addEventListener("visibilitychange", watch)
  let stop = () => {}
  const answer = film(120, "avc", false, (w) => { beats.push({ at: performance.now(), frame: w }); say(`Go to another app for half a minute, then come back. ${w}`) }, (x) => { stop = x; job(x) })
  let error = ""
  await Promise.race([answer.catch((e: Error) => { error = e.message }), new Promise<void>((r) => { const look = setInterval(() => { const b = seen.findLast((s) => !s.hidden); if (seen.some((s) => s.hidden) && b && performance.now() - b.at > 3000) { clearInterval(look); r() } }, 300) })])
  stop()
  document.removeEventListener("visibilitychange", watch)
  const left = seen.find((s) => s.hidden), back = seen.findLast((s) => !s.hidden)
  if (!left || !back) return { ok: false, numbers: { seen }, words: error || "The page was never hidden, so there's nothing to tell." }
  const during = beats.filter((b) => b.at > left.at && b.at < back.at), gone = (back.at - left.at) / 1000
  const pct = (w?: string) => Number.parseFloat(w ?? "0")
  await answer.catch(() => {})
  const lost = await ask<Answer>("lose")
  return { ok: !error && lost.ok, numbers: { gone, beats: during.length, before: beats.findLast((b) => b.at <= left.at)?.frame, after: beats.findLast((b) => b.at <= back.at)?.frame, error, lost: lost.numbers },
    words: `You were away for ${Math.round(gone)} s. The export ${error ? `broke off: ${error}` : during.length > gone * 0.2 ? `went on, from ${pct(beats.findLast((b) => b.at <= left.at)?.frame)} to ${pct(beats.findLast((b) => b.at <= back.at)?.frame)} %` : "stood still and went on when you came back"}. ${lost.words}` }
}

// ---------------------------------------------------------------- the rows

const video = async (file: File, repeat: number, say?: Say) => {
  say?.("Reading the index")
  const began = performance.now(), k = await media.file(NAME, file), a0 = await media.show(JSON.stringify({ clips: [{ src: NAME }] }))
  if (!a0.ok) throw new Error(a0.errors[0]!.message)
  length = k.facts.seconds!
  await fit(k.facts.width!); await media.at(0)
  const a = await ask<Answer>("about", { repeat, took: performance.now() - began })
  $<HTMLInputElement>("finger").disabled = false
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-video]")) b.disabled = false
  return a
}

const choice = (label: string, options: [string, string][]) => { const s = el("select", { ariaLabel: label }); s.append(...options.map(([v, t]) => new Option(t, v))); return s }
const minutes = choice("Length", [["60", "60 minutes"], ["10", "10 minutes"], ["1", "1 minute"]])
const kind = choice("Kind", [["2160 30 avc", "4K, 30 fps, H.264"], ["2160 60 avc", "4K, 60 fps, H.264"], ["2160 30 hevc", "4K, 30 fps, HEVC"], ["1080 30 avc", "1080p, 30 fps, H.264"]])
const picker = el("input", { type: "file", accept: "video/*,.mkv" })
const codec = choice("Write", [["avc", "H.264"], ["hevc", "HEVC"]])
const how = choice("Untouched clips", [["encode", "Encode everything"], ["copy", "Copy what isn't changed"]])
const span = choice("Length of the export", [["20", "20 seconds"], ["120", "2 minutes"], ["600", "10 minutes"], ["3600", "60 minutes"]])

const tests: (Test & { extra?: Node[] })[] = [
  { key: "support", name: "What this browser can do", button: "Check", all: true, go: support },
  { key: "make", name: "Test video, made on this device", button: "Make", extra: [minutes, kind], go: async (say, job) => {
    const [height, fps, c] = kind.value.split(" ")
    const a = await test("make", { minutes: +minutes.value, height: +height!, fps: +fps!, codec: c }, say, job) as Answer & { name: string }, o = await video(await Media.exported(a.name), 8, say)
    results["open"] = o
    return { ...a, words: `${a.words} ${o.words}` }
  } },
  { key: "open", name: "Your own video", button: "Open", extra: [], go: async (say) => { const f = picker.files?.[0]; if (!f) throw new Error("Choose a video first."); return video(f, Number(query.get("repeat") ?? 8), say) } },
  { key: "exact", name: "The exact picture for any moment", button: "Test", all: true, needsVideo: true, go: async (say, job) => { return test("exact", { places: 12 }, say, job) } },
  { key: "decoding", name: "Decoding speed", button: "Test", all: true, needsVideo: true, go: async (say, job) => { return test("decoding", null, say, job) } },
  { key: "previews", name: "Small pictures for scrubbing", button: "Make for 30 s", all: true, needsVideo: true, go: async (say, job) => { return test("previews", { seconds: Number(query.get("previews") ?? 30) }, say, job) } },
  { key: "sweep", name: "Scrubbing", button: "Test", all: true, needsVideo: true, go: async (say, job) => { return sweep(say, job) } },
  { key: "play", name: "Playing across cuts, with sound", button: "Play", all: true, needsVideo: true, go: (say, job) => { say("Getting ready"); return play(12, 2.5, job) } },
  { key: "loudness", name: "Loudness of the whole sound", button: "Measure", all: true, needsVideo: true, go: (say, job) => test("loudness", null, say, job) },
  { key: "pairs", name: "Two exact pictures at once", button: "Test", all: true, needsVideo: true, go: pairs },
  { key: "export", name: "Export", button: "Start", all: true, needsVideo: true, extra: [span, codec, how], go: (say, job) => film(+span.value, codec.value as "avc", how.value === "copy", say, job) },
  { key: "resume", name: "Export after a stop", button: "Carry on", needsVideo: true, go: (say, job) => film(+span.value, codec.value as "avc", how.value === "copy", say, job, false) },
  { key: "check", name: "The exported file", button: "Check", all: true, needsVideo: true, go: (say, job) => test("check", { name: OUT }, say, job) },
  { key: "save", name: "The exported file, out of the browser", button: "Save", needsVideo: true, go: async () => {
    const f = await Media.exported(OUT).catch(() => { throw new Error("Export something first.") })
    const film = new File([f], "scar-test.mp4", { type: "video/mp4" })
    if (/Android|iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [film] })) { await navigator.share({ files: [film] }); return { ok: true, numbers: { by: "share" }, words: "Handed to the share sheet." } }
    const url = URL.createObjectURL(film); el("a", { href: url, download: film.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000)
    return { ok: true, numbers: { by: "download" }, words: "Downloaded." }
  } },
  ...(query.has("remote") ? [{ key: "remote", name: "The same file from an address", button: "Test", needsVideo: true, go: () => test("remote", { url: new URL(query.get("remote")!, location.href).href }) }] : []),
  { key: "lose", name: "When the decoder is taken away", button: "Test", all: true, needsVideo: true, go: () => ask<Answer>("lose") },
  { key: "away", name: "While you're in another app", button: "Start", needsVideo: true, go: away },
  { key: "use", name: "Ten minutes of use", button: "Start", needsVideo: true, go: (say, job) => use(Number(query.get("use") ?? 10), say, job) },
  { key: "dropPreviews", name: "Small pictures on this device", button: "Delete", go: () => ask<Answer>("dropPreviews") },
  { key: "clean", name: "Files this page made", button: "Delete", go: async () => { const a = await ask<Answer>("clean"); $<HTMLInputElement>("finger").disabled = true; for (const b of document.querySelectorAll<HTMLButtonElement>("[data-video]")) b.disabled = true; return a } }
]

let busy = false
const rows = new Map<string, () => Promise<void>>()
const list = $("tests")
const everything = el("button", { textContent: "Run all", className: "main", disabled: true }); everything.dataset["video"] = ""
everything.onclick = async () => { everything.disabled = true; for (const t of tests) if (t.all) await rows.get(t.key)!(); everything.disabled = false }

for (const t of tests) {
  const words = el("p"), button = el("button", { textContent: t.button, disabled: !!t.needsVideo }), stop = el("button", { textContent: "Stop", className: "ghost", hidden: true })
  button.id = `do-${t.key}`; words.id = `said-${t.key}`; stop.id = `stop-${t.key}`; words.hidden = true
  words.setAttribute("aria-live", "polite")
  if (t.needsVideo) button.dataset["video"] = ""
  const go = async () => {
    if (busy) return
    busy = true; button.hidden = true; stop.hidden = false; stop.disabled = true; words.hidden = false; words.className = ""; words.textContent = "Working"
    let lock: WakeLockSentinel | undefined
    try { lock = await navigator.wakeLock?.request("screen") } catch { /* not allowed while hidden or low on battery */ }
    try {
      const a = await t.go((w) => { words.textContent = w }, (halt) => { stop.disabled = false; stop.onclick = halt })
      results[t.key] = a; words.textContent = a.words; words.className = a.ok ? "good" : "bad"
    } catch (e) { results[t.key] = { ok: false, words: String(e) }; words.textContent = (e as Error).message; words.className = (e as Error).message === "Stopped" ? "" : "bad" }
    finally { void lock?.release(); busy = false; button.hidden = false; stop.hidden = true }
  }
  rows.set(t.key, go); button.onclick = go
  const does = el("div", { className: "do" }, ...(t.extra ?? []))
  if (t.key === "open") { button.hidden = true; const l = el("label", { className: "file" }, picker, "Choose"); picker.onchange = go; does.append(l); button.remove(); does.append(stop) } else does.append(stop, button)
  list.append(el("li", {}, el("div", { className: "row" }, el("span", { textContent: t.name }), does), words))
}
list.children[2]!.after(el("li", {}, el("div", { className: "row" }, el("span", { textContent: "All the tests below that need nobody" }), everything)))

const finger = $<HTMLInputElement>("finger")
finger.oninput = () => { if (busy) return; const t = +finger.value * length; $("at").textContent = `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`; void media.at(t, { moving: true }).catch(() => {}) }

$("copy").onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(results, null, 1)); $("copy").textContent = "Copied"; setTimeout(() => { $("copy").textContent = "Copy results" }, 1500) }

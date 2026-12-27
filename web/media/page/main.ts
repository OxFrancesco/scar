// The page for trying this on a real device: one row for each test, and its answer in words.

import type { Answer } from "./tests.ts"

const worker = new Worker("worker.js", { type: "module" })
/** Sound has a worker of its own. */
const ears = new Worker("worker.js", { type: "module" })
const waiting = new Map<number, { done: (v: never) => void; failed: (e: Error) => void; say?: ((w: string) => void) | undefined }>()
let ids = 0
const tell = (what: string, args?: unknown, say?: (w: string) => void, move: Transferable[] = [], to = worker) => {
  const id = ++ids
  const answer = new Promise<never>((done, failed) => { waiting.set(id, { done, failed, say }); to.postMessage({ id, do: what, args }, move) })
  return { id, answer }
}
const ask = <A>(what: string, args?: unknown, say?: (w: string) => void, move?: Transferable[]): Promise<A> => tell(what, args, say, move).answer
const hear = <A>(what: string, args?: unknown): Promise<A> => tell(what, args, undefined, [], ears).answer
worker.onmessage = ears.onmessage = ({ data }: MessageEvent) => {
  const w = waiting.get(data.id)
  if (!w) return
  if ("say" in data) return w.say?.(data.say)
  waiting.delete(data.id)
  "error" in data ? w.failed(new Error(data.error)) : w.done(data.done as never)
}
worker.onerror = ears.onerror = (e) => { for (const w of waiting.values()) w.failed(new Error(`The worker broke: ${e.message}`)); waiting.clear() }

const el = <K extends keyof HTMLElementTagNameMap>(name: K, props: Record<string, unknown> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(name)
  Object.assign(e, props); e.append(...inside)
  return e
}
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E

const canvas = $<HTMLCanvasElement>("screen").transferControlToOffscreen()
void ask("screen", canvas, undefined, [canvas])

const results: Record<string, unknown> = { when: new Date().toISOString() }
Object.assign(window, { results })
let length = 0

interface Test { readonly key: string; readonly name: string; readonly button: string; readonly go: (say: (w: string) => void, job: (id: number) => void) => Promise<Answer>; readonly all?: boolean; readonly needsVideo?: boolean }

// ---------------------------------------------------------------- playing with sound

/** Plays the prepared cuts. Sound is laid out one second at a time to the exact sample, and its clock is what the pictures follow. */
let context: AudioContext | undefined
const play = async (clips: number, seconds: number, job: (id: number) => void): Promise<Answer> => {
  context ??= new AudioContext({ latencyHint: "playback" })
  const ctx = context
  // Without a way to play sound, such as no speaker, the pictures follow the page's own clock.
  await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))])
  const silent = ctx.state !== "running"
  const { length } = await ask<{ length: number }>("prepare", { clips, seconds, blind: new URLSearchParams(location.search).has("blind") })
  await hear("prepareSound", { clips, seconds })
  const rate = ctx.sampleRate, total = Math.ceil(length * rate)
  let next = 0, start = 0, late = 0, over = false
  const nodes = new Set<AudioBufferSourceNode>()
  const lay = async () => {
    const first = next, count = Math.min(rate, total - first); next += count
    const [l, r] = await hear<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]>("block", { first, count, rate })
    const b = ctx.createBuffer(2, count, rate); b.copyToChannel(l, 0); b.copyToChannel(r, 1)
    return { b, first }
  }
  const put = ({ b, first }: { b: AudioBuffer; first: number }) => {
    const n = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination)
    const at = start + first / rate
    if (at < ctx.currentTime) late++
    n.start(at, 0); nodes.add(n); n.onended = () => nodes.delete(n)
  }
  const ready = [await lay(), await lay()]
  start = Math.ceil((ctx.currentTime + 0.1) * rate) / rate
  const began = performance.now() + 100
  if (!silent) ready.forEach(put)
  // What's heard now is behind what's been handed over, by the time the sound takes to the speaker.
  const tick = () => {
    if (silent) return worker.postMessage({ id: 0, do: "clock", args: { audible: 0, now: performance.timeOrigin + began } })
    const o = ctx.getOutputTimestamp?.()
    const [heard, now] = o?.performanceTime && o.contextTime ? [o.contextTime, o.performanceTime] : [ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0), performance.now()]
    worker.postMessage({ id: 0, do: "clock", args: { audible: heard - start, now: performance.timeOrigin + now } })
  }
  tick()
  const beat = setInterval(tick, 100)
  void (async () => { while (!silent && !over && next < total) { if (next / rate - (ctx.currentTime - start) < 3) put(await lay()); else await new Promise((r) => setTimeout(r, 100)) } })()
  try {
    const t = tell("run"); job(t.id)
    const a = await t.answer as Answer
    return { ok: a.ok && !late, numbers: { ...a.numbers, lateSound: late, latency: ctx.outputLatency }, words: `${a.words} ${silent ? "This browser played no sound." : late ? `${late} blocks of sound came late.` : "Sound had no gap."}` }
  } finally { over = true; clearInterval(beat); for (const n of nodes) n.stop() }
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
const use = async (minutes: number, say: (w: string) => void, job: (id: number) => void): Promise<Answer> => {
  const rounds: { at: number; all?: number | undefined; frames: number; heap?: number | undefined }[] = [], began = performance.now()
  let bad = 0, n = 0, stopped = false
  const problems: string[] = []
  const step = async (what: () => Promise<Answer>) => { if (stopped) return; try { const a = await what(); if (!a.ok) { bad++; problems.push(a.words) } } catch (e) { if ((e as Error).message === "Stopped.") stopped = true; else { bad++; problems.push(String(e)) } } }
  const run = (what: string, args?: unknown) => { const t = tell(what, args); job(t.id); return t.answer as Promise<Answer> }
  while (!stopped && performance.now() - began < minutes * 60000) {
    n++
    await step(() => run("sweep")); await step(() => play(6, 1.5, job)); await step(() => run("exact", { places: 4 }))
    await step(() => run("export", { seconds: 6, codec: "avc", fresh: true }))
    const m = await weigh(); rounds.push({ at: (performance.now() - began) / 1000, ...m })
    say(`Round ${n}, ${Math.round((performance.now() - began) / 6000) / 10} of ${minutes} minutes${m.all ? `, ${Math.round(m.all / 1e6)} MB` : ""}, ${m.frames} pictures open`)
  }
  const first = rounds[0], last = rounds.at(-1), size = (r?: { all?: number | undefined; heap?: number | undefined }) => r?.all ?? r?.heap
  const from = size(first), to = size(last)
  return { ok: !bad && (last?.frames ?? 0) <= 6, numbers: { rounds, bad, problems: problems.slice(0, 10) }, words: `${n} rounds of scrubbing, playing, jumping and exporting in ${Math.round((performance.now() - began) / 60000)} minutes. ${bad ? `${bad} of ${n * 4} steps had a problem, the first: ${problems[0]}` : "No step failed."} ${from && to ? `The page's memory was ${Math.round(from / 1e6)} MB after the first round and ${Math.round(to / 1e6)} MB after the last, without decoded pictures.` : "This browser doesn't tell how much memory the page uses."} ${last?.frames ?? 0} pictures were left open.` }
}

/** Exports while the person is away, to see what the system lets it do. */
const away = async (say: (w: string) => void, job: (id: number) => void): Promise<Answer> => {
  const seen: { at: number; hidden: boolean }[] = [], beats: { at: number; frame: string }[] = []
  const watch = () => seen.push({ at: performance.now(), hidden: document.hidden })
  document.addEventListener("visibilitychange", watch)
  const t = tell("export", { seconds: 120, codec: "avc", fresh: true }, (w) => { beats.push({ at: performance.now(), frame: w }); say(`Go to another app for half a minute, then come back. ${w}`) }); job(t.id)
  let error = ""
  await Promise.race([t.answer.catch((e: Error) => { error = e.message }), new Promise<void>((r) => { const look = setInterval(() => { const b = seen.findLast((s) => !s.hidden); if (seen.some((s) => s.hidden) && b && performance.now() - b.at > 3000) { clearInterval(look); r() } }, 300) })])
  worker.postMessage({ id: 0, do: "stop", args: t.id })
  document.removeEventListener("visibilitychange", watch)
  const left = seen.find((s) => s.hidden), back = seen.findLast((s) => !s.hidden)
  if (!left || !back) return { ok: false, numbers: { seen }, words: error || "The page was never hidden, so there's nothing to tell." }
  const during = beats.filter((b) => b.at > left.at && b.at < back.at), gone = (back.at - left.at) / 1000
  const pct = (w?: string) => Number.parseFloat(w ?? "0")
  await t.answer.catch(() => {})
  const lost = await ask<Answer>("lose")
  return { ok: !error && lost.ok, numbers: { gone, beats: during.length, before: beats.findLast((b) => b.at <= left.at)?.frame, after: beats.findLast((b) => b.at <= back.at)?.frame, error, lost: lost.numbers },
    words: `You were away for ${Math.round(gone)} s. The export ${error ? `broke off: ${error}` : during.length > gone * 0.2 ? `went on, from ${pct(beats.findLast((b) => b.at <= left.at)?.frame)} to ${pct(beats.findLast((b) => b.at <= back.at)?.frame)} %` : "stood still and went on when you came back"}. ${lost.words}` }
}

// ---------------------------------------------------------------- the rows

const video = async (file: File | string, repeat: number, say?: (w: string) => void) => {
  say?.("Reading the index")
  const a = await ask<Answer>("open", { file, repeat }); await hear("open", { file, repeat })
  length = a.numbers["length"] as number; $<HTMLInputElement>("finger").disabled = false
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-video]")) b.disabled = false
  return a
}

const choice = (label: string, options: [string, string][]) => { const s = el("select", { ariaLabel: label }); s.append(...options.map(([v, t]) => new Option(t, v))); return s }
const minutes = choice("Length", [["60", "60 minutes"], ["10", "10 minutes"], ["1", "1 minute"]])
const kind = choice("Kind", [["2160 30 avc", "4K, 30 fps, H.264"], ["2160 60 avc", "4K, 60 fps, H.264"], ["2160 30 hevc", "4K, 30 fps, HEVC"], ["1080 30 avc", "1080p, 30 fps, H.264"]])
const picker = el("input", { type: "file", accept: "video/*,.mkv" })
const codec = choice("Write", [["avc", "H.264"], ["hevc", "HEVC"]])
const span = choice("Length of the export", [["20", "20 seconds"], ["120", "2 minutes"], ["600", "10 minutes"], ["3600", "60 minutes"]])

const tests: (Test & { extra?: Node[] })[] = [
  { key: "support", name: "What this browser can do", button: "Check", all: true, go: support },
  { key: "make", name: "Test video, made on this device", button: "Make", extra: [minutes, kind], go: async (say, job) => {
    const [height, fps, c] = kind.value.split(" ")
    const t = tell("make", { minutes: +minutes.value, height: +height!, fps: +fps!, codec: c }, say); job(t.id)
    const a = await t.answer as Answer & { name: string }, o = await video(a.name, 8, say)
    results["open"] = o
    return { ...a, words: `${a.words} ${o.words}` }
  } },
  { key: "open", name: "Your own video", button: "Open", extra: [], go: async (say) => { const f = picker.files?.[0]; if (!f) throw new Error("Choose a video first."); return video(f, Number(new URLSearchParams(location.search).get("repeat") ?? 8), say) } },
  { key: "exact", name: "The exact picture for any moment", button: "Test", all: true, needsVideo: true, go: async (say, job) => { const t = tell("exact", { places: 12 }, say); job(t.id); return t.answer } },
  { key: "decoding", name: "Decoding speed", button: "Test", all: true, needsVideo: true, go: async (say, job) => { const t = tell("decoding", null, say); job(t.id); return t.answer } },
  { key: "previews", name: "Small pictures for scrubbing", button: "Make for 30 s", all: true, needsVideo: true, go: async (say, job) => { const t = tell("previews", { seconds: Number(new URLSearchParams(location.search).get("previews") ?? 30) }, say); job(t.id); return t.answer } },
  { key: "sweep", name: "Scrubbing", button: "Test", all: true, needsVideo: true, go: async (say, job) => { const t = tell("sweep", null, say); job(t.id); return t.answer } },
  { key: "play", name: "Playing across cuts, with sound", button: "Play", all: true, needsVideo: true, go: (say, job) => { say("Getting ready"); return play(12, 2.5, job) } },
  { key: "sound", name: "Sound across cuts", button: "Test", all: true, needsVideo: true, go: (say) => { say("Listening"); return hear<Answer>("sound") } },
  { key: "export", name: "Export", button: "Start", all: true, needsVideo: true, extra: [span, codec], go: async (say, job) => { const t = tell("export", { seconds: +span.value, codec: codec.value, fresh: true }, say); job(t.id); return t.answer } },
  { key: "resume", name: "Export after a stop", button: "Carry on", needsVideo: true, go: async (say, job) => { const t = tell("export", { seconds: +span.value, codec: codec.value, fresh: false }, say); job(t.id); return t.answer } },
  { key: "check", name: "The exported file", button: "Check", all: true, needsVideo: true, go: async (say, job) => { const t = tell("check", null, say); job(t.id); return t.answer } },
  { key: "save", name: "The exported file, out of the browser", button: "Save", needsVideo: true, go: async () => {
    const f = await ask<File | undefined>("exported"); if (!f) throw new Error("Export something first.")
    const film = new File([f], "scar-test.mp4", { type: "video/mp4" })
    if (/Android|iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [film] })) { await navigator.share({ files: [film] }); return { ok: true, numbers: { by: "share" }, words: "Handed to the share sheet." } }
    const url = URL.createObjectURL(film); el("a", { href: url, download: film.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000)
    return { ok: true, numbers: { by: "download" }, words: "Downloaded." }
  } },
  { key: "lose", name: "When the decoder is taken away", button: "Test", all: true, needsVideo: true, go: () => ask<Answer>("lose") },
  { key: "away", name: "While you're in another app", button: "Start", needsVideo: true, go: away },
  { key: "use", name: "Ten minutes of use", button: "Start", needsVideo: true, go: (say, job) => use(Number(new URLSearchParams(location.search).get("use") ?? 10), say, job) },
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
      const a = await t.go((w) => { words.textContent = w }, (id) => { stop.disabled = false; stop.onclick = () => worker.postMessage({ id: 0, do: "stop", args: id }) })
      results[t.key] = a; words.textContent = a.words; words.className = a.ok ? "good" : "bad"
    } catch (e) { results[t.key] = { ok: false, words: String(e) }; words.textContent = (e as Error).message; words.className = (e as Error).message === "Stopped." ? "" : "bad" }
    finally { void lock?.release(); busy = false; button.hidden = false; stop.hidden = true }
  }
  rows.set(t.key, go); button.onclick = go
  const does = el("div", { className: "do" }, ...(t.extra ?? []))
  if (t.key === "open") { button.hidden = true; const l = el("label", { className: "file" }, picker, "Choose"); picker.onchange = go; does.append(l); button.remove(); does.append(stop) } else does.append(stop, button)
  list.append(el("li", {}, el("div", { className: "row" }, el("span", { textContent: t.name }), does), words))
}
list.children[2]!.after(el("li", {}, el("div", { className: "row" }, el("span", { textContent: "All the tests below that need nobody" }), everything)))

const finger = $<HTMLInputElement>("finger")
finger.oninput = () => { if (busy) return; const t = +finger.value * length; $("at").textContent = `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`; void ask("scrub", { t, at: performance.timeOrigin + performance.now() }).catch(() => {}) }

$("copy").onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(results, null, 1)); $("copy").textContent = "Copied"; setTimeout(() => { $("copy").textContent = "Copy results" }, 1500) }

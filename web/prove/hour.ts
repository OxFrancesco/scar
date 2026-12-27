// hour.ts: editing an hour of talk by its 9,000 words, in 500 clips. How long a strike takes until the next frame's list is there, and how much memory.
import { browse, serve } from "./serve"

const words = "we built this because every other tool made us wait and nobody wants to wait for a preview when the idea is still warm so here is what changed".split(" ")
let seed = 7
const roll = () => (seed = seed * 16807 % 2147483647) / 2147483647
const said: Array<{ text: string; start: number; end: number; type: string }> = []
let at = 0.5
for (let i = 0; i < 9000; i++) {
  const w = words[i % words.length]!, long = 0.12 + w.length * 0.04, end = i % 12 === 11
  said.push({ text: i % 97 === 50 ? "um" : `${w}${end ? "." : ""}`, start: +at.toFixed(3), end: +(at + long).toFixed(3), type: "word" })
  at += long + 0.04 + (end ? 0.5 + roll() * 0.6 : roll() * 0.1)
}
// Stretched to an hour.
const k = 3598 / at
for (const w of said) { w.start = +(w.start * k).toFixed(3); w.end = +(w.end * k).toFixed(3) }
const clips = Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, src: "talk.mp4", in: +(i * 7.2).toFixed(3), out: +((i + 1) * 7.2).toFixed(3), ...(i % 9 === 0 ? { zoom: 1.12 } : {}) }))
const layers = [{ id: "said", type: "captions", src: "said.json", of: "talk.mp4", active: "#ffd400", outline: 8, pop: 0.1 }, ...Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, type: "text", text: `Point ${i + 1}`, clip: `c${i * 12}`, start: 1, end: 3, at: "top" }))]
const doc = JSON.stringify({ size: [1080, 1920], fps: 30, clips, layers })

const { server, url } = await serve("/"), { browser, tab } = await browse(url)
if (process.env.SLOW) await (await tab.context().newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: +process.env.SLOW })
const cdp = process.env.PROFILE ? await tab.context().newCDPSession(tab) : undefined
if (cdp) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 100 }) }
if (cdp) await tab.exposeFunction("profile", async (on: boolean) => { if (on) return cdp.send("Profiler.start"); const { profile } = await cdp.send("Profiler.stop"), self = new Map<string, number>(), by = new Map(profile.nodes.map((n) => [n.id, n.callFrame.functionName])); profile.samples!.forEach((id, i) => { const k = by.get(id)!; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas![i]!) }); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 24)) console.log((v / 1000).toFixed(1).padStart(8), k.slice(0, 110)) })
const r = await tab.evaluate(async ([doc, said]) => {
  const stats = (v: Array<number>) => { const s = [...v].sort((a, b) => a - b), at = (p: number) => +s[Math.min(Math.floor(p * s.length), s.length - 1)]!.toFixed(1); return `${at(0.5)} ms, 95% under ${at(0.95)}, at most ${at(1)}` }
  const time = <A,>(f: () => A): [number, A] => { const a = performance.now(), x = f(); return [performance.now() - a, x] }
  const core = await page.make(await WebAssembly.compile(await (await fetch("/core.wasm")).arrayBuffer()))
  core.facts("talk.mp4", { kind: "video", width: 3840, height: 2160, codec: "h264", fps: 30, seconds: 3600, sound: { codec: "aac", channels: 2, rate: 48000, seconds: 3600 } })
  core.file("said.json", new TextEncoder().encode(said))
  const font = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
  core.file(font, new Uint8Array(await (await fetch(`/file?${encodeURIComponent(font)}`)).arrayBuffer()))
  const loud = new Float32Array(360000).fill(1e-6), all = JSON.parse(said).words as Array<{ start: number; end: number }>
  for (const w of all) for (let i = Math.round(w.start * 100); i < w.end * 100; i++) loud[i] = 0.02
  core.levels("talk.mp4", loud)
  const [first, a] = time(() => core.load(doc))
  if (!a.ok) return { errors: a.errors.slice(0, 5) }
  const begun = core.text(), [text, t] = time(() => core.words()), again = stats(Array.from({ length: 20 }, () => time(() => core.words())[0])), [look, finds] = time(() => core.finds(0))
  const strike: Array<number> = [], undo: Array<number> = [], restore: Array<number> = [], read: Array<number> = []
  const spans: Array<[number, number]> = []
  if ("profile" in globalThis) await (globalThis as unknown as { profile: (on: boolean) => Promise<void> }).profile(true)
  for (let i = 0; i < 60; i++) {
    const w = (i * 1471) % 8900, span: [number, number] = [w, w + i % 9]
    if (spans.some(([x, y]) => span[0] <= y + 1 && span[1] >= x - 1)) continue
    spans.push(span)
    const [ms, x] = time(() => { const x = core.do([page.step.strike("talk.mp4", [span])]); core.frame(5000); return x })
    if (!x.ok) return { errors: x.errors }
    strike.push(ms); read.push(time(() => core.words())[0])
  }
  if ("profile" in globalThis) await (globalThis as unknown as { profile: (on: boolean) => Promise<void> }).profile(false)
  const struck = core.text()
  for (let i = 0; i < spans.length; i++) undo.push(time(() => { core.undo(); core.frame(5000) })[0])
  const undone = core.text() === begun
  for (let i = 0; i < spans.length; i++) core.redo()
  const redone = core.text() === struck
  for (const s of spans) restore.push(time(() => { core.do([page.step.restore("talk.mp4", [s])]); core.frame(5000) })[0])
  return { words: t.length, clips: core.places().clips.length, load: `${first.toFixed(0)} ms`, "all words the first time": `${text.toFixed(1)} ms`, "all words again": again, finds: `${finds.length} in ${look.toFixed(1)} ms`,
    strikes: spans.length, strike: stats(strike), "words after a strike": stats(read), undo: stats(undo), restore: stats(restore), undone, redone, restored: core.text() === begun, memoryMB: +(core.memory / 1048576).toFixed(1) }
}, [doc, JSON.stringify({ words: said })] as const)
console.log(JSON.stringify(r, null, 1))
await browser.close(); server.stop(true)
if (!("undone" in r) || !r.undone || !r.redone || !r.restored) process.exit(1)

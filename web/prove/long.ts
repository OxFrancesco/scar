// long.ts: how long the core takes with 500 clips and 2,000 words of captions, in the browser, and how much memory. No pictures are decoded or drawn here.
import { browse, serve } from "./serve"

const words = "we built this because every other tool made us wait and nobody wants to wait for a preview when the idea is still warm so here is what changed".split(" ")
let seed = 7
const roll = () => (seed = seed * 16807 % 2147483647) / 2147483647
// A talk of 40 minutes with a sentence every dozen words, cut into 440 clips, with 60 cutaways from other files between them.
const said: Array<{ text: string; startMs: number; endMs: number }> = []
let at = 500
for (let i = 0; i < 2000; i++) { const w = words[i % words.length]!, long = 140 + w.length * 45, end = i % 12 === 11; said.push({ text: ` ${w}${end ? "." : ""}`, startMs: Math.round(at), endMs: Math.round(at + long) }); at += long + 40 + (end ? 700 + roll() * 900 : roll() * 120) }
const talk = at / 1000 + 2
const clips: Array<Record<string, unknown>> = []
let t = 0.2
for (let i = 0; i < 500; i++) {
  if (i % 8 === 7) { clips.push({ id: `b${i}`, src: `broll-${i % 9}.mp4`, in: +(roll() * 20).toFixed(2), out: +(22 + roll() * 3).toFixed(2), look: "warm-film", zoom: [{ t: 0, scale: 1 }, { t: 2, scale: 1.2 }] }); continue }
  const long = talk / 440 * (0.7 + roll() * 0.4)
  clips.push({ id: `c${i}`, src: "talk.mp4", in: +t.toFixed(3), out: +(t + long).toFixed(3), ...(i % 5 === 0 ? { zoom: 1.12 } : {}), ...(i % 40 === 0 && i ? { transition: { type: "fade", duration: 0.2 } } : {}) })
  t += long + 0.15
}
const layers: Array<Record<string, unknown>> = [{ id: "said", type: "captions", src: "said.json", of: "talk.mp4", active: "#ffd400", outline: 8, shadow: 10, pop: 0.1 }]
for (let i = 0; i < 40; i++) layers.push({ id: `t${i}`, type: "text", text: `Point number ${i + 1}`, clip: `c${i * 12 + (i * 12 % 8 === 7 ? 1 : 0)}`, at: "top", outline: 6, enter: "rise" })
const doc = JSON.stringify({ size: [1080, 1920], fps: 30, clips, layers, audio: [{ src: "song.mp3", volume: "-17dB", loop: true, fadeOut: 2, duck: true }] })

const { server, url } = await serve("/"), { browser, tab } = await browse(url)
// SLOW=4 makes the processor four times slower, which is roughly a middling phone. It's Chromium's own brake and no phone.
if (process.env.SLOW) await (await tab.context().newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: +process.env.SLOW })
const cdp = process.env.PROFILE ? await tab.context().newCDPSession(tab) : undefined
if (cdp) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 100 }); await cdp.send("Profiler.start") }
const r = await tab.evaluate(async ([doc, said, talk]) => {
  const stats = (v: Array<number>) => { const s = [...v].sort((a, b) => a - b), at = (p: number) => +s[Math.min(Math.floor(p * s.length), s.length - 1)]!.toFixed(2); return { median: at(0.5), p95: at(0.95), most: at(1) } }
  const time = <A,>(f: () => A): [number, A] => { const a = performance.now(), x = f(); return [performance.now() - a, x] }
  const wasm = await (await fetch("/core.wasm")).arrayBuffer()
  const [compile, module] = await (async () => { const a = performance.now(); const m = await WebAssembly.compile(wasm); return [performance.now() - a, m] as const })()
  const make = async () => {
  const core = await page.make(module)
  const video = { kind: "video", width: 3840, height: 2160, codec: "h264", fps: 30 } as const, sound = { codec: "aac", channels: 2, rate: 48000 }
  core.facts("talk.mp4", { ...video, seconds: talk, sound: { ...sound, seconds: talk } })
  for (let i = 0; i < 9; i++) core.facts(`broll-${i}.mp4`, { ...video, seconds: 30, sound: { ...sound, seconds: 30 } })
  core.facts("song.mp3", { kind: "sound", sound: { ...sound, seconds: 180 } })
  core.file("said.json", new TextEncoder().encode(said))
  const font = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
  core.file(font, new Uint8Array(await (await fetch(`/file?${encodeURIComponent(font)}`)).arrayBuffer()))
  const loud = new Float32Array(Math.ceil(talk * 100)); for (let i = 0; i < loud.length; i++) loud[i] = i % 700 < 560 ? 0.01 : 1e-6
  core.levels("talk.mp4", loud); for (let i = 0; i < 9; i++) core.levels(`broll-${i}.mp4`, new Float32Array(3000))
  return core
  }
  const core = await make()
  const [first, a] = time(() => core.load(doc))
  if (!a.ok) return { errors: a.errors.slice(0, 5) }
  const again = stats(Array.from({ length: 10 }, () => time(() => core.load(doc))[0]))
  const [sounds, plays] = time(() => core.sounds())
  const play: Array<number> = [], jump: Array<number> = []
  for (let n = 3000; n < 6000; n++) play.push(time(() => core.frame(n))[0])
  for (let i = 0; i < 400; i++) jump.push(time(() => core.frame((i * 7919) % a.frames))[0])
  // One clip gets longer or shorter near the start, so nearly everything after it moves, and the frame under the playhead is worked out again.
  const edit: Array<number> = [], parts: Array<number> = []
  const outs = JSON.parse(doc).clips as Array<{ out: number }>
  for (let i = 0; i < 60; i++) {
    const k = (i * 37) % 480 + (((i * 37) % 480) % 8 === 7 ? 1 : 0), a0 = performance.now(), x = core.do([["set", `clips[${k}].out`, String(+(outs[k]!.out - 0.1 - (i % 3) * 0.05).toFixed(3))]]), b0 = performance.now()
    if (!x.ok) return { errors: x.errors }
    core.frame(5000)
    parts.push(b0 - a0); edit.push(performance.now() - a0)
  }
  // What the edits left behind has to be what a fresh core makes of the same file.
  const fresh = await make()
  const b = fresh.load(core.text())
  let same = 0
  for (let i = 0; i < 300; i++) { const n = (i * 6151) % b.frames, x = Array.from(core.frame(n)), y = fresh.frame(n); if (x.length === y.length && x.every((v, k) => v === y[k])) same++ }
  return { sameAfterEdits: `${same} of 300`, module: wasm.byteLength, compile: +compile.toFixed(1), frames: a.frames, seconds: a.seconds, first: +first.toFixed(1), again, sounds: +sounds.toFixed(1), plays: plays.length, play: stats(play), jump: stats(jump), set: stats(parts), edit: stats(edit), memoryMB: +(core.memory / 1048576).toFixed(1) }
}, [doc, JSON.stringify(said), talk] as const)
if (cdp) {
  const { profile } = await cdp.send("Profiler.stop"), self = new Map<string, number>(), by = new Map(profile.nodes.map((n) => [n.id, n.callFrame.functionName]))
  profile.samples!.forEach((id, i) => { const k = by.get(id)!; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas![i]!) })
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log((v / 1000).toFixed(1).padStart(8), k.slice(0, 110))
}
console.log(`${(doc.length / 1024).toFixed(0)} KB of timeline`, JSON.stringify(r, null, 1))
await browser.close(); server.stop(true)

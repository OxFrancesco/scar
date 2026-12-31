// bun desk.ts [MIXER.wasm]: how fast the mixing desk is as WebAssembly, in pieces of 128 samples as the thread that plays sound asks for them.
import { Mixer, STRIP } from "../core/mixer.ts"
const m = new Mixer(new WebAssembly.Module(await Bun.file(process.argv[2] ?? `${import.meta.dir}/../build/mixer.wasm`).arrayBuffer())), RATE = 48000
const flat = () => { const s = new Float64Array(STRIP); s[0] = s[2] = 1; return s }
const full = () => { const s = flat(); s[3] = 1; [[5, 80, 0, 1, 24], [2, 200, 4, 1, 12], [1, 900, -5, 2, 12], [1, 3000, 4, 1, 12], [3, 8000, 3, 1, 12], [6, 16000, 0, 1, 24]].forEach((b, i) => s.set(b, 4 + i * 5)); s.set([1, -40, 18, 1.4, 50, 93], 34); s.set([1, 6000, -30, 8], 40); s.set([1, -20, 3, 6, 5, 100, 3], 44); return s }
const main = () => { const s = full(); s.set([1, -1, 100], 51); return s }
const desk = (n: number, one: () => Float64Array, last: () => Float64Array) => Float64Array.from([...Array.from({ length: n }, one), last()].flatMap((x) => [...x]))
for (const [name, d, n] of [["8 tracks, nothing on", desk(8, flat, flat), 8], ["8 tracks, everything on", desk(8, full, main), 8], ["the same while it's turned", desk(8, full, main), 8]] as const) {
  const b = m.board(d, RATE, true), x = new Float32Array(n * 256).map(() => Math.random() * 0.6 - 0.3), all: number[] = [], other = d.slice(); for (let k = 0; k < n; k++) other[k * STRIP] = 0.9
  for (let i = 0; i < 4000; i++) { if (name.includes("turned") && i % 8 === 0) b.set(i % 16 ? d : other); const t = performance.now(); b.run(x, 128); all.push(performance.now() - t) }
  all.splice(0, 500); all.sort((p, q) => p - q); const mean = all.reduce((p, q) => p + q) / all.length
  console.log(`${name}: ${mean.toFixed(3)} ms of the ${(128 / RATE * 1000).toFixed(2)} there are, the slowest 1 % ${all[Math.floor(all.length * 0.99)]!.toFixed(3)}`); b.end()
}
const c = m.cleaning, noise = new Float32Array((c.size + 2 * c.room) * 2).map(() => Math.random() * 0.02 - 0.01); let t = performance.now(); for (let i = 0; i < 3; i++) m.clean(noise, 0, c.size + 2 * c.room, 1); console.log(`noise taken out of ${(c.size / RATE).toFixed(1)} s: ${((performance.now() - t) / 3).toFixed(0)} ms`)
const p = m.pitch(1.5, 0); t = performance.now(); for (let i = 0; i < 10; i++) { p.give(new Float32Array(p.wants(RATE) * 2).map(() => Math.random() - 0.5)); p.take(RATE) } console.log(`another pitch for 1 s: ${((performance.now() - t) / 10).toFixed(0)} ms`)

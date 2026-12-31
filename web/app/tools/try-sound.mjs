// node try-sound.mjs DIR [PART...]: proves that the page sounds like `scar render`, and that the Sound page does what a person tells it, with the mouse and the keys.
// DIR gets the films, the pictures and what was measured. The parts run side by side, each in a browser of its own: `same`, `plain`, `play`, `live`, `mix`,
// `clip`, `record`, `keys`. Needs web/app/dist built with --dev, ffmpeg and out/prove.
import { spawn, spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { studio } from "./pages.mjs"
const root = realpathSync(new URL("../../..", import.meta.url)), [, , out = `${root}/out/sound`, ...asked] = process.argv, RATE = 48000
const wrong = [], say = (ok, what) => { console.log(ok ? "ok  " : "BAD ", what); if (!ok) wrong.push(what) }
const scar = (...a) => { const r = spawnSync(`${root}/edit/scar`, a, { encoding: "utf8" }); if (r.status) throw new Error(`scar ${a.join(" ")}: ${r.stderr}${r.stdout}`); return r.stdout }
const ff = (...a) => { const r = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a], { maxBuffer: 1 << 30 }); if (r.status) throw new Error(String(r.stderr)); return r.stdout }
/** The samples of a file, both sides in turn. */
const samples = (file) => { const b = ff("-i", file, "-f", "f32le", "-ar", String(RATE), "-ac", "2", "-"); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
/** What `scar render` writes for a film. */
const rendered = (film) => { const w = film.replace(/\.json$/, ".native.wav"); scar("render", film, w, "--no-cache", "--load", "full", "--audio-codec", "pcm_f32le"); return samples(w) }
const db = (x) => 20 * Math.log10(x + 1e-12)
/** The largest and the mean difference, in dB, over what both have. */
const apart = (a, b, from = 0, to = Math.min(a.length, b.length)) => { let most = 0, sum = 0, all = 0; for (let i = from; i < to; i++) { const d = Math.abs(a[i] - b[i]); if (d > most) most = d; sum += d * d; all += b[i] * b[i] } return { most: db(most), mean: db(Math.sqrt(sum / (to - from))), loud: db(Math.sqrt(all / (to - from))) } }
const told = (d) => `differs by ${d.most.toFixed(1)} dB at most and ${d.mean.toFixed(1)} dB on average, at a loudness of ${d.loud.toFixed(1)} dB`
/** Loudness and true peak from ffmpeg's own meter. */
const ebu = (file) => { const e = spawnSync("ffmpeg", ["-nostdin", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr, last = (r) => +[...e.matchAll(r)].at(-1)[1]; return { whole: last(/I:\s+(-?[\d.]+) LUFS/g), range: last(/LRA:\s+(-?[\d.]+) LU/g), peak: last(/Peak:\s+(-?[\d.]+) dBFS/g) } }
/** The page's mix as an export has it, asked for in blocks of these sizes. */
const mixed = async (t, from, count, blocks = [24000]) => { const s = await t.evaluate(async ({ from, count, blocks }) => {
  const d = scarSeen.desk, x = new Float32Array(count * 2); d.sound.tell("plays", d.plays()); let at = 0
  for (let i = 0; at < count; i++) { const n = Math.min(blocks[i % blocks.length], count - at), b = await scarSeen.ask(d.sound, "block", { first: from + at, count: n, rate: 48000 }); for (let k = 0; k < n; k++) { x[(at + k) * 2] = b.left[k]; x[(at + k) * 2 + 1] = b.right[k] } at += n }
  let s = ""; const u = new Uint8Array(x.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s)
}, { from, count, blocks }); const b = Buffer.from(s, "base64"); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
/** The thread that plays sound begins with the first press of play, and can only be listened to from then on. */
const warm = async (t) => { const a = Date.now(); await t.keyboard.press("Space"); await t.waitForFunction(() => scarSeen.desk.player.start > 0, null, { timeout: 10000 }); const ms = Date.now() - a; await t.keyboard.press("Space"); await t.waitForTimeout(150); return ms }
/** What the speaker played, and from which sample on. */
const kept = async (t) => { const { at, s } = await t.evaluate(() => { const all = scarSeen.kept.splice(0), n = all.reduce((n, k) => n + k.kept.length, 0), x = new Float32Array(n); let o = 0; for (const k of all) { x.set(k.kept, o); o += k.kept.length } let s = ""; const u = new Uint8Array(x.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return { at: all[0]?.at ?? 0, s: btoa(s) } }); const b = Buffer.from(s, "base64"); return { at, x: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) } }
const settled = async (t) => { await t.waitForFunction(() => scarSeen.desk && [...scarSeen.desk.facts].every(([n, f]) => !(f.sound || f.kind === "sound") || scarSeen.desk.levels.has(n)), null, { timeout: 30000 }); await t.waitForTimeout(200) }

// ---- the films
const d = `${out}/films`; mkdirSync(d, { recursive: true })
for (const f of ["speech.mp4", "a.mp4", "music.mp3", "said.wav"]) copyFileSync(`${root}/out/prove/${f}`, `${d}/${f}`)
ff("-f", "lavfi", "-i", "aevalsrc='0.12*sin(2*PI*220*t)+0.1*sin(2*PI*1370*t)*lt(mod(t,0.5),0.12)|0.12*sin(2*PI*222*t)+0.1*sin(2*PI*2210*t)*lt(mod(t,0.7),0.1)':s=48000:d=12", `${d}/beat.wav`)
ff("-f", "lavfi", "-i", "anoisesrc=a=0.02:c=pink:r=48000:d=12:s=3", "-f", "lavfi", "-i", "aevalsrc='0.25*sin(2*PI*180*t)*lt(mod(t,1.6),0.9)':s=48000:d=12", "-filter_complex", "[0][1]amix=2:normalize=0,aformat=channel_layouts=stereo", `${d}/fan.wav`)
const band = (type, freq, gain = 0, more = {}) => ({ type, freq, gain, ...more }), film = (name, doc) => { const f = `${d}/${name}.json`; writeFileSync(f, JSON.stringify({ size: [640, 360], fps: 30, ...doc })); return f }
const EQ = { bands: [band("high-pass", 90, 0, { slope: 24 }), band("low-shelf", 200, 3), band("bell", 900, -6, { q: 2 }), band("bell", 2500, 4), band("high-shelf", 8000, 3), band("low-pass", 15000, 0, { slope: 18 })] }
const clips = [{ id: "one", src: "speech.mp4", in: 0, out: 3 }, { id: "two", src: "a.mp4", in: 1, out: 4, transition: "fade" }, { id: "three", color: "#234", duration: 2 }]
const audio = [{ id: "beat", src: "beat.wav", volume: 0.8, track: "A1", start: 0.5, end: 7, fadeIn: 1, fadeInCurve: 0.5, fadeOut: 1.5, fadeOutCurve: -0.4, pan: -0.4, levels: [{ t: 2, volume: 1 }, { t: 3, volume: "-14dB" }, { t: 4.5, volume: "2dB" }] }, { id: "fan", src: "fan.wav", track: "A2", start: 1, end: 6.5, pan: 0.3 }]
const tracks = [{ id: "clips", volume: "-2dB", compressor: { threshold: -24, ratio: 3, knee: 6, gain: 3 }, eq: EQ }, { id: "A1", pan: 0.2, volume: "-3dB", gate: { threshold: -30, range: 20, hold: 40, release: 120 }, eq: { bands: [band("bell", 1370, 8, { q: 3 })] } }, { id: "A2", deesser: { freq: 3000, threshold: -50 }, volume: 1.4 }, { id: "V2", volume: 0.7 }, { id: "main", volume: "4dB", limiter: { ceiling: -3 }, eq: { bands: [band("high-shelf", 5000, 2)] } }]
const layers = [{ id: "inset", type: "video", src: "speech.mp4", in: 1, start: 3.5, end: 6, box: "left", volume: 0.6, fadeIn: 0.4 }]
const full = film("full", { clips, layers, audio, tracks }), bare = film("bare", { clips, layers, audio: audio.map(({ pan, levels, fadeInCurve, fadeOutCurve, track, ...a }) => a) })
const fresh = film("fresh", { clips, layers: layers.map((l) => ({ ...l })), audio: [{ id: "beat", src: "beat.wav", volume: 0.8 }, { id: "fan", src: "fan.wav", start: 1, end: 6.5 }] })
const voice = film("voice", { clips: [{ color: "#234", duration: 11 }], audio: [{ id: "fan", src: "fan.wav", denoise: 0.8, end: 11 }, { id: "beat", src: "beat.wav", pitch: 4, start: 0, end: 10, volume: 0.5 }] })
const open = async (f, o = {}) => { const s = await studio(f, o); await settled(s.t); return s }

const PARTS = {
  // Block by block, in odd sizes and from the middle, against the native file.
  same: async () => {
    const s = await open(full), want = rendered(full), n = want.length / 2
    const a = await mixed(s.t, 0, n, [24000, 1024, 48000, 7777]), x = apart(a, want); say(x.most < -40 && x.mean < -60, `the page's mix ${told(x)}`)
    const from = Math.round(3.2 * RATE), b = await mixed(s.t, from, RATE * 2), y = apart(b, want.subarray(from * 2)); say(y.most < -40, `begun in the middle, it ${told(y)}`)
    writeFileSync(`${out}/full.page.f32`, Buffer.from(a.buffer)); ff("-f", "f32le", "-ar", "48000", "-ac", "2", "-i", `${out}/full.page.f32`, "-c:a", "pcm_f32le", `${out}/full.page.wav`)
    const l = await s.t.evaluate(async () => { const d = scarSeen.desk; return scarSeen.ask(d.sound, "whole", { plays: d.plays(), seconds: d.view.seconds }) }), e = ebu(full.replace(/json$/, "native.wav"))
    say(Math.abs(l.whole - e.whole) < 0.15 && Math.abs(l.peak - e.peak) < 0.3, `loudness ${l.whole.toFixed(2)} LUFS and ${l.peak.toFixed(2)} dB true peak, ffmpeg says ${e.whole} and ${e.peak}`); say(e.peak <= -2.8, `the limiter's ceiling of -3 holds: ${e.peak} dB`)
    await s.end(); return s.wrong
  },
  // Without the new settings, and with noise and pitch.
  plain: async () => {
    const s = await open(bare), want = rendered(bare), a = await mixed(s.t, 0, want.length / 2), x = apart(a, want); say(x.most < -40 && x.mean < -60, `without a desk, the page's mix ${told(x)}`); await s.end()
    const v = await open(voice), w = rendered(voice), b = await mixed(v.t, 0, w.length / 2), y = apart(b, w); say(y.most < -60, `noise taken out and another pitch: it ${told(y)}`)
    await v.end(); return [...s.wrong, ...v.wrong]
  },
  // What comes out of the speaker, from the start and from the middle, is the same mix, without holes.
  play: async () => {
    const s = await open(full), { t } = s, want = rendered(full); console.log(`     the first play took ${await warm(t)} ms to be heard`)
    for (const from of [0, 3.3]) {
      await t.evaluate((x) => { scarSeen.desk.seek(x); scarSeen.kept = []; scarSeen.late = 0 }, from); await t.keyboard.press("Space"); await t.waitForFunction(() => scarSeen.desk.player.on); await t.evaluate(() => scarSeen.desk.player.tell({ keep: true })); await t.waitForTimeout(2600); await t.keyboard.press("Space"); await t.waitForTimeout(200)
      const { at, x } = await kept(t), late = await t.evaluate(() => scarSeen.late), skip = 960, y = apart(x.subarray(0, x.length - 4000), want.subarray(at * 2), skip)
      say(x.length > RATE * 2 && y.most < -40, `played from ${from} s, ${(x.length / 2 / RATE).toFixed(1)} s from sample ${at} on: ${told(y)}`); say(!late, `the speaker never waited (${late})`)
    }
    await s.end(); return s.wrong
  },
  // A low tone, because every click stands out of it: starting in the middle, stopping, and turning everything while it plays.
  live: async () => {
    ff("-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*110*t)|0.4*sin(2*PI*110*t)':s=48000:d=20", `${d}/low.wav`)
    const s = await open(film("low", { clips: [{ color: "#234", duration: 18 }], audio: [{ id: "low", src: "low.wav", track: "A1", end: 18 }], tracks: [{ id: "A1", volume: 1 }] })), { t } = s
    await warm(t)
    const jump = (x) => { let most = 0; for (let i = 4; i < x.length; i += 2) most = Math.max(most, Math.abs(x[i] - 2 * x[i - 2] + x[i - 4])); return most }, still = 0.4 * (2 * Math.PI * 110 / RATE) ** 2
    const go = async (from, what) => { await t.evaluate((x) => { scarSeen.desk.seek(x); scarSeen.kept = []; scarSeen.late = 0; scarSeen.desk.play(); scarSeen.desk.player.tell({ keep: true }) }, from); await t.waitForFunction(() => scarSeen.kept.length > 20); await what?.(); await t.waitForTimeout(400); const on = await t.evaluate(() => scarSeen.desk.player.on); await t.evaluate(() => scarSeen.desk.player.stop()); await t.waitForTimeout(150); return { ...await kept(t), on } }
    const turn = (list, while_, every = 16) => t.evaluate(async ({ list, while_, every }) => { const d = scarSeen.desk; d.begin(while_); for (const [address, value] of list) { d.live([["set", address, JSON.stringify(value)]]); await new Promise((r) => setTimeout(r, every)) } d.commit() }, { list, while_, every })
    const loud = (x, a, b) => { let n = 0; for (let i = a * 2; i < b * 2; i++) n = Math.max(n, Math.abs(x[i])); return db(n) }
    const levelsOf = (x) => { const o = []; for (let i = 0; i + 4800 < x.length / 2; i += 9600) o.push(loud(x, i, i + 4800).toFixed(0)); return o.join(" ") }
    const plain = await go(1.2345); say(jump(plain.x) < still * 6, `no click at the start in the middle or at the end: ${(jump(plain.x) / still).toFixed(1)} times the tone's own bend`)
    const fader = await go(2, () => turn(Array.from({ length: 60 }, (_, i) => ["tracks[0].volume", `${(-24 + 24 * Math.cos(i / 9)).toFixed(1)}dB`]), "mix")); say(fader.on && jump(fader.x) < still * 8, `pulling the fader while it plays doesn't stop it or click: ${(jump(fader.x) / still).toFixed(1)}, ${levelsOf(fader.x)}`)
    const mute = await go(3, async () => { await turn([["tracks[0].mute", true]], "mix"); await t.waitForTimeout(400) }); say(jump(mute.x) < still * 8 && loud(mute.x, mute.x.length / 2 - 9600, mute.x.length / 2 - 1000) < -90, `muting is silent without a click: ${(jump(mute.x) / still).toFixed(1)}, then ${loud(mute.x, mute.x.length / 2 - 9600, mute.x.length / 2 - 1000).toFixed(1)} dB`); await turn([["tracks[0].mute", null]], "mix")
    const eq = await go(4, () => turn(Array.from({ length: 40 }, (_, i) => ["tracks[0].eq", { bands: [{ type: "bell", freq: 60 + i * 8, gain: 12, q: 2 }] }]), "mix")); say(jump(eq.x) < still * 40, `dragging an equaliser's point: ${(jump(eq.x) / still).toFixed(1)}`); await turn([["tracks[0].eq", null]], "mix")
    await turn([["tracks[0].volume", 1]], "mix"); const own = await go(5, async () => { await turn([["low.volume", 0.25]], "sound"); await t.waitForTimeout(700) }), n = own.x.length / 2; say(own.on && jump(own.x) < still * 8 && Math.abs(loud(own.x, n - 9600, n - 2000) - db(0.1)) < 0.1, `a sound's own volume changes while it plays: ${(jump(own.x) / still).toFixed(1)}, then ${loud(own.x, n - 9600, n - 2000).toFixed(1)} dB`)
    await s.end(); return s.wrong
  },
}
export { PARTS, apart, audio, clips, d, db, ebu, ff, film, fresh, full, kept, layers, mixed, open, out, rendered, root, samples, say, scar, settled, spawn, told, tracks, wrong, readFileSync, RATE }
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  const names = asked.length ? asked : Object.keys(PARTS), all = await Promise.allSettled(names.map((n) => PARTS[n]()))
  all.forEach((r, i) => { if (r.status === "rejected") say(false, `${names[i]} broke off: ${r.reason?.stack ?? r.reason}`); else for (const e of r.value ?? []) say(false, `${names[i]}: ${e}`) })
  console.log(wrong.length ? `${wrong.length} wrong` : "all good"); process.exit(wrong.length ? 1 : 0)
}

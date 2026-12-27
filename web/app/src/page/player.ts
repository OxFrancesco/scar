// Plays the mix. Sound is laid out half a second at a time to the exact sample, and its clock is what the pictures follow.
import type { Line } from "../services/Stage.ts"
import type { EarsCalls, StageCalls } from "../stage/protocol.ts"
import { Effect } from "effect"
import { dev, seen } from "./looking.ts"

const BLOCK = 0.5, AHEAD = 3
export class Player {
  private context: AudioContext | undefined; private nodes = new Set<AudioBufferSourceNode>(); private run = 0
  private start = 0; private from = 0; private silent = false; private began = 0
  /** Whether it's playing, or about to. */
  on = false
  constructor(private readonly ears: Line<EarsCalls>, private readonly pictures: Line<StageCalls>) {}

  /** Has to be called while a finger is still on the button: browsers let sound begin only then. */
  wake() { this.context ??= new AudioContext({ latencyHint: "interactive" }); void this.context.resume().catch(() => {}) }

  /** The moment that's heard now. What's been handed over takes a while to the speaker. */
  now() {
    if (this.silent) return this.from + (performance.now() - this.began) / 1000
    const c = this.context; if (!c || !this.start) return this.from
    const o = c.getOutputTimestamp?.(), heard = o?.performanceTime && o.contextTime ? o.contextTime + (performance.now() - o.performanceTime) / 1000 : c.currentTime - (c.outputLatency || c.baseLatency || 0)
    return Math.max(this.from, this.from + heard - this.start)
  }
  async play(from: number, seconds: number) {
    this.wake(); const c = this.context!, run = ++this.run; this.on = true; this.from = from; this.start = 0; this.silent = false
    // Without a way to play sound, such as no speaker, the pictures follow the page's own clock.
    await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 700))]).catch(() => {})
    if (run !== this.run) return
    const rate = c.sampleRate, first = Math.round(from * rate), total = Math.ceil(seconds * rate); let next = first
    const lay = async () => { const at = next, count = Math.min(Math.round(BLOCK * rate), total - at); next += count; if (count <= 0) return undefined; const { left, right } = await Effect.runPromise(this.ears.ask("block", { first: at, count, rate })); if (dev) seen.loud = Math.sqrt(left.reduce((n, x) => n + x * x, 0) / count); const b = c.createBuffer(2, count, rate); b.copyToChannel(left as Float32Array<ArrayBuffer>, 0); b.copyToChannel(right as Float32Array<ArrayBuffer>, 1); return { b, at } }
    const put = (x: { b: AudioBuffer; at: number } | undefined) => { if (!x) return; const n = c.createBufferSource(), at = this.start + (x.at - first) / rate; n.buffer = x.b; n.connect(c.destination); if (at >= c.currentTime) n.start(at); else if (c.currentTime - at < x.b.duration) n.start(c.currentTime, c.currentTime - at); this.nodes.add(n); n.onended = () => this.nodes.delete(n) }
    const none = () => undefined
    const [a, b] = await Promise.all([lay().catch(none), lay().catch(none), Effect.runPromise(this.pictures.ask("play", { from })).catch(none)])
    if (run !== this.run) return
    this.silent = c.state !== "running"; this.began = performance.now(); this.start = c.currentTime + 0.06
    if (!this.silent) { put(a); put(b) }
    const beat = () => { if (run !== this.run) return; this.pictures.aside({ clock: { audible: this.now(), now: performance.timeOrigin + performance.now() } }); setTimeout(beat, 250) }
    beat()
    while (run === this.run && !this.silent && next < total) {
      if ((next - first) / rate - (c.currentTime - this.start) > AHEAD) { await new Promise((r) => setTimeout(r, 150)); continue }
      const x = await lay().catch(none); if (run === this.run) put(x)
    }
  }
  stop() { this.run++; if (!this.on) return; this.on = false; for (const n of this.nodes) { n.onended = null; try { n.stop() } catch { /* it hasn't started */ } } this.nodes.clear(); if (dev) void Effect.runPromise(this.pictures.ask("stop", null)).then((r) => { seen.played = r }, () => {}); else this.pictures.tell("stop", null) }
  close() { this.stop(); void this.context?.close() }
}

// Plays the mix. Every track is laid out half a second at a time to the exact sample, the mixing desk runs right where the sound goes out
// (stage/speaker.ts), and the sound's clock is what the pictures follow.
import type { Line } from "../services/Stage.ts"
import type { EarsCalls, Plays, StageCalls } from "../stage/protocol.ts"
import type { Said, Told } from "../stage/speaker.ts"
import { Effect } from "effect"
import { Mixer, STRIP } from "../../../core/mixer.ts"
import { dev, seen } from "./looking.ts"

/** Seconds in a block, how far ahead they're laid, and how soon after a change the new sound begins. */
const BLOCK = 0.5, AHEAD = 3, SOON = 0.12
/** The video is mixed at this rate, and so is what's played. The browser turns it into whatever the speaker takes. */
export const RATE = 48000
/** Whether a playhead that's dragged is heard. It's kept for the next time. */
export const scrubbing = { on: true, flip() { this.on = !this.on; try { localStorage.setItem("scar scrubbing", this.on ? "on" : "off") } catch { /* only for this time then */ } } }
try { scrubbing.on = localStorage.getItem("scar scrubbing") !== "off" } catch { /* it's on, as in Resolve */ }
/** Seconds of sound for each place a dragged playhead comes to, and how long it takes to come and go. */
const PIECE = 0.08, EDGE = 0.004
let program: Promise<WebAssembly.Module> | undefined
export const mixerProgram = () => program ??= WebAssembly.compileStreaming(fetch("mixer.wasm")).catch((e: unknown) => { program = undefined; throw e })

export class Player {
  private context: AudioContext | undefined; private speaker: Promise<AudioWorkletNode> | undefined; private node: AudioWorkletNode | undefined; private spectrum: AnalyserNode | undefined
  private run = 0; private start = 0; private from = 0; private silent = false; private began = 0; private take = 0; private next = 0; private total = 0; private tapped = -1
  private began_: ((at: number) => void) | undefined; private readonly eyes = new Set<(looks: Float64Array) => void>()
  /** Whether it's playing, or about to. */
  on = false
  /** How fast, and below zero backwards. */
  rate = 1
  /** Samples of what's played count from here. At normal speed that's the video's own count, so the desk is as an export has it. */
  private origin = 0
  constructor(private readonly ears: Line<EarsCalls>, private readonly pictures: Line<StageCalls>) { void mixerProgram().catch(() => {}) }

  /** Has to be called while a finger is still on the button: browsers let sound begin only then. */
  wake() { this.context ??= new AudioContext({ latencyHint: "interactive", sampleRate: RATE }); void this.context.resume().catch(() => {}); return this.context }
  private ready(): Promise<AudioWorkletNode> {
    const c = this.wake()
    return this.speaker ??= (async () => {
      const [module] = await Promise.all([mixerProgram(), c.audioWorklet.addModule("speaker.js")])
      const n = new AudioWorkletNode(c, "speaker", { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 1], processorOptions: { module } })
      n.connect(c.destination); this.spectrum = new AnalyserNode(c, { fftSize: 4096, smoothingTimeConstant: 0.75, minDecibels: -100, maxDecibels: 0 }); n.connect(this.spectrum, 1)
      n.port.onmessage = ({ data }: MessageEvent<Said>) => { if ("began" in data) { if (data.began.run === this.run) this.began_?.(data.began.at) } else if ("looks" in data) { if (dev) seen.loud = data.looks[data.looks.length - 12]!; if (this.on) for (const f of this.eyes) f(data.looks) } else if ("kept" in data) seen.kept?.push(data); else seen.late = (seen.late ?? 0) + data.late }
      this.node = n; if (this.tapped >= 0) this.tell({ tap: this.tapped }); return n
    })().catch((e: unknown) => { this.speaker = undefined; throw e })
  }
  tell(t: Told, move: Transferable[] = []) { this.node?.port.postMessage(t, move) }
  /** Hears how loud every strip is, some 47 times a second while it plays: `LOOKS` numbers for each, then the loudness. */
  watch(f: (looks: Float64Array) => void) { this.eyes.add(f); return () => void this.eyes.delete(f) }
  /** Shows one strip's sound to the spectrum, or none with -1. */
  tap(strip: number) { this.tapped = strip; this.tell({ tap: strip }) }
  /** How loud each pitch is now, in dB, from 0 to 24 kHz. */
  pitches(out: Float32Array<ArrayBuffer>) { if (!this.spectrum || !this.on) return false; this.spectrum.getFloatFrequencyData(out); return true }
  /** Measures the loudness from here on. */
  fresh() { this.tell({ fresh: true }) }
  /** Listens to a microphone on the clock that plays, and gives back how to stop. `hear` gets its samples with the context's second of the first. */
  async listen(stream: MediaStream, hear: (x: Float32Array, time: number) => void) {
    await this.ready(); const c = this.context!, from = c.createMediaStreamSource(stream), n = new AudioWorkletNode(c, "listener", { numberOfInputs: 1, numberOfOutputs: 0 })
    n.port.onmessage = ({ data }: MessageEvent<{ x: Float32Array; at: number }>) => hear(data.x, data.at); from.connect(n)
    return () => { from.disconnect(); n.port.onmessage = null }
  }
  /** How much later than the clock says it's heard. */
  get late() { const c = this.context; return c ? c.outputLatency || c.baseLatency || 0 : 0 }
  get sound() { return this.context }
  get begun() { return this.start > 0 }

  /** The moment that's heard now. What's been handed over takes a while to the speaker. */
  now() {
    const at = (s: number) => this.from + Math.max(0, s) * this.rate; if (this.silent) return at((performance.now() - this.began) / 1000)
    const c = this.context; if (!c || !this.start) return this.from
    const o = c.getOutputTimestamp?.(), heard = o?.performanceTime && o.contextTime ? o.contextTime + (performance.now() - o.performanceTime) / 1000 : c.currentTime - (c.outputLatency || c.baseLatency || 0)
    return at(heard - this.start)
  }
  /** The second of the video that a moment of the context's own clock belongs to, whenever that's heard. */
  at(time: number) { return this.from + (time - this.start) * this.rate }
  /** Plays from one second to another, which comes before it when `speed` is below zero. At other speeds than 1 the voices change their pitch, as on tape, and
   *  whoever calls this shows the pictures. */
  async play(from: number, until: number, plays: Plays, speed = 1) {
    const c = this.wake(), run = ++this.run, plain = speed === 1; this.on = true; this.from = from; this.start = 0; this.silent = false; this.take = 0; this.rate = speed
    const first = this.origin = plain ? Math.round(from * RATE) : RATE; this.total = plain ? Math.ceil(until * RATE) : first + Math.ceil(Math.abs(until - from) / Math.abs(speed) * RATE)
    this.ears.tell("plays", plays)
    // Without a way to play sound, such as no speaker, the pictures follow the page's own clock.
    const [node, module] = await Promise.race([Promise.all([this.ready(), mixerProgram(), c.resume()]), new Promise<[undefined, undefined]>((r) => setTimeout(() => r([undefined, undefined]), 1500))]).catch(() => [undefined, undefined] as const)
    if (run !== this.run) return
    const none = () => undefined
    this.silent = !node || c.state !== "running"
    const warm = plain && module && plays.numbers.length ? Math.min(first, new Mixer(module).runIn(plays.numbers, RATE)) : 0; this.next = first - warm
    if (!this.silent) this.tell({ play: { run, from: first, warm, strips: Math.max(1, plays.numbers.length / STRIP - 1), numbers: plays.numbers } })
    const heard = new Promise<number>((r) => { this.began_ = r }), begin = plain ? Effect.runPromise(this.pictures.ask("play", { from })).catch(none) : Promise.resolve()
    if (this.silent) await begin; else {
      // All that's wanted ahead is asked for right away, so a page that's held up for a moment doesn't leave the speaker without sound.
      const block = this.lay(run, warm + BLOCK * RATE).catch(none); this.ahead(run, first / RATE); await Promise.all([block, begin]); const at = await Promise.race([heard, new Promise<undefined>((r) => setTimeout(r, 2000))]); if (at === undefined) this.silent = true; else this.start = at
    }
    if (run !== this.run) return
    this.began = performance.now()
    const beat = () => { if (run !== this.run) return; this.pictures.aside({ clock: { audible: this.now(), now: performance.timeOrigin + performance.now() } }); setTimeout(beat, 250) }
    if (plain) beat()
    while (run === this.run && !this.silent) {
      this.ahead(run, this.origin / RATE + c.currentTime - this.start); await new Promise((r) => setTimeout(r, 60))
    }
  }
  /** Asks for every block up to `AHEAD` seconds after second `now` of what's played, and less when each takes many seconds of the video. */
  private ahead(run: number, now: number) { while (this.next < this.total + RATE / 10 && this.next / RATE - now <= (this.rate === 1 ? AHEAD : AHEAD / 2)) void this.lay(run, BLOCK * RATE).catch(() => undefined) }
  /** Lays the next block. After a change meanwhile it's no longer the next one. */
  private async lay(run: number, many: number) {
    const at = this.next, take = this.take, count = Math.round(many); this.next += count
    const x = this.rate === 1 ? await Effect.runPromise(this.ears.ask("dry", { first: at, count, rate: RATE })) : await this.spun(at - this.origin, count); if (run !== this.run || take !== this.take) return
    this.tell({ block: { run, take, at, count, x } }, [x.buffer as ArrayBuffer])
  }
  /** A block at another speed or backwards: every sample is what passes in its time, so high notes that no longer fit don't come back as low ones. */
  private async spun(at: number, count: number): Promise<Float32Array> {
    const fast = Math.abs(this.rate), back = this.rate < 0, zero = Math.round(this.from * RATE), low = Math.floor(back ? zero - (at + count) * fast : zero + at * fast) - 1, many = Math.ceil(count * fast) + 3, first = Math.max(0, low), n = many - (first - low)
    const x = n > 0 ? await Effect.runPromise(this.ears.ask("dry", { first, count: n, rate: RATE })) : new Float32Array(), strips = n > 0 ? Math.round(x.length / n / 2) : 1, o = new Float32Array(strips * count * 2)
    for (let i = 0; i < count; i++) {
      const a = (back ? zero - (at + i + 1) * fast : zero + (at + i) * fast) - first, k0 = Math.floor(a), many = Math.max(1, Math.round(fast)), part = fast < 1 ? a - k0 : 0
      for (let s = 0; s < strips; s++) for (let c = 0; c < 2; c++) { let v = 0; if (fast < 1) { const p = k0 >= 0 && k0 < n ? x[(s * n + k0) * 2 + c]! : 0, q = k0 + 1 >= 0 && k0 + 1 < n ? x[(s * n + k0 + 1) * 2 + c]! : 0; v = p + (q - p) * part } else { for (let k = k0; k < k0 + many; k++) if (k >= 0 && k < n) v += x[(s * n + k) * 2 + c]!; v /= many } o[(s * count + i) * 2 + c] = v }
    }
    return o
  }
  private spot: number | undefined; private scrubs = false
  /** A short piece of the mix from second `t` on, for a hand that drags the playhead. One comes after the other, and always from where the hand is by then. */
  scrub(t: number) {
    this.spot = t; if (this.scrubs || this.on) return; this.scrubs = true; const c = this.wake(), count = Math.round(PIECE * RATE), edge = EDGE * RATE
    void (async () => {
      let free = 0
      while (this.spot !== undefined && !this.on) {
        const first = Math.round(this.spot * RATE); this.spot = undefined; const x = await Effect.runPromise(this.ears.ask("block", { first, count, rate: RATE })); if (this.on) return
        for (const side of [x.left, x.right]) for (let i = 0; i < edge; i++) { side[i]! *= i / edge; side[count - 1 - i]! *= i / edge }
        const b = c.createBuffer(2, count, RATE), n = c.createBufferSource(), at = Math.max(c.currentTime, free); b.copyToChannel(x.left as Float32Array<ArrayBuffer>, 0); b.copyToChannel(x.right as Float32Array<ArrayBuffer>, 1); n.buffer = b; n.connect(c.destination); n.start(at); free = at + PIECE
        if (dev) (seen.scrubbed ??= []).push({ at: first / RATE, loud: x.left.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }); await new Promise((r) => setTimeout(r, Math.max(0, free - c.currentTime - 0.02) * 1000))
      }
    })().catch(() => undefined).finally(() => { this.scrubs = false })
  }
  /** Turns the desk, which is heard at once. */
  turn(numbers: Float64Array) { if (this.on) this.tell({ numbers }) }
  /** Something about the sound changed while it plays. A desk that's turned is heard at once, and with `all` the sounds themselves are laid out anew. */
  change(plays: Plays, all: boolean) {
    if (!this.on) return
    this.tell({ numbers: plays.numbers }); if (!all) return
    this.ears.tell("plays", plays)
    if (this.start) { this.take++; this.next = Math.max(0, this.origin + Math.round((this.context!.currentTime - this.start + SOON) * RATE)) }
  }
  stop() { this.run++; if (!this.on) return; this.on = false; this.tell({ stop: true }); if (dev) void Effect.runPromise(this.pictures.ask("stop", null)).then((r) => { seen.played = r }, () => {}); else this.pictures.tell("stop", null) }
  close() { this.stop(); void this.context?.close() }
}

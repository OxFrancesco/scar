// A voice over: the microphone goes straight onto a track while the video plays, and lies there as it was heard.
import { step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { wake } from "../../page/feel.ts"
import { RATE } from "../../page/player.ts"
import { itemsOf, tableOf } from "../../page/sounding.ts"
import type { Room } from "../room.ts"
import type { State } from "./state.ts"

/** One side, 24 bits. */
export const wav = (parts: ReadonlyArray<Float32Array>, skip: number): ArrayBuffer => {
  const all = Math.max(0, parts.reduce((n, p) => n + p.length, 0) - skip), b = new ArrayBuffer(44 + all * 3), v = new DataView(b), text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, "RIFF"); v.setUint32(4, 36 + all * 3, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 3, true); v.setUint16(32, 3, true); v.setUint16(34, 24, true); text(36, "data"); v.setUint32(40, all * 3, true)
  let at = 44, left = skip; for (const p of parts) for (let i = 0; i < p.length; i++) { if (left > 0) { left--; continue } const s = Math.round(Math.max(-1, Math.min(1, p[i]!)) * 8388607); v.setUint16(at, s & 0xffff, true); v.setInt8(at + 2, s >> 16); at += 3 }
  return b
}
const NO: Record<string, readonly [string, string]> = {
  NotAllowedError: ["The browser may not listen", "Allow the microphone for this page in the browser's address bar, then record again."], NotFoundError: ["There's no microphone", "Connect one, then record again."], NotReadableError: ["The microphone is busy", "Another program is using it. Close that, then record again."],
}

export class Recorder {
  state: "off" | "asking" | "on" = "off"
  private readonly ears = new Set<() => void>(); private parts: Float32Array[] = []; private first = -1; private from = 0; private track = ""; private lag = 0; private loud: number[] = []; private end: () => void = () => {}; private readonly off: () => void
  constructor(private readonly d: Desk, private readonly s: State, private readonly room: Room) { this.off = d.on(() => { if (this.state === "on" && !d.player.on) void this.stop() }) }
  /** Whoever leaves the page while the browser still asks doesn't want to be heard any more. */
  private closed = false
  close() { this.closed = true; if (this.state === "on") void this.stop(); else if (this.state === "asking") this.state = "off"; this.off(); this.ears.clear() }
  on(f: () => void) { this.ears.add(f); return () => void this.ears.delete(f) }
  private tell(state: Recorder["state"]) { this.state = state; for (const f of [...this.ears]) f(); wake() }
  /** The track that's armed, or else the first with room from here on. */
  private target() {
    const d = this.d, all = itemsOf(d), t = d.time, free = (id: string) => !d.cutter.isLocked(id) && !all.some((i) => i.track === id && i.end > t + 0.01); if (this.s.armed) return this.s.armed
    if (/^A\d/.test(this.s.track) && free(this.s.track)) return this.s.track; for (let n = 1; ; n++) if (free(`A${n}`)) return `A${n}`
  }
  toggle() { return this.state === "off" ? this.begin() : this.state === "on" ? this.stop() : Promise.resolve() }
  private async begin() {
    const d = this.d; if (this.s.armed && d.cutter.isLocked(this.s.armed)) { this.room.say(`${this.s.armed} is locked`, "Unlock it, or turn on R on another track, then record again."); return }
    d.player.wake(); this.tell("asking"); let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }) } catch (e) { if (this.closed) return; this.tell("off"); const [title, words] = NO[(e as Error).name] ?? ["The microphone can't be opened", "Check that it's connected, then record again."]; this.room.say(title, words); return }
    if (this.state !== "asking") { for (const t of stream.getTracks()) t.stop(); return }
    this.track = this.target(); this.parts = []; this.loud = []; this.first = -1
    // A track that isn't there yet is made, so the recording can be seen while it grows.
    if (!tableOf(d).strips.includes(this.track)) d.edit([step.set(`tracks[${this.track}].id`, this.track)])
    const off = await d.player.listen(stream, (x, time) => { if (this.state !== "on") return; if (this.first < 0) this.first = time; this.parts.push(x); let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); this.loud.push(m) }).catch(() => undefined)
    this.end = () => { off?.(); for (const t of stream.getTracks()) t.stop() }; if (this.closed) { this.end(); return } if (!off) { this.end(); this.tell("off"); this.room.say("The microphone can't be opened", "Reload the page, then record again."); return }
    this.from = d.time; if (!d.player.on) d.play(); const heard = stream.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined; this.lag = (heard?.latency ?? 0) + d.player.late; this.tell("on")
  }
  /** The second of the video at which the first sample was said. Both ways through the computer take time. */
  private get begun() { return this.first < 0 || !this.d.player.begun ? this.from : this.d.player.at(this.first) - this.lag }
  private async stop() {
    const d = this.d, at = this.begun, parts = this.parts; this.end(); this.tell("off"); if (d.player.on) d.play(); if (!parts.length) return
    const start = Math.max(this.from, at), file = new File([wav(parts, Math.round((start - at) * RATE))], "voice.wav", { type: "audio/wav" }), got = await this.room.keep(file); if (!got) return
    // Somebody locked the track meanwhile. What was said goes beside it then.
    if (d.cutter.isLocked(this.track)) this.track = d.cutter.freeTrack("audio", start, start + file.size / 3 / RATE) ?? this.track
    if (!d.edit([step.add("audio", { src: got.src, track: this.track, start: Math.round(start * 1000) / 1000, voice: true }), got.known])) { this.room.say("The recording can't be added", d.refused); return }
    const made = d.core.answer?.made[0]; if (made) d.select({ kind: "music", id: made })
  }
  /** What's there so far, to draw it. */
  now() { if (this.state !== "on" || !this.parts.length) return undefined; const from = Math.max(this.from, this.begun), each = 2048 / RATE; return { track: this.track, from, to: this.d.time, level: (t: number) => this.loud[Math.floor((t + from - this.begun) / each)] ?? 0 } }
}

// Small moving samples for the panels: a timeline of its own for each, with the person's footage in it, drawn by the same core and on the same graphics chip as
// the film. They wait for everything else, and one that's no longer wanted stops between two pictures.
import { Core, type Facts } from "../../../core/core.ts"
import { Draw, type Picture } from "../../../draw/draw.ts"

type Shot = Picture & { readonly close?: () => void }
interface Around {
  readonly files: () => { readonly whole: ReadonlyMap<string, Uint8Array>; readonly facts: ReadonlyMap<string, Facts | string> }
  readonly busy: () => boolean
  readonly picture: (name: string, t: number) => Promise<Shot | undefined>
}
const pause = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))
export class Samples {
  private turn: Promise<unknown> = Promise.resolve()
  private readonly modules = new Map<boolean, Promise<WebAssembly.Module>>()
  private kept: { core: Core; full: boolean; scale: number; canvas: OffscreenCanvas; draw: Draw; known: number } | undefined
  constructor(private readonly around: Around) {}
  make(text: string, times: ReadonlyArray<number>, width: number, signal: AbortSignal): Promise<ImageBitmap | null> { const p = this.turn.then(() => this.one(text, times, width, signal)); this.turn = p.catch(() => {}); return p }
  /** One core for all of them. Making it again is only for another size, for more files, and for the first one with a page in it. */
  private async ready(text: string, width: number) {
    const doc = JSON.parse(text) as { size: [number, number] }, scale = width / doc.size[0], full = /"type"\s*:\s*"html"/.test(text), { whole, facts } = this.around.files(), k = this.kept
    if (k && !k.draw.gl.isContextLost() && (k.full || !full) && k.scale === scale && k.known === whole.size + facts.size) return k
    let m = this.modules.get(full); if (!m) this.modules.set(full, m = WebAssembly.compileStreaming(fetch(new URL(full ? "core.wasm" : "core-small.wasm", self.location.href))))
    const core = new Core(await WebAssembly.instantiate(await m, {}), scale); for (const [n, b] of whole) core.file(n, b); for (const [n, f] of facts) core.facts(n, f)
    k?.draw.close(); const canvas = new OffscreenCanvas(2, 2)
    return this.kept = { core, full, scale, canvas, draw: new Draw(canvas, core), known: whole.size + facts.size }
  }
  private async one(text: string, times: ReadonlyArray<number>, width: number, signal: AbortSignal) {
    const quiet = async () => { while (this.around.busy() && !signal.aborted) await pause(30); return !signal.aborted }
    if (!await quiet()) return null
    const { core, canvas, draw } = await this.ready(text, width), a = core.load(text); if (!a.ok) return null
    const w = Math.round(a.width * width / a.width / 2) * 2, h = Math.round(a.height * width / a.width / 2) * 2; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    const strip = new OffscreenCanvas(w * times.length, h), g = strip.getContext("2d")!
    for (let i = 0; i < times.length; i++) {
      await pause(); if (!await quiet()) return null
      const list = Float64Array.from(core.frame(Math.min(a.frames - 1, Math.floor(times[i]! * a.fps + 1e-4)))), have = new Map<string, Shot>()
      for (const s of Draw.sources(list)) { const p = await this.around.picture(a.files[s.file]!, s.t); if (p) have.set(`${s.file} ${s.t}`, p) }
      draw.draw(list, (file, t) => have.get(`${file} ${t}`)); g.drawImage(canvas, i * w, 0); for (const p of have.values()) p.close?.()
    }
    return strip.transferToImageBitmap()
  }
}

// The scopes: waveform, parade, vectorscope and histogram of the picture that was just drawn. The graphics chip makes it small and hands it over while the
// next one is drawn already, so nothing waits. Counting its pixels takes a millisecond or two, here in the worker.
import type { ScopeId } from "./protocol.ts"

/** How large the picture is that gets counted. Every pixel is one of the film's own, not a mix, so the scopes show its real extremes. */
const W = 384, H = 216
interface Scope { readonly kind: ScopeId; readonly canvas: OffscreenCanvas; readonly pen: OffscreenCanvasRenderingContext2D; sum: Float32Array; image: ImageData }

export class Scopes {
  private readonly all = new Map<number, Scope>()
  private gl: WebGL2RenderingContext | undefined; private small: { frame: WebGLFramebuffer; made: WebGLRenderbuffer } | undefined
  private waiting: { sync: WebGLSync; buffer: WebGLBuffer } | undefined; private spare: WebGLBuffer | undefined; private again: (() => void) | undefined
  private mid: OffscreenCanvas | undefined
  private readonly pixels = new Uint8Array(W * H * 4); private had = false; private last = 0
  /** Light on a dark page, dark on a light one. */
  dark = true
  get on() { return this.all.size > 0 }

  put(id: number, kind: ScopeId, canvas: OffscreenCanvas) { this.all.set(id, { kind, canvas, pen: canvas.getContext("2d")!, sum: new Float32Array(), image: new ImageData(1, 1) }); this.paint() }
  size(id: number, w: number, h: number) { const s = this.all.get(id); if (s && (s.canvas.width !== w || s.canvas.height !== h)) { s.canvas.width = w; s.canvas.height = h; if (this.had) this.show(s) } }
  kind(id: number, kind: ScopeId) { const s = this.all.get(id); if (s) { this.all.set(id, { ...s, kind }); this.paint() } }
  drop(id: number) { this.all.delete(id) }
  /** The graphics chip was reset, and what lay on it is gone. */
  lost() { this.gl = undefined; this.small = undefined; this.waiting = undefined; this.spare = undefined }
  paint() { if (this.had) for (const s of this.all.values()) this.show(s) }

  /** Takes the picture in `frame`. While the one before is still on its way, this one waits, and only the newest does. */
  read(gl: WebGL2RenderingContext, frame: WebGLFramebuffer, w: number, h: number) {
    if (!this.on) return
    if (this.gl !== gl) { this.gl = gl; this.waiting = undefined; this.spare = undefined; const made = gl.createRenderbuffer(), f = gl.createFramebuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, made); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, made); this.small = { frame: f, made } }
    // Thirty times a second is as often as anybody can read them.
    if (this.waiting || performance.now() - this.last < 30) return
    this.last = performance.now()
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frame); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.small!.frame)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    const buffer = this.spare ?? gl.createBuffer(); this.spare = undefined
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.small!.frame); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ)
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.waiting = { sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, buffer }; gl.flush(); setTimeout(this.look, 2)
  }
  /** Whether a picture that was just drawn is missing here, because it came too soon after the one before. */
  get late() { return this.on && (this.waiting !== undefined || performance.now() - this.last > 1) }
  then(f: () => void) { this.again = f }
  private look = () => {
    const { gl, waiting } = this; if (!gl || !waiting || gl.isContextLost()) { this.waiting = undefined; return }
    if (gl.getSyncParameter(waiting.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return void setTimeout(this.look, 3)
    gl.deleteSync(waiting.sync); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, waiting.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.pixels); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.spare = waiting.buffer; this.waiting = undefined; this.had = true; this.paint(); const f = this.again; this.again = undefined; f?.()
  }

  // ---- drawing one
  private show(s: Scope) {
    const W1 = s.canvas.width, H1 = s.canvas.height; if (W1 < 8 || H1 < 8) return
    if (s.kind === "histogram") return this.histogram(s, W1, H1)
    // No finer than what's counted, or there would be rows and columns that nothing can fall into.
    const wave = s.kind !== "vectorscope", w = wave ? Math.min(W1, s.kind === "parade" ? W * 3 : W) : W1, h = wave ? Math.min(H1, 256) : H1
    if (s.sum.length !== w * h * 3) { s.sum = new Float32Array(w * h * 3); s.image = new ImageData(w, h) } else s.sum.fill(0)
    const { sum } = s, p = this.pixels
    const dot = (x: number, y: number, r: number, g: number, b: number) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const k = (y * w + x) * 3; sum[k]! += r; sum[k + 1]! += g; sum[k + 2]! += b }
    let strong = 1
    if (s.kind === "vectorscope") {
      const mid = [w / 2, h / 2] as const, far = Math.min(w, h) * 0.94; strong = 0.5 * (far * far) / 90000
      for (let i = 0; i < p.length; i += 4) { const r = p[i]! / 255, g = p[i + 1]! / 255, b = p[i + 2]! / 255, y = 0.2126 * r + 0.7152 * g + 0.0722 * b; dot(Math.round(mid[0] + (b - y) / 1.8556 * far), Math.round(mid[1] - (r - y) / 1.5748 * far), 0.35 + r, 0.35 + g, 0.35 + b) }
    } else {
      const three = s.kind === "parade", wide = three ? Math.floor(w / 3) : w, each = W / wide, room = (i: number) => ((i * 7919 >> 5) & 255) / 255 - 0.5; strong = 0.55 * (wide / W) * (h / 256); const top = h - 1
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, at = Math.min(wide - 1, Math.floor(x / each)), j = room(i), r = p[i]! + j, g = p[i + 1]! + j, b = p[i + 2]! + j
        if (three) { dot(at, Math.round(top - r / 255 * top), 1, 0.18, 0.12); dot(at + wide, Math.round(top - g / 255 * top), 0.12, 0.8, 0.25); dot(at + wide * 2, Math.round(top - b / 255 * top), 0.15, 0.35, 1) }
        else dot(at, Math.round(top - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 * top), 0.75, 0.75, 0.75)
      }
    }
    const o = s.image.data, dark = this.dark
    for (let i = 0, k = 0; k < sum.length; i += 4, k += 3) {
      const r = sum[k]!, g = sum[k + 1]!, b = sum[k + 2]!, all = r > g ? r > b ? r : b : g > b ? g : b
      if (all === 0) { o[i + 3] = 0; continue }
      // The colour stays pure however many pixels lie on a spot, and how solid it is says how many.
      const a = 1 - 1 / (1 + all * strong), f = (dark ? 255 : 190) / all
      o[i] = r * f; o[i + 1] = g * f; o[i + 2] = b * f; o[i + 3] = 18 + a * 237
    }
    s.pen.clearRect(0, 0, W1, H1); if (w === W1 && h === H1) return s.pen.putImageData(s.image, 0, 0)
    this.mid ??= new OffscreenCanvas(w, h); if (this.mid.width !== w || this.mid.height !== h) { this.mid.width = w; this.mid.height = h }
    this.mid.getContext("2d")!.putImageData(s.image, 0, 0); s.pen.drawImage(this.mid, 0, 0, W1, H1)
  }
  private histogram(s: Scope, w: number, h: number) {
    const n = [new Float32Array(256), new Float32Array(256), new Float32Array(256)] as const, p = this.pixels, g = s.pen
    for (let i = 0; i < p.length; i += 4) { n[0][p[i]!]!++; n[1][p[i + 1]!]!++; n[2][p[i + 2]!]!++ }
    // A single value that half of the picture has would flatten all others.
    const most = Math.max(1, [...n[0], ...n[1], ...n[2]].sort((a, b) => b - a)[12]!) * 1.1; g.clearRect(0, 0, w, h); g.globalCompositeOperation = this.dark ? "lighter" : "multiply"
    n.forEach((line, c) => { g.fillStyle = (this.dark ? ["#c23a2e", "#2f9a4c", "#3c62d8"] : ["#f0a79f", "#a3dbb0", "#aebdf3"])[c]!; g.beginPath(); g.moveTo(0, h); for (let i = 0; i < 256; i++) g.lineTo(i / 255 * w, h - Math.min(1, line[i]! / most) * h); g.lineTo(w, h); g.fill() }); g.globalCompositeOperation = "source-over"
  }
}

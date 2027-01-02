// Draws a frame's list from the core with WebGL2. It keeps textures of what's drawn often and gives back what hasn't been used for a while.
import { BLUR, CLEAR, CLOSE, type Core, CUT, DRAWING, GRADE, HTML, JOIN, LOOK, OPEN, RECT, SMEAR, SOURCE, STAMP, TONE } from "../core/core"
import { AS_BELOW, FX, type Pen, touch } from "./effects"
import { GRADED, Grades } from "./grade"
import * as shaders from "./shaders"

/** Planes as a decoder gives them: light, then two colours at half size, or both in one plane. */
export interface Planes {
  readonly format: "I420" | "NV12"
  readonly data: Uint8Array
  readonly offsets: ReadonlyArray<number>
  readonly strides: ReadonlyArray<number>
  /** What the file says about its colours. Without a word, footage under 720 lines is taken for BT.601, as Scar does. */
  readonly matrix?: string | null | undefined
  readonly fullRange?: boolean | null | undefined
}
/** One picture of a file, as it's stored. `width` and `height` are its size once it stands upright, `turn` the degrees that takes. */
export interface Picture {
  readonly image: TexImageSource | Planes
  readonly width: number
  readonly height: number
  readonly turn?: number | undefined
  /** Another one for every picture. The same key means the same pixels, so nothing is sent to the graphics card again. */
  readonly key: string
}

interface Target { readonly texture: WebGLTexture; readonly frame: WebGLFramebuffer; readonly w: number; readonly h: number; open: boolean }
interface Program { readonly program: WebGLProgram; readonly at: Map<string, WebGLUniformLocation | null> }
/** Textures of one picture: one, or its planes. */
interface Paint { readonly textures: ReadonlyArray<WebGLTexture>; readonly kind: 1 | 2 | 3; readonly bytes: number; readonly rgb?: Colours; used: number; key: string }
interface Colours { readonly rgb: Float32Array; readonly zero: readonly [number, number, number] }
type Box = readonly [number, number, number, number]

/** From light and colours to red, green and blue, column by column. */
const colours = (matrix: "709" | "601", full: boolean): Colours => {
  const [r, b] = matrix === "709" ? [0.2126, 0.0722] : [0.299, 0.114]
  const g = 1 - r - b, l = full ? 1 : 255 / 219, c = full ? 1 : 255 / 224
  return { rgb: new Float32Array([l, l, l, 0, (-2 * (1 - b) * b / g) * c, 2 * (1 - b) * c, 2 * (1 - r) * c, (-2 * (1 - r) * r / g) * c, 0]), zero: [full ? 0 : 16 / 255, 128 / 255, 128 / 255] }
}
const VIDEO = colours("709", false)
const isPlanes = (x: Picture["image"]): x is Planes => "strides" in x

/** How many draws a texture waits for its next use, and the most bytes that may wait. */
const PATIENCE = 120
const WAITING = 64 << 20

export class Draw {
  readonly gl: WebGL2RenderingContext
  private readonly programs = new Map<string, Program>()
  private readonly spare: Array<Target> = []
  private readonly paints = new Map<string, Paint>()
  private readonly looks = new Map<string, { readonly texture: WebGLTexture; used: number }>()
  private readonly corners: WebGLVertexArrayObject
  private turn = 0
  private readonly unfinished: Array<WebGLSync> = []
  /** Files that had no picture on the last frame. */
  missing: Array<number> = []
  readonly grades: Grades

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, private readonly core: Core, options: WebGLContextAttributes = {}) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", ...options }) as WebGL2RenderingContext | null
    if (!gl) throw new Error("this browser has no WebGL2")
    this.gl = gl
    this.grades = new Grades(gl, core)
    this.corners = gl.createVertexArray()
    gl.bindVertexArray(this.corners)
    gl.disable(gl.DEPTH_TEST)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  }

  // ---- what's kept

  private use(name: string, source: string): Program {
    const { gl } = this
    let p = this.programs.get(name)
    if (!p) {
      const program = gl.createProgram()
      for (const [type, text] of [[gl.VERTEX_SHADER, shaders.VERTEX], [gl.FRAGMENT_SHADER, source]] as const) {
        const s = gl.createShader(type)!
        gl.shaderSource(s, text)
        gl.compileShader(s)
        gl.attachShader(program, s)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`shader ${name}: ${gl.getShaderInfoLog(s)}`)
        gl.deleteShader(s)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`shader ${name}: ${gl.getProgramInfoLog(program)}`)
      p = { program, at: new Map() }
      this.programs.set(name, p)
      gl.useProgram(program)
      for (const [i, k] of ["u_a", "u_b", "u_c", "u_d"].entries()) gl.uniform1i(gl.getUniformLocation(program, k), i)
      gl.uniform1i(gl.getUniformLocation(program, "u_look"), 4)
    }
    gl.useProgram(p.program)
    return p
  }
  private at(p: Program, name: string) {
    let x = p.at.get(name)
    if (x === undefined) { x = this.gl.getUniformLocation(p.program, name); p.at.set(name, x) }
    return x
  }
  private texture(smooth = true) {
    const { gl } = this
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return t
  }
  private take(w: number, h: number, open: boolean): Target {
    const { gl } = this
    const i = this.spare.findIndex((t) => t.w === w && t.h === h)
    if (i >= 0) { const t = this.spare.splice(i, 1)[0]!; t.open = open; return t }
    const texture = this.texture()
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, frame, w, h, open }
  }
  private give(t: Target) {
    this.spare.push(t)
    if (this.spare.length > 12) { const old = this.spare.shift()!; this.gl.deleteTexture(old.texture); this.gl.deleteFramebuffer(old.frame) }
  }
  private into(t: Target) { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.frame); this.gl.viewport(0, 0, t.w, t.h) }
  private bind(...all: ReadonlyArray<WebGLTexture>) { all.forEach((t, i) => { this.gl.activeTexture(this.gl.TEXTURE0 + i); this.gl.bindTexture(this.gl.TEXTURE_2D, t) }) }

  private plane(w: number, h: number, data: Uint8Array, stride: number, two = false) {
    const { gl } = this
    const t = this.texture()
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, two ? stride / 2 : stride)
    gl.texImage2D(gl.TEXTURE_2D, 0, two ? gl.RG8 : gl.R8, w, h, 0, two ? gl.RG : gl.RED, gl.UNSIGNED_BYTE, data)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
    return t
  }
  private keep(key: string, p: Omit<Paint, "used" | "key">) { const x = { ...p, used: this.turn, key }; this.paints.set(key, x); return x }
  private known(key: string) { const p = this.paints.get(key); if (p) p.used = this.turn; return p }
  /** A drawing or a page from the core: light, two colours and how solid it is. */
  private planar(key: string, w: number, h: number, b: Uint8Array) {
    const n = w * h, m = n / 4
    return this.keep(key, { kind: 3, bytes: n * 2.5, rgb: VIDEO, textures: [this.plane(w, h, b.subarray(0, n), w), this.plane(w / 2, h / 2, b.subarray(n, n + m), w / 2), this.plane(w / 2, h / 2, b.subarray(n + m, n + 2 * m), w / 2), this.plane(w, h, b.subarray(n + 2 * m), w)] })
  }
  private picture(file: number, p: Picture): Paint {
    const { gl } = this, key = `${file} ${p.key}`
    const was = this.known(key)
    if (was) return was
    if (isPlanes(p.image)) {
      const i = p.image, lying = (p.turn ?? 0) % 180 !== 0, w = lying ? p.height : p.width, h = lying ? p.width : p.height
      const old = i.matrix === "smpte170m" || i.matrix === "bt470bg" || (i.matrix == null && Math.min(w, h) < 720 && h < 720)
      const at = (k: number) => i.data.subarray(i.offsets[k]!)
      const c = i.format === "NV12" ? [this.plane(w / 2, h / 2, at(1), i.strides[1]!, true)] : [this.plane(w / 2, h / 2, at(1), i.strides[1]!), this.plane(w / 2, h / 2, at(2), i.strides[2]!)]
      return this.keep(key, { kind: 3, bytes: w * h * 1.5, rgb: colours(old ? "601" : "709", i.fullRange === true), textures: [this.plane(w, h, at(0), i.strides[0]!), ...c] })
    }
    // A picture of the same file that isn't needed any more makes room, so playing takes no new memory.
    let texture: WebGLTexture | undefined
    for (const [k, x] of this.paints) if (x.used < this.turn - 2 && x.kind === 2 && k.startsWith(`${file} `)) { texture = x.textures[0]; this.paints.delete(k); break }
    if (texture) { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, texture) } else texture = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, p.image)
    return this.keep(key, { kind: 2, bytes: p.width * p.height * 4, textures: [texture] })
  }
  /** Sends a picture to the graphics chip before it's needed, so drawing it later costs next to nothing. It has room for a few of each file. */
  ahead(file: number, p: Picture) { if (!this.gl.isContextLost()) this.picture(file, p).used = this.turn + 1 }
  /** Draws letters and pages again, as when a font came that they were waiting for. Pictures of files stay. */
  afresh() { for (const [k, p] of this.paints) { if (p.kind === 2 || p.kind === 3) continue; for (const t of p.textures) this.gl.deleteTexture(t); this.paints.delete(k) } }
  private forget() {
    let waiting = 0
    for (const p of this.paints.values()) if (p.used < this.turn) waiting += p.bytes
    for (const [k, p] of [...this.paints].sort((a, b) => a[1].used - b[1].used)) {
      if (p.used >= this.turn || (p.used > this.turn - PATIENCE && waiting <= WAITING)) break
      for (const t of p.textures) this.gl.deleteTexture(t)
      this.paints.delete(k)
      waiting -= p.bytes
    }
    for (const [k, l] of this.looks) if (l.used < this.turn - PATIENCE * 10) { this.gl.deleteTexture(l.texture); this.looks.delete(k) }
  }

  // ---- laying something down

  /** `look` starts at `l[i]` with its 20 numbers. `w` and `h` are the size of the frame. */
  private lay(paint: Paint | undefined, colour: readonly [number, number, number] | undefined, to: Box, l: Float64Array, i: number, t: Target, source: readonly [number, number] = [1, 1], turn = 0) {
    const { gl } = this, opacity = Math.min(Math.max(l[i]!, 0), 1), radius = l[i + 1]!, matrix = l[i + 16] === 1
    if (opacity <= 0 || to[2] <= 0 || to[3] <= 0) return
    const m = [l[i + 6]!, l[i + 7]!, l[i + 8]!, l[i + 9]!, l[i + 10]!, l[i + 11]!, l[i + 12]!, l[i + 13]!, l[i + 14]!] as const
    const inside: Box | undefined = l[i + 4]! >= 0 ? [l[i + 2]!, l[i + 3]!, l[i + 4]!, l[i + 5]!] : undefined
    const plain = m[1] === 0 && m[3] === 0 && m[6] === 0 && m[7] === 0 && m[8] === 1 && m[0] > 0 && m[4] > 0
    const mask = paint?.kind === 1
    // A colour with a matrix counts its corners before it's stretched, and so does what's turned.
    const bent = matrix && (!plain || !paint)
    const at: Box = matrix && !bent ? [to[0] * m[0] + m[2], to[1] * m[4] + m[5], to[2] * m[0], to[3] * m[4]] : to
    let edge = mask && !bent ? [Math.floor(at[0]), Math.floor(at[1]), Math.ceil(at[0] + at[2]), Math.ceil(at[1] + at[3])] : [at[0], at[1], at[0] + at[2], at[1] + at[3]]
    let round = edge, cut = false, r = mask && !inside ? 0 : radius
    if (inside && !bent) {
      const b = [inside[0], inside[1], inside[0] + inside[2], inside[1] + inside[3]]
      if (paint) { round = b; cut = true } else cut = true
      edge = [Math.max(edge[0]!, b[0]!), Math.max(edge[1]!, b[1]!), Math.min(edge[2]!, b[2]!), Math.min(edge[3]!, b[3]!)]
    }
    r = Math.max(0, Math.min(r, (round[2]! - round[0]!) / 2, (round[3]! - round[1]!) / 2))
    const area = bent ? this.reach(m, to, t) : [Math.max(Math.floor(edge[0]!), 0), Math.max(Math.floor(edge[1]!), 0), Math.min(Math.ceil(edge[2]!), t.w), Math.min(Math.ceil(edge[3]!), t.h)]
    if (area[2]! <= area[0]! || area[3]! <= area[1]!) return
    const kind = paint?.kind ?? 0
    const p = this.use(`lay ${kind}`, shaders.lay(kind))
    this.into(t)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform4f(this.at(p, "u_area"), area[0]!, area[1]!, area[2]!, area[3]!)
    gl.uniform2f(this.at(p, "u_size"), t.w, t.h)
    gl.uniform4f(this.at(p, "u_to"), at[0], at[1], at[2], at[3])
    gl.uniform4f(this.at(p, "u_edge"), edge[0]!, edge[1]!, edge[2]!, edge[3]!)
    gl.uniform4f(this.at(p, "u_round"), round[0]!, round[1]!, round[2]!, round[3]!)
    gl.uniform1f(this.at(p, "u_radius"), r)
    gl.uniform1i(this.at(p, "u_cut"), cut ? 1 : 0)
    gl.uniform1i(this.at(p, "u_bent"), bent ? 1 : 0)
    if (bent) { const k = back(m); if (!k) return; gl.uniformMatrix3fv(this.at(p, "u_back"), true, k) }
    gl.uniform1f(this.at(p, "u_opacity"), opacity)
    if (colour) gl.uniform4f(this.at(p, "u_color"), colour[0], colour[1], colour[2], 1)
    if (paint) this.bind(...paint.textures)
    if (kind >= 2) {
      gl.uniform2f(this.at(p, "u_source"), source[0], source[1])
      gl.uniform1i(this.at(p, "u_turn"), ((turn / 90) % 4 + 4) % 4)
      gl.uniform1i(this.at(p, "u_small"), (!matrix || l[i + 17] === 1) && source[0] > to[2] * 2.2 ? 1 : 0)
    }
    if (paint?.rgb) {
      gl.uniformMatrix3fv(this.at(p, "u_rgb"), false, paint.rgb.rgb)
      gl.uniform3f(this.at(p, "u_zero"), ...paint.rgb.zero)
      gl.uniform1i(this.at(p, "u_clear"), paint.textures.length > 3 ? 1 : 0)
      gl.uniform1i(this.at(p, "u_pair"), paint.textures.length === 2 ? 1 : 0)
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  /** The part of the frame a turned box can touch. */
  private reach(m: ReadonlyArray<number>, b: Box, t: Target) {
    const xs: Array<number> = [], ys: Array<number> = []
    for (const [x, y] of [[b[0], b[1]], [b[0] + b[2], b[1]], [b[0], b[1] + b[3]], [b[0] + b[2], b[1] + b[3]]] as const) {
      const z = m[6]! * x + m[7]! * y + m[8]!
      if (z <= 0.01) return [0, 0, t.w, t.h]
      xs.push((m[0]! * x + m[1]! * y + m[2]!) / z); ys.push((m[3]! * x + m[4]! * y + m[5]!) / z)
    }
    return [Math.max(Math.floor(Math.min(...xs)) - 1, 0), Math.max(Math.floor(Math.min(...ys)) - 1, 0), Math.min(Math.ceil(Math.max(...xs)) + 1, t.w), Math.min(Math.ceil(Math.max(...ys)) + 1, t.h)]
  }
  /** Runs a shader over a whole target. */
  private whole(name: string, source: string, t: Target, set: (p: Program) => void = () => {}) {
    const { gl } = this, p = this.use(name, source)
    this.into(t)
    gl.disable(gl.BLEND)
    gl.uniform4f(this.at(p, "u_area"), 0, 0, t.w, t.h)
    gl.uniform2f(this.at(p, "u_size"), t.w, t.h)
    set(p)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  private blur(t: Target, sigma: number): Target {
    if (sigma < 0.3) return t
    const { gl } = this
    if (sigma >= 8 && t.w >= 64 && t.h >= 64) {
      const half = this.take(t.w >> 1, t.h >> 1, t.open)
      this.bind(t.texture)
      this.whole("copy", shaders.COPY, half)
      const soft = this.blur(half, sigma / 2)
      this.bind(soft.texture)
      this.whole("copy", shaders.COPY, t)
      this.give(soft)
      return t
    }
    const mid = this.take(t.w, t.h, t.open)
    for (const [from, to, x] of [[t, mid, 1], [mid, t, 0]] as const) {
      this.bind(from.texture)
      this.whole("blur", shaders.BLUR, to, (p) => { gl.uniform2f(this.at(p, "u_step"), x, 1 - x); gl.uniform1f(this.at(p, "u_sigma"), sigma); gl.uniform1i(this.at(p, "u_open"), t.open ? 1 : 0) })
    }
    this.give(mid)
    return t
  }
  /** Lays a group on what's below with one of the blend modes, which `Blend.tag` in `scar/warp.blood` counts. */
  private blend(below: Target, t: Target, mode: number, opacity: number): Target {
    const { gl } = this, o = this.take(below.w, below.h, below.open)
    this.bind(below.texture, t.texture)
    this.whole("blend", shaders.BLEND, o, (p) => { gl.uniform1i(this.at(p, "u_mode"), mode); gl.uniform1f(this.at(p, "u_opacity"), Math.min(Math.max(opacity, 0), 1)) })
    this.give(below); this.give(t)
    return o
  }
  /** Keeps the part of a group that `scar/cutout.blood` describes with these numbers. */
  private cut(t: Target, n: Float64Array): Target {
    const { gl } = this, o = this.take(t.w, t.h, true), points = new Float32Array(128); points.set(n.subarray(30, 30 + 128))
    this.bind(t.texture)
    this.whole("cut", shaders.CUTOUT, o, (p) => { gl.uniform1fv(this.at(p, "u_n"), Float32Array.from(n.subarray(0, 30))); gl.uniform2fv(this.at(p, "u_points"), points) })
    this.give(t)
    return o
  }
  /** The average of a group at several moments, for motion blur. */
  private smear(t: Target, n: Float64Array): Target {
    const { gl } = this, o = this.take(t.w, t.h, true), many = Math.min(n.length / 6, 32), ways = new Float32Array(32 * 6); ways.set(n.subarray(0, many * 6))
    this.bind(t.texture)
    this.whole("smear", shaders.SMEAR, o, (p) => { gl.uniform3fv(this.at(p, "u_ways"), ways); gl.uniform1i(this.at(p, "u_many"), many) })
    this.give(t)
    return o
  }
  /** Both scenes become one. */
  private join(a: Target, b: Target, p: number, kind: number, dx: number, dy: number): Target {
    const { gl } = this
    if (p >= 1) { this.give(a); return b }
    const o = this.take(a.w, a.h, false)
    if (kind === 4 || kind === 7) {
      this.into(o); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT)
      // The eye is 1000 pixels of the finished video away, however small this one is.
      const w = a.w, h = a.h, deep = 1000 * w / (this.core.answer?.width ?? w), look = (m: ReadonlyArray<number>) => new Float64Array([1, 0, 0, 0, -1, -1, ...m, 0, 1])
      const lay = (t: Target, m: ReadonlyArray<number>) => this.lay({ kind: 2, textures: [t.texture], bytes: 0, used: 0, key: "" }, undefined, [0, 0, w, h], look(m), 0, o, [w, h])
      if (kind === 4) { const turn = p < 0.5 ? p * 180 : p * 180 - 180; lay(p < 0.5 ? a : b, around(tilt(-dy * turn, dx * turn, deep), w / 2, h / 2)) }
      else { const old = () => lay(a, face(w, h, dx, dy, p, false, deep)), next = () => lay(b, face(w, h, dx, dy, p, true, deep)); if (p < 0.5) { next(); old() } else { old(); next() } }
    } else {
      this.bind(a.texture, b.texture)
      this.whole(`join ${kind}`, shaders.joins[kind] ?? shaders.joins[1]!, o, (q) => {
        gl.uniform1f(this.at(q, "u_p"), Math.max(p, 0))
        gl.uniform2f(this.at(q, "u_way"), dx, dy)
        if (kind === 20) { const f = burn(Math.max(p, 0)); gl.uniform4fv(this.at(q, "u_rate"), f.rate); gl.uniform3fv(this.at(q, "u_spot"), f.spot); gl.uniform4fv(this.at(q, "u_burn"), f.burn); gl.uniform2fv(this.at(q, "u_ring"), f.ring) }
      })
    }
    this.give(a); this.give(b)
    return o
  }
  private look(hi: number, lo: number, side: number) {
    const { gl } = this, key = `${hi} ${lo}`
    let l = this.looks.get(key)
    if (!l) {
      const b = this.core.look(hi, lo, side)
      if (!b) return undefined
      const texture = gl.createTexture()
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_3D, texture)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      const four = new Float32Array(side ** 3 * 4)
      for (let i = 0; i < side ** 3; i++) { four[i * 4] = b[i * 3]!; four[i * 4 + 1] = b[i * 3 + 1]!; four[i * 4 + 2] = b[i * 3 + 2]!; four[i * 4 + 3] = 1 }
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, side, side, side, 0, gl.RGBA, gl.FLOAT, four)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_3D, k, v)
      l = { texture, used: this.turn }
      this.looks.set(key, l)
    }
    l.used = this.turn
    return l.texture
  }

  /** Which pictures frame `n` shows: file and second. For fetching them before they're needed. */
  static sources(list: Float64Array): Array<{ readonly file: number; readonly t: number }> {
    const o: Array<{ file: number; t: number }> = []
    for (let i = 0; i < list.length; i += 2 + list[i + 1]!) if (list[i] === SOURCE && !o.some((x) => x.file === list[i + 2] && x.t === list[i + 3])) o.push({ file: list[i + 2]!, t: list[i + 3]! })
    return o
  }

  /**
   * Draws a list on the canvas. `pictures` gives what a file shows at a second: the last picture that has begun by then. Without one, whatever lies
   * below shows instead, and `missing` says which file it was. `see` gets the finished picture, top row first, and when it says so the canvas stays as it is.
   */
  draw(list: Float64Array, pictures: (file: number, t: number) => Picture | undefined, see: (frame: WebGLFramebuffer) => boolean = () => false) {
    const { gl } = this, w = this.canvas.width, h = this.canvas.height
    // The core's memory can move while textures are fetched from it.
    const l = Float64Array.from(list)
    this.turn++
    this.missing = []
    const stack: Array<Target> = [this.take(w, h, false)]
    this.into(stack[0]!); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT)
    for (let i = 0; i < l.length; i += 2 + l[i + 1]!) {
      const kind = l[i], a = i + 2, top = stack.length - 1, t = stack[top]!
      if (kind === CLEAR) { const c = rgb(l, a); this.into(t); gl.clearColor(c[0], c[1], c[2], 1); gl.clear(gl.COLOR_BUFFER_BIT) }
      else if (kind === RECT) this.lay(undefined, rgb(l, a + 4), box(l, a), l, a + 7, t)
      else if (kind === STAMP) {
        const key = `${l[a]} ${l[a + 1]}`, to = box(l, a + 2)
        let p = this.known(key)
        if (!p) { const b = this.core.stamp(l[a]!, l[a + 1]!, to[2], to[3]); if (b) p = this.keep(key, { kind: 1, bytes: b.length, textures: [this.plane(to[2], to[3], b, to[2])] }) }
        if (p) this.lay(p, rgb(l, a + 6), to, l, a + 9, t)
      }
      else if (kind === SOURCE) {
        const p = pictures(l[a]!, l[a + 1]!)
        if (p) this.lay(this.picture(l[a]!, p), undefined, box(l, a + 2), l, a + 6, t, [p.width, p.height], p.turn)
        else this.missing.push(l[a]!)
      }
      else if (kind === DRAWING) {
        const key = `${l[a]} ${l[a + 1]}`, dw = l[a + 2]!, dh = l[a + 3]!
        let p = this.known(key)
        if (!p) { const b = this.core.drawing(l[a]!, l[a + 1]!, dw, dh); if (b) p = this.planar(key, dw, dh, b) }
        if (p) this.lay(p, undefined, box(l, a + 4), l, a + 8, t, [dw, dh])
      }
      else if (kind === HTML) {
        const key = `${l[a]} ${l[a + 1]}`, to = box(l, a + 4), hw = Math.ceil(to[2] / 2) * 2, hh = Math.ceil(to[3] / 2) * 2
        let p = this.known(key)
        if (!p) { const b = this.core.html(l[a + 2]!, l[a + 3]!, hw, hh); if (b) p = this.planar(key, hw, hh, b) }
        if (p) this.lay(p, undefined, [to[0], to[1], hw, hh], PLAIN, 0, t, [hw, hh])
      }
      else if (kind === OPEN) { const g = this.take(w, h, l[a] === 1); this.into(g); gl.clearColor(0, 0, 0, l[a] === 1 ? 0 : 1); gl.clear(gl.COLOR_BUFFER_BIT); stack.push(g) }
      else if (kind === CLOSE && top > 0 && l[a + 15]! > 0) { stack.pop(); stack[top - 1] = this.blend(stack[top - 1]!, t, l[a + 15]!, l[a]!) }
      else if (kind === CUT) stack[top] = this.cut(t, l.subarray(a, a + l[i + 1]!))
      else if (kind === SMEAR) stack[top] = this.smear(t, l.subarray(a, a + l[i + 1]!))
      else if (kind === CLOSE && top > 0) { stack.pop(); this.lay({ kind: 2, textures: [t.texture], bytes: 0, used: 0, key: "" }, undefined, [0, 0, w, h], l, a, stack[top - 1]!, [w, h]); this.give(t) }
      else if (kind === JOIN && top > 0) { stack.pop(); stack[top - 1] = this.join(stack[top - 1]!, t, l[a]!, l[a + 1]!, l[a + 2]!, l[a + 3]!) }
      else if (kind === BLUR) stack[top] = this.blur(t, l[a]!)
      else if (kind! >= FX && kind! <= AS_BELOW) stack[top] = touch(this as unknown as Pen, l, i, t, stack[top - 1])
      else if (kind === TONE) {
        const o = this.take(w, h, t.open), b = box(l, a + 12)
        this.bind(t.texture)
        const m = [0, 1, 2, 3].flatMap((c) => [l[a + c]!, l[a + 4 + c]!, l[a + 8 + c]!, c === 3 ? 1 : 0])
        this.whole("tone", shaders.TONE, o, (p) => { gl.uniformMatrix4fv(this.at(p, "u_tone"), false, m); gl.uniform4f(this.at(p, "u_edge"), b[0], b[1], b[0] + b[2], b[1] + b[3]) })
        this.give(t); stack[top] = o
      }
      else if (kind === GRADE) {
        const g = this.grades.view.plain ? undefined : this.grades.tables(l, a, l[i + 1]!)
        if (!g) continue
        const o = this.take(w, h, t.open)
        this.bind(t.texture)
        this.whole("grade", GRADED, o, (p) => this.grades.set(g, l, a, (name) => this.at(p, name)))
        this.give(t); stack[top] = o
      }
      else if (kind === LOOK) {
        const table = this.look(l[a]!, l[a + 1]!, l[a + 2]!)
        if (!table) continue
        const o = this.take(w, h, t.open)
        this.bind(t.texture)
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_3D, table)
        this.whole("look", shaders.LOOK, o, (p) => gl.uniform1f(this.at(p, "u_amount"), Math.min(l[a + 3]!, 1)))
        this.give(t); stack[top] = o
      }
    }
    const last = stack[0]!
    if (see(last.frame)) { for (const t of stack) this.give(t); this.forget(); return }
    const p = this.use("show", shaders.SHOW)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.disable(gl.BLEND)
    this.bind(last.texture)
    gl.uniform4f(this.at(p, "u_area"), 0, 0, w, h)
    gl.uniform2f(this.at(p, "u_size"), w, h)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    for (const t of stack) this.give(t)
    this.forget()
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    if (sync) this.unfinished.push(sync)
  }
  /** Whether the graphics chip is still at the frame before the last. Leave out a frame then: more of them would only pile up, 3 GB in one test. */
  get behind() {
    const { gl } = this
    while (this.unfinished.length && gl.getSyncParameter(this.unfinished[0]!, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.unfinished.shift()!)
    return this.unfinished.length >= 2
  }
  /** Bytes in textures that are kept, without the frames drawn into. */
  get kept() { let n = 0; for (const p of this.paints.values()) n += p.bytes; return n }
  /** Gives everything back. */
  close() { this.gl.getExtension("WEBGL_lose_context")?.loseContext() }
}

const PLAIN = new Float64Array([1, 0, 0, 0, -1, -1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0])
const box = (l: Float64Array, i: number): Box => [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!]
const sat = (x: number) => Math.min(Math.max(x, 0), 1)
/** A colour from video's own numbers, so it's the very one a render has. */
const rgb = (l: Float64Array, i: number): readonly [number, number, number] => {
  const y = (l[i]! - 16) / 219, u = (l[i + 1]! - 128) / 224, v = (l[i + 2]! - 128) / 224
  return [sat(y + 1.5748 * v), sat(y - 0.187324 * u - 0.468124 * v), sat(y + 1.8556 * u)]
}
/** A matrix the other way round, row by row, or nothing for one that flattens everything. */
const back = (m: ReadonlyArray<number>) => {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number]
  const p = e * i - f * h, q = f * g - d * i, r = d * h - e * g, det = a * p + b * q + c * r
  return Math.abs(det) < 1e-9 ? undefined : [p, c * h - b * i, b * f - c * e, q, a * i - c * g, c * d - a * f, r, b * g - a * h, a * e - b * d].map((x) => x / det)
}
const then = (m: ReadonlyArray<number>, n: ReadonlyArray<number>) => [0, 3, 6].flatMap((r) => [0, 1, 2].map((c) => n[r]! * m[c]! + n[r + 1]! * m[c + 3]! + n[r + 2]! * m[c + 6]!))
const around = (m: ReadonlyArray<number>, x: number, y: number) => then(then([1, 0, -x, 0, 1, -y, 0, 0, 1], m), [1, 0, x, 0, 1, y, 0, 0, 1])
const tilt = (x: number, y: number, deep: number) => {
  const sx = Math.sin(x * Math.PI / 180), cx = Math.cos(x * Math.PI / 180), sy = Math.sin(y * Math.PI / 180), cy = Math.cos(y * Math.PI / 180)
  return [cy, 0, 0, sx * sy, cx, 0, sy * cx / deep, -sx / deep, 1]
}
/** One side of the cube, as `cube_face` in `scar/transition.blood` folds it. */
const face = (w: number, h: number, x: number, y: number, p: number, next: boolean, deep: number) => {
  const sideways = x !== 0, long = sideways ? w : h, forth = x + y > 0, hinge = forth ? p * long : (1 - p) * long
  const turn = (next ? 1 - p : p) * Math.PI / 2, s = Math.sin(turn), c = Math.cos(turn), near = forth !== next, at = near ? 0 : long, away = near ? 1 : -1
  const m = sideways ? [c, 0, hinge - at * c - w / 2, 0, 1, -h / 2, away * s / deep, 0, 1 - away * at * s / deep] : [1, 0, -w / 2, 0, c, hinge - at * c - h / 2, 0, away * s / deep, 1 - away * at * s / deep]
  return then(m, [1, 0, w / 2, 0, 1, h / 2, 0, 0, 1])
}
/** What a film burn works out once a frame, from `Burn.new` in `scar/gl.blood`. */
const burn = (p: number) => {
  const seed = 2.31, f = Math.fround
  const noise = (x: number) => { const s = f(f(Math.sin(x)) * f(43758.5453)); return f(s - Math.floor(s)) }
  const ease = (x: number, a: number) => x > 0.5 ? 1 - (2 - x * 2) ** a / 2 : (x * 2) ** a / 2
  const rand = (x: number) => noise(f(f(f(x) * f(24.9898)) + f(seed)))
  const grain = (x: number, y: number, shift: number) => {
    const sx = f(x + 10), sy = f(y + 10), n = Math.floor(shift)
    const one = (k: number) => noise(f(f(sx * f(f(12.9898) + f(k * 0.5))) + f(sy * f(f(78.233) + f(seed)))))
    const a = one(n), b = one(n + 1)
    return a + (b - a) * ease(shift - n, 2)
  }
  const smooth = (x: number, y: number, shift: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), kx = ease(x - ix, 2), a = grain(ix, iy, shift), b = grain(ix + 1, iy, shift), c = grain(ix, iy + 1, shift), d = grain(ix + 1, iy + 1, shift), top = a + (b - a) * kx
    return top + (c + (d - c) * kx - top) * ease(y - iy, 2)
  }
  const rate: Array<number> = [], spot: Array<number> = [], ring: Array<number> = []
  for (let k = 0; k < 13; k++) { rate.push(rand(k) * 6, p * 8 + rand(k + 1.43), rand(k + 4.4) * 6, p * 6 + rand(k + 2.4)); spot.push(smooth(p * 1.3, p * 1.3, k + 1), smooth(p * 0.5, p * 0.5, k + 6.25), 20 + 50 * rand(k)) }
  const s = Math.sin(p * Math.PI)
  for (let i = 0; i < 50; i++) { const a = i / 50 * 360 * 180 / Math.PI; ring.push(Math.cos(a), Math.sin(a)) }
  return { rate, spot, ring, burn: [1 + smooth(p * 5, p * 5, 6.3) * s * 0.05, s * 0.03, ease(p, 10), s] }
}

// The drawn picture in the colours of video, for encoders that work on the processor. They need light and colour apart, at half the size, and a browser works
// that out slowly from red, green and blue. Here the graphics side does it, and only a third as many bytes have to come back.

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`
/** Four bytes of the result in each pixel: rows of light, then rows of both colours in turn (NV12), in BT.709 as the finished video says. */
const FRAGMENT = `#version 300 es
precision highp float; precision highp int; uniform highp sampler2D u_a; uniform ivec2 u_size; out vec4 o;
vec3 at(int x, int y) { return texelFetch(u_a, ivec2(min(x, u_size.x - 1), u_size.y - 1 - min(y, u_size.y - 1)), 0).rgb; }
float light(vec3 c) { return (16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722))) / 255.0; }
vec2 colour(int x, int y) { vec3 c = 0.25 * (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return (128.0 + 224.0 * vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748)) / 255.0; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); int x = p.x * 4;
  if (p.y < u_size.y) o = vec4(light(at(x, p.y)), light(at(x + 1, p.y)), light(at(x + 2, p.y)), light(at(x + 3, p.y)));
  else { int y = (p.y - u_size.y) * 2; o = vec4(colour(x, y), colour(x + 2, y)); }
}`

export class Packed {
  private readonly program: WebGLProgram; private readonly from: WebGLTexture; private readonly to: WebGLTexture; private readonly frame: WebGLFramebuffer; private readonly none: WebGLVertexArrayObject; private readonly size: WebGLUniformLocation | null
  /** The width has to be a multiple of 4, and the height of 2. */
  static fits = (w: number, h: number) => w % 4 === 0 && h % 2 === 0
  constructor(private readonly gl: WebGL2RenderingContext, private readonly w: number, private readonly h: number) {
    const p = this.program = gl.createProgram(); for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s) }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`packing: ${gl.getProgramInfoLog(p)}`)
    this.size = gl.getUniformLocation(p, "u_size"); this.none = gl.createVertexArray(); const make = (a: number, b: number, format: number) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, format, a, b); return t }
    // The canvas has no transparency, and only a texture without it can take its pixels over.
    this.from = make(w, h, gl.RGB8); this.to = make(w / 4, h * 1.5, gl.RGBA8); this.frame = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.to, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  /** What the canvas shows right now. Has to come straight after drawing. */
  take(stamp: { readonly timestamp: number; readonly duration: number }): VideoFrame {
    const { gl, w, h } = this, array = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null, blend = gl.isEnabled(gl.BLEND), cut = gl.isEnabled(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.from); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.viewport(0, 0, w / 4, h * 1.5); gl.useProgram(this.program); gl.uniform2i(this.size, w, h); gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3)
    const data = new Uint8Array(w * h * 1.5); gl.readPixels(0, 0, w / 4, h * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(array); if (blend) gl.enable(gl.BLEND); if (cut) gl.enable(gl.SCISSOR_TEST)
    return new VideoFrame(data, { format: "NV12", codedWidth: w, codedHeight: h, ...stamp, colorSpace: { matrix: "bt709", primaries: "bt709", transfer: "bt709", fullRange: false }, layout: [{ offset: 0, stride: w }, { offset: w * h, stride: w }], transfer: [data.buffer] } as VideoFrameBufferInit)
  }
}

/** Whether pictures get to the graphics side sooner plane by plane, as where the processor plays its part. Tried with one picture. */
export const slowUploads = (gl: WebGL2RenderingContext, f: VideoFrame): boolean => {
  const t = gl.createTexture(), one = new Uint8Array(4), frame = gl.createFramebuffer(), done = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); gl.bindFramebuffer(gl.FRAMEBUFFER, null) }
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); let best = Infinity
  for (let i = 0; i < 3; i++) { const a = performance.now(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f); done(); best = Math.min(best, performance.now() - a) }
  gl.deleteFramebuffer(frame); gl.deleteTexture(t); return best > 4 * f.displayWidth * f.displayHeight / 2e6
}

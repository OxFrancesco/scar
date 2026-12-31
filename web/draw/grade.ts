// Grades with WebGL2: every pass of a grade in one shader, with the tables that Blood made, so a pixel gets what `Frame.grade` in scar/grade.blood gives it.
import type { Core } from "../core/core"

/** As in scar/grade.blood: how many steps a line has, how many colours a side a cube, and how many numbers a pass. */
const LINE = 1024, SIDE = 33, PASS = 16
/** The most nodes a grade can have. */
const MOST = 32

/** What's shown instead of the finished picture: nothing graded, or what one node picks, the rest of the picture grey, or in black and white. */
export interface GradeView { readonly plain: boolean; readonly node: number; readonly how: "grey" | "mask" }

interface Tables { readonly lines: WebGLTexture; readonly cubes: WebGLTexture; readonly n: number; readonly deep: number; used: number }

export class Grades {
  private readonly kept = new Map<string, Tables>()
  private turn = 0
  view: GradeView = { plain: false, node: -1, how: "grey" }
  constructor(private readonly gl: WebGL2RenderingContext, private readonly core: Core) {}

  /** The tables of the entry at `l[a]`, `count` numbers long. Those of a grade that isn't shown any more give their textures to the next. */
  tables(l: Float64Array, a: number, count: number): Tables | undefined {
    const { gl } = this, key = `${l[a]} ${l[a + 1]}`, n = Math.min((count - 2) / PASS, MOST)
    this.turn++
    const was = this.kept.get(key)
    if (was) { was.used = this.turn; return was }
    let deep = 0; for (let p = 0; p < n; p++) if (l[a + 2 + p * PASS + 3]! > 0) deep++
    const b = this.core.grade(l[a]!, l[a + 1]!, n * LINE * 8 + deep * SIDE ** 3 * 4)
    if (!b) return undefined
    let old: Tables | undefined
    if (this.kept.size >= 6) for (const [k, t] of [...this.kept].sort((x, y) => x[1].used - y[1].used)) { if (t.used > this.turn - 30 && this.kept.size < 40) break; this.kept.delete(k); if (!old && t.n === n && t.deep === deep) { old = t; break } gl.deleteTexture(t.lines); gl.deleteTexture(t.cubes); if (this.kept.size < 6) break }
    const t: Tables = { lines: old?.lines ?? gl.createTexture(), cubes: old?.cubes ?? gl.createTexture(), n, deep, used: this.turn }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.lines)
    if (!old) { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, LINE, n * 2); this.smooth(gl.TEXTURE_2D) }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LINE, n * 2, gl.RGBA, gl.FLOAT, b, 0)
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_3D, t.cubes)
    if (!old) { gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, deep ? SIDE : 1, deep ? SIDE : 1, Math.max(1, deep * SIDE)); this.smooth(gl.TEXTURE_3D) }
    if (deep) gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, SIDE, SIDE, deep * SIDE, gl.RGBA, gl.FLOAT, b, n * LINE * 8)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    this.kept.set(key, t)
    return t
  }
  private smooth(kind: number) { const { gl } = this; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(kind, k, v) }
  /** Binds the tables beside the picture and sets the shader's numbers. `at` finds one by name. */
  set(t: Tables, l: Float64Array, a: number, at: (name: string) => WebGLUniformLocation | null) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.lines)
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_3D, t.cubes)
    gl.uniform1i(at("u_n"), t.n)
    gl.uniform4fv(at("u_pass"), Float32Array.from(l.subarray(a + 2, a + 2 + t.n * PASS)))
    gl.uniform2f(at("u_view"), this.view.node, this.view.how === "mask" ? 1 : 0)
  }
}

export const GRADED = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
out vec4 o_color;
uniform sampler2D u_a, u_b;   // the picture, and the lines
uniform sampler3D u_look;     // the cubes, one on the other
uniform int u_n;
uniform vec4 u_pass[${MOST * 4}];
uniform vec2 u_view;
const float LINE = ${LINE}.0, SIDE = ${SIDE}.0;
vec3 light_ = vec3(0.2126, 0.7152, 0.0722);
vec4 line(float x, int row) { return texture(u_b, vec2((x * (LINE - 1.0) + 0.5) / LINE, (float(row) + 0.5) / float(u_n * 2))); }
float picked(vec3 c, int row, float how) {
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), s = hi - lo, h = 0.0;
  if (s < 0.00001) s = 0.0;
  else h = hi == c.r ? (c.g - c.b) / s : hi == c.g ? (c.b - c.r) / s + 2.0 : (c.r - c.g) / s + 4.0;
  if (h < 0.0) h += 6.0;
  float k = how == 3.0 || how == 7.0 ? 1.0 : line(h / 6.0, row).r * clamp(s * 25.0, 0.0, 1.0);
  k *= line(clamp(s, 0.0, 1.0), row).g * line(clamp(dot(c, light_), 0.0, 1.0), row).b;
  return how >= 4.0 ? 1.0 - k : k;
}
void main() {
  vec4 whole = texelFetch(u_a, ivec2(gl_FragCoord.xy), 0);
  if (whole.a <= 0.0) { o_color = whole; return; }
  vec3 now = clamp(whole.rgb / whole.a, 0.0, 1.0), base = now;
  int cube = 0;
  for (int p = 0; p < u_n; p++) {
    // node, join, amount, cube | pick, outside, masked, shape | x, y, width, height | cos, sin, soft, turned around
    vec4 a = u_pass[p * 4], b = u_pass[p * 4 + 1], c = u_pass[p * 4 + 2], d = u_pass[p * 4 + 3];
    if (a.y == 0.0) base = now;
    float k = a.z;
    if (b.z > 0.0) {
      k = 1.0;
      if (b.w > 0.0) {
        vec2 q = gl_FragCoord.xy - c.xy, u = vec2(q.x * d.x + q.y * d.y, q.y * d.x - q.x * d.y);
        float e;
        if (b.w == 3.0) e = u.y;
        else if (b.w == 2.0) { vec2 s = abs(u) - c.zw; e = length(max(s, 0.0)) + min(max(s.x, s.y), 0.0); }
        else { float r = length(u / c.zw); e = r * (r - 1.0) / max(length(u / (c.zw * c.zw)), 0.000001); }
        float t = clamp(0.5 - e / d.z, 0.0, 1.0);
        k = t * t * (3.0 - 2.0 * t);
        if (d.w > 0.0) k = 1.0 - k;
      }
      if (b.x > 0.0) k *= picked(base, p * 2 + 1, b.x);
      if (b.y > 0.0) k = 1.0 - k;
    }
    float mask = k;
    if (b.z > 0.0) k *= a.z;
    vec3 x = clamp((base + 0.5) / 2.0, 0.0, 1.0), v = vec3(line(x.r, p * 2).r, line(x.g, p * 2).g, line(x.b, p * 2).b);
    if (a.w > 0.0) { v = texture(u_look, (v * (SIDE - 1.0) + vec3(0.5, 0.5, 0.5 + float(cube) * SIDE)) / vec3(SIDE, SIDE, float(textureSize(u_look, 0).z))).rgb; cube++; }
    now = a.y == 1.0 ? now + (v - base) * k : mix(now, v, k);
    if (a.x == u_view.x && b.z > 0.0) { now = u_view.y > 0.0 ? vec3(mask) : mix(vec3(0.5), now, mask); break; }
  }
  o_color = vec4(clamp(now, 0.0, 1.0) * whole.a, whole.a);
}`

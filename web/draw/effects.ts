// Effects and the green screen with WebGL2. The numbers come from the core, worked out in `edit/effects.blood`, and the same file does these sums for renders,
// so a change to one is a change to both. Each works on a part of the frame as if it were all of it.
import { GRADE } from "../core/core"

interface Target { readonly texture: WebGLTexture; readonly frame: WebGLFramebuffer; readonly w: number; readonly h: number; open: boolean }
interface Program { readonly program: WebGLProgram; readonly at: Map<string, WebGLUniformLocation | null> }
/** What this needs of `Draw`. */
export interface Pen {
  readonly gl: WebGL2RenderingContext
  take(w: number, h: number, open: boolean): Target
  give(t: Target): void
  bind(...all: ReadonlyArray<WebGLTexture>): void
  at(p: Program, name: string): WebGLUniformLocation | null
  whole(name: string, source: string, t: Target, set?: (p: Program) => void): void
  blur(t: Target, sigma: number): Target
}
/** The kinds in the list, as `edit/effects.blood` has them. */
export const FX = 30, KEYED = 31, AS_BELOW = 32

/** A list without them, for picking a colour from the picture as it was filmed. */
export const bareOf = (list: Float64Array) => {
  const o: Array<number> = []
  for (let i = 0; i < list.length; i += 2 + list[i + 1]!) if (list[i] !== FX && list[i] !== KEYED && list[i] !== GRADE) for (let k = i; k < i + 2 + list[i + 1]!; k++) o.push(list[k]!)
  return Float64Array.from(o)
}

const HEAD = `#version 300 es
precision highp float;
precision highp int;
out vec4 o_color;
uniform sampler2D u_a, u_b, u_c;
uniform vec2 u_size;
uniform float n[32];
#define P gl_FragCoord.xy
#define PIXEL texelFetch(u_a, ivec2(P), 0)
float light(vec4 c) { return dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); }
float sat(float x) { return clamp(x, 0.0, 1.0); }
`
const main = (body: string, more = "") => `${HEAD}${more}\nvoid main() {${body}}`
const CUT = main(" o_color = texelFetch(u_a, ivec2(P + vec2(n[0], n[1])), 0); ")
const COPY = main(" o_color = PIXEL; ")
const SHARP = main(`
  vec4 c = PIXEL;
  o_color = vec4(clamp(c.rgb + (light(c) - light(texelFetch(u_b, ivec2(P), 0))) * n[0], 0.0, c.a), c.a); `)
const BRIGHT = main(`
  vec4 c = texture(u_a, P / u_size);
  o_color = c * (c.a > 0.0 ? sat((light(c) / c.a - n[2]) / (1.0 - n[2])) : 0.0); `)
const GLOW = main(`
  vec4 c = PIXEL, q = clamp(texture(u_b, P / u_size) * n[0], 0.0, 1.0);
  o_color = c + q * (1.0 - c); `)
const VIGNETTE = main(`
  vec4 c = PIXEL;
  vec2 d = abs(P / u_size - vec2(n[4], n[5])) * 2.0;
  float box = max(d.x, d.y), m = smoothstep(n[1], n[2], box + (length(d) - box) * n[3]) * n[0];
  o_color = vec4(mix(c.rgb, vec3(n[6], n[7], n[8]) * c.a, m), c.a); `)
const GRAIN = main(`
  vec4 c = PIXEL;
  vec2 q = (P - 0.5) / n[1];
  uint seed = uint(n[2]) * 3u;
  float l = light(c) * 2.0 - c.a, m = n[0] * 0.5 * (c.a - 0.7 * l * l), a = grain(q, seed);
  vec3 g = n[3] > 0.5 ? vec3(a, grain(q, seed + 1u), grain(q, seed + 2u)) : vec3(a);
  o_color = vec4(clamp(c.rgb + g * m, 0.0, c.a), c.a); `, `
float speck(uvec2 p, uint seed) {
  uint h = (p.x * 0x9E3779B1u) ^ (p.y * 0x85EBCA77u) ^ (seed * 0xC2B2AE3Du);
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du; h = (h ^ (h >> 12)) * 0x297A2D39u; h ^= h >> 15;
  return float(int(h & 0xFFFFu) + int(h >> 16) - 65535) / 65535.0;
}
float grain(vec2 q, uint seed) {
  vec2 i = floor(q), f = q - i; uvec2 u = uvec2(i);
  return mix(mix(speck(u, seed), speck(u + uvec2(1, 0), seed), f.x), mix(speck(u + uvec2(0, 1), seed), speck(u + uvec2(1, 1), seed), f.x), f.y);
}`)
const FRINGE = main(`
  vec4 c = PIXEL; vec2 d = vec2(n[0], n[1]);
  o_color = vec4(texture(u_a, (P - d) / u_size).r, c.g, texture(u_a, (P + d) / u_size).b, c.a); `)
/** The average of each stretch of pixels along one direction. */
const REDUCE = main(`
  bool down = n[1] > 0.5; ivec2 p = ivec2(P), all_ = textureSize(u_a, 0);
  int i = down ? p.y : p.x, end = down ? all_.y : all_.x, from = min(int(floor(float(i) * n[0])), end), to = min(int(floor(float(i + 1) * n[0])), end);
  vec4 sum = vec4(0);
  for (int k = from; k < to; k++) sum += texelFetch(u_a, down ? ivec2(p.x, k) : ivec2(k, p.y), 0);
  o_color = sum / float(max(to - from, 1)); `)
const BLOCKS = main(" o_color = texelFetch(u_a, ivec2(which(int(P.x)), which(int(P.y))), 0); ", `
int which(int x) { int i = int(float(x) / n[0]); if (int(floor(float(i + 1) * n[0])) <= x) i++; if (int(floor(float(i) * n[0])) > x) i--; return i; }`)
const MIRROR = main(`
  vec2 q = P / u_size; bool down = n[0] > 0.5; float u = down ? 1.0 - q.y : q.x;
  if ((u > n[1]) == (n[2] > 0.5)) { o_color = PIXEL; return; }
  float v = 2.0 * n[1] - u;
  o_color = texture(u_a, down ? vec2(q.x, 1.0 - v) : vec2(v, q.y)); `)
const STEPS = main(`
  vec4 c = PIXEL; if (c.a <= 0.0) { o_color = vec4(0); return; }
  o_color = vec4(floor(c.rgb / c.a * n[0] + 0.5) / n[0] * c.a, c.a); `)
const LINES = main(`
  int d = int(n[1]);
#define L(x, y) light(texelFetch(u_a, clamp(ivec2(P) + ivec2(x, y) * d, ivec2(0), textureSize(u_a, 0) - 1), 0))
  float a = L(-1, -1), b = L(0, -1), c = L(1, -1), e = L(-1, 0), f = L(1, 0), g = L(-1, 1), h = L(0, 1), i = L(1, 1);
  o_color = vec4(sat((length(vec2(c + 2.0 * f + i - a - 2.0 * e - g, g + 2.0 * h + i - a - 2.0 * b - c)) - 0.08) * n[0])); `)
const EDGES = main(`
  vec4 c = PIXEL; ivec2 p = ivec2(P);
  float m = sat(texelFetch(u_b, p, 0).r + texelFetch(u_c, p, 0).r * 1.6), top = max(c.r, max(c.g, c.b));
  vec3 own = n[4] > 0.5 ? c.rgb * (c.a / max(top, 0.02)) : vec3(n[5], n[6], n[7]) * c.a;
  o_color = vec4(clamp(c.rgb * n[3] + own * m, 0.0, c.a), c.a); `)
const LEAK = main(`
  vec4 c = PIXEL; vec2 q = P / u_size; vec3 sum = vec3(0);
  for (int i = 0; i < 4; i++) { int k = 1 + i * 7; vec2 d = (q - vec2(n[k], n[k + 1])) * vec2(n[k + 2], n[k + 3]); sum += vec3(n[k + 4], n[k + 5], n[k + 6]) * exp(-min(dot(d, d), 40.0)); }
  o_color = vec4(c.rgb + clamp(sum * n[0], 0.0, 1.0) * (c.a - c.rgb), c.a); `)
const LENS = main(`
  vec2 d = P * 2.0 - u_size;
  o_color = texture(u_a, 0.5 + d * (1.0 + n[0] * dot(d, d) / dot(u_size, u_size)) * n[1] / u_size / 2.0); `)
const MATTE = main(`
  vec4 c = PIXEL; if (c.a <= 0.0) { o_color = vec4(0); return; }
  float l = light(c); vec2 q = vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748) / c.a;
  float much = (dot(q, vec2(n[0], n[1])) - abs(q.y * n[0] - q.x * n[1])) * n[2];
  o_color = vec4((1.0 - smoothstep(n[3], n[4], much)) * c.a); `)
const KEY = main(`
  vec4 c = PIXEL; float a = min(sat(texelFetch(u_b, ivec2(P), 0).r * n[6] + n[7]), c.a);
  if (n[9] > 0.5) { o_color = vec4(a, a, a, 1); return; }
  if (c.a <= 0.0) { o_color = vec4(0); return; }
  vec3 s = c.rgb / c.a; float l = light(vec4(s, 1)); vec2 q = vec2((s.b - l) / 1.8556, (s.r - l) / 1.5748);
  vec2 g = vec2(n[0], n[1]) * max(dot(q, vec2(n[0], n[1])) - 0.5 * abs(q.y * n[0] - q.x * n[1]), 0.0) * n[8];
  o_color = vec4(clamp(s + vec3(-1.5748 * g.y, 0.187324 * g.x + 0.468124 * g.y, -1.8556 * g.x), 0.0, 1.0) * a, a); `)

/** Those that look at each pixel and its surroundings once, by their number in `FX_NAMES`. */
const ONCE: Readonly<Record<number, readonly [string, string]>> = { 3: ["vignette", VIGNETTE], 4: ["grain", GRAIN], 5: ["fringe", FRINGE], 7: ["mirror", MIRROR], 8: ["steps", STEPS], 10: ["leak", LEAK], 11: ["lens", LENS] }

/** Does entry `i` of the list to what's drawn on `t`, and gives back where the result is. `below` is what a group lies on. */
export const touch = (pen: Pen, l: Float64Array, i: number, t: Target, below: Target | undefined): Target => {
  const { gl } = pen, kind = l[i]!
  /** Runs a shader with numbers over a whole target. */
  const run = (name: string, source: string, to: Target, from: ReadonlyArray<Target>, n: ArrayLike<number> = [], more?: (p: Program) => void) => {
    pen.bind(...from.map((x) => x.texture))
    pen.whole(`fx ${name}`, source, to, (p) => { const all = new Float32Array(32); all.set(n); gl.uniform1fv(pen.at(p, "n[0]"), all); more?.(p) })
    return to
  }
  if (kind === AS_BELOW) return below ? run("copy", COPY, t, [below]) : t
  const a = i + 2 + (kind === FX ? 1 : 0), x = l[a]!, y = l[a + 1]!, w = l[a + 2]!, h = l[a + 3]!, n = l.subarray(a + 4, i + 2 + l[i + 1]!), all = w === t.w && h === t.h, open = t.open
  // A part that's cut off at an edge stays solid there, so nothing in here is see-through past its edges.
  let p = all ? t : run("cut", CUT, pen.take(w, h, false), [t], [x, y]); p.open = false
  const now = (f: (o: Target) => void, o = pen.take(w, h, false)) => { f(o); pen.give(p); p = o }
  if (kind === KEYED) {
    let m = run("matte", MATTE, pen.take(w, h, false), [p], n)
    if (n[5]! > 0) m = pen.blur(m, n[5]!)
    now((o) => run("key", KEY, o, [p, m], n)); pen.give(m)
  } else {
    const what = l[i + 2]!, one = ONCE[what]
    if (one) now((o) => run(one[0], one[1], o, [p], n))
    else if (what === 0) p = pen.blur(p, n[0]!)
    else if (what === 1) { const b = pen.blur(run("copy", COPY, pen.take(w, h, false), [p]), Math.max(n[1]!, 0.3)); now((o) => run("sharp", SHARP, o, [p, b], n)); pen.give(b) }
    else if (what === 2) { const b = pen.blur(run("bright", BRIGHT, pen.take(w >> 1, h >> 1, false), [p], n), n[1]! / 2); now((o) => run("glow", GLOW, o, [p, b], n)); pen.give(b) }
    else if (what === 6 && n[0]! >= 1.5) {
      const s = n[0]!, c = run("reduce", REDUCE, pen.take(Math.ceil(w / s), h, false), [p], [s, 0]), d = run("reduce", REDUCE, pen.take(c.w, Math.ceil(h / s), false), [c], [s, 1])
      now((o) => run("blocks", BLOCKS, o, [d], [s])); pen.give(c); pen.give(d)
    } else if (what === 9) {
      const e = run("lines", LINES, pen.take(w, h, false), [p], n), b = pen.blur(run("copy", COPY, pen.take(w, h, false), [e]), n[2]!)
      now((o) => run("edges", EDGES, o, [p, e, b], n)); pen.give(e); pen.give(b)
    }
  }
  if (all) { p.open = open; return p }
  run("cut", CUT, t, [p], [-x, -y], (q) => gl.uniform4f(pen.at(q, "u_area"), x, y, x + w, y + h)); pen.give(p)
  return t
}

// The shaders. Pixels are counted from the top left, as Scar counts them, and colours are multiplied by how solid they are.
// The rules for edges, for sampling and for pictures that shrink are those of `scar/frame.blood`, `video.blood` and `warp.blood`.

export const VERTEX = `#version 300 es
uniform vec4 u_area;
uniform vec2 u_size;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(mix(u_area.xy, u_area.zw, c) / u_size * 2.0 - 1.0, 0, 1);
}`

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
out vec4 o_color;
`

/** One thing in its box. `KIND` is what it's painted with: 0 a colour, 1 a colour through a mask, 2 red, green and blue, 3 light and two colours. */
export const lay = (kind: number) => `${HEAD}
#define KIND ${kind}
uniform vec4 u_to;      // the box
uniform vec4 u_edge;    // what may show of it: left, top, right, bottom
uniform vec4 u_round;   // the box the round corners belong to
uniform float u_radius;
uniform bool u_cut;     // whether the corners' box is larger than what shows
uniform bool u_bent;    // turned or tilted
uniform mat3 u_back;    // from the frame to the box, when it's bent
uniform vec4 u_color;
uniform float u_opacity;
#if KIND >= 1
uniform sampler2D u_a;
#endif
#if KIND == 3
uniform sampler2D u_b, u_c, u_d;
uniform mat3 u_rgb;
uniform vec3 u_zero;
uniform bool u_clear;
uniform bool u_pair;    // both colours in one plane
#endif
uniform vec2 u_source;  // its size when it stands upright
uniform int u_turn;     // quarter turns that make it stand upright
uniform bool u_small;   // shown at less than half its size

float corner(vec2 p, float wide, bool part, float flat_) {
  vec2 d = max(u_round.xy + u_radius - p, p - u_round.zw + u_radius);
  if (u_radius <= 0.25 || d.x <= 0.0 || d.y <= 0.0) return flat_;
  float bend = clamp((u_radius - length(d)) / wide + 0.5, 0.0, 1.0);
  return part ? min(flat_, bend) : bend;
}
#if KIND >= 2
vec2 stored(vec2 uv) { return u_turn == 0 ? uv : u_turn == 1 ? vec2(uv.y, 1.0 - uv.x) : u_turn == 2 ? 1.0 - uv : vec2(1.0 - uv.y, uv.x); }
vec4 read(vec2 uv) {
#if KIND == 2
  return texture(u_a, stored(uv));
#else
  vec2 at = stored(uv);
  // A sample of colour lies level with every other column and between two rows.
  vec2 half_ = vec2(textureSize(u_b, 0));
  vec2 c = vec2(at.x + 0.25 / half_.x, at.y);
  vec3 v = vec3(texture(u_a, at).r, u_pair ? texture(u_b, c).rg : vec2(texture(u_b, c).r, texture(u_c, c).r));
  float a = u_clear ? texture(u_d, at).r : 1.0;
  return vec4(clamp(u_rgb * (v - u_zero), 0.0, a), a);
#endif
}
vec4 seen(vec2 uv) {
  if (!u_small) return read(uv);
  // Averaged down to half its size first, so fine detail doesn't shimmer. Between two pixels lies their average.
  vec2 n = floor(u_source / 4.0) * 2.0, p = uv * n - 0.5, i = floor(p), f = p - i;
#define AT(x, y) read((clamp(i + vec2(x, y), vec2(0), n - 1.0) + 0.5) / n)
  return mix(mix(AT(0, 0), AT(1, 0), f.x), mix(AT(0, 1), AT(1, 1), f.x), f.y);
}
#endif
void main() {
  vec2 p = gl_FragCoord.xy, q = p;
  float show;
  if (u_bent) {
    vec3 h = u_back * vec3(p, 1);
    q = h.xy / h.z;
    vec2 g = max(vec2(length(vec2(dFdx(q.x), dFdy(q.x))), length(vec2(dFdx(q.y), dFdy(q.y)))), 1e-6);
    if (h.z <= 0.0) discard;
    vec2 e = clamp(min(q - u_edge.xy, u_edge.zw - q) / g + 0.5, 0.0, 1.0);
    show = corner(q, max(g.x, g.y), false, e.x * e.y);
  } else {
    vec2 e = clamp(min(p + 0.5, u_edge.zw) - max(p - 0.5, u_edge.xy), 0.0, 1.0);
    show = corner(p, 1.0, u_cut, e.x * e.y);
  }
  show *= u_opacity;
  if (show <= 0.0) discard;
  vec2 uv = (q - u_to.xy) / u_to.zw;
#if KIND == 0
  o_color = u_color * show;
#elif KIND == 1
  o_color = u_color * (texture(u_a, uv).r * show);
#else
  o_color = seen(uv) * show;
#endif
}`

/** Colour filters inside a box. The last column is added, as strong as the pixel is solid. */
export const TONE = `${HEAD}
uniform sampler2D u_a;
uniform mat4 u_tone;
uniform vec4 u_edge;
void main() {
  vec4 c = texelFetch(u_a, ivec2(gl_FragCoord.xy), 0);
  bool in_ = all(greaterThan(gl_FragCoord.xy, u_edge.xy)) && all(lessThan(gl_FragCoord.xy, u_edge.zw));
  o_color = in_ ? vec4(clamp((u_tone * c).rgb, 0.0, c.a), c.a) : c;
}`

export const LOOK = `${HEAD}
uniform sampler2D u_a;
uniform sampler3D u_look;
uniform float u_amount;
void main() {
  vec4 c = texelFetch(u_a, ivec2(gl_FragCoord.xy), 0);
  if (c.a <= 0.0) { o_color = c; return; }
  vec3 s = clamp(c.rgb / c.a, 0.0, 1.0);
  float n = float(textureSize(u_look, 0).x);
  o_color = vec4(clamp(mix(s, texture(u_look, (s * (n - 1.0) + 0.5) / n).rgb, u_amount), 0.0, 1.0) * c.a, c.a);
}`

/** A group laid on what's below, mixed as `one` in `scar/warp.blood` does it. Both are multiplied by how solid they are. */
export const BLEND = `${HEAD}
uniform sampler2D u_a, u_b;
uniform int u_mode;
uniform float u_opacity;
float one(float b, float s) {
  if (u_mode == 1) return b * s;
  if (u_mode == 2) return b + s - b * s;
  if (u_mode == 3) return b <= 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
  if (u_mode == 4) return min(b, s);
  if (u_mode == 5) return max(b, s);
  if (u_mode == 6) return b <= 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s));
  if (u_mode == 7) return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s);
  if (u_mode == 8) return s <= 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
  if (u_mode == 9) {
    if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
    float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
    return b + (2.0 * s - 1.0) * (d - b);
  }
  if (u_mode == 10) return abs(b - s);
  return s;
}
void main() {
  vec4 d = texelFetch(u_a, ivec2(gl_FragCoord.xy), 0), c = texelFetch(u_b, ivec2(gl_FragCoord.xy), 0);
  float a = c.a * u_opacity;
  if (a <= 0.0) { o_color = d; return; }
  vec3 b = d.a > 0.0 ? clamp(d.rgb / d.a, 0.0, 1.0) : vec3(0), s = clamp(c.rgb / c.a, 0.0, 1.0);
  float solid = d.a * (1.0 - a) + a;
  if (u_mode == 16) { o_color = vec4(min(b * d.a + s * a, 1.0), solid); return; }
  vec3 x = vec3(one(b.r, s.r), one(b.g, s.g), one(b.b, s.b));
  o_color = vec4(s * a * (1.0 - d.a) + b * d.a * (1.0 - a) + x * a * d.a, solid);
}`

/** The same as `cut_row` in `scar/cutout.blood`, which says what the numbers are. */
export const CUTOUT = `${HEAD}
uniform sampler2D u_a;
uniform float u_n[30];
uniform vec2 u_points[64];
float ramp(float x) { float t = clamp(x, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float side(float d, float soft, float g) { return soft > g ? ramp(d / soft + 1.0) : soft < -g ? ramp(-d / soft) : clamp(d / g + 0.5, 0.0, 1.0); }
float depth(vec2 q) {
  if (u_n[19] > 2.5) {
    int many = int(u_n[29]);
    float best = 1e18;
    bool in_ = false;
    for (int i = 0, j = many - 1; i < many; j = i++) {
      vec2 a = u_points[i], b = u_points[j], e = b - a, w = q - a, d = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
      best = min(best, dot(d, d));
      if ((a.y > q.y) != (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) in_ = !in_;
    }
    return in_ ? sqrt(best) : -sqrt(best);
  }
  vec2 d = q - vec2(u_n[20], u_n[21]), h = vec2(u_n[22], u_n[23]), p = abs(vec2(d.x * u_n[25] + d.y * u_n[26], d.y * u_n[25] - d.x * u_n[26]));
  if (u_n[19] > 1.5) { float k = length(p / h), m = length(p / h / h); return m <= 1e-6 ? min(h.x, h.y) : k * (1.0 - k) / m; }
  vec2 o = p - h + u_n[24];
  return u_n[24] - length(max(o, 0.0)) - min(max(o.x, o.y), 0.0);
}
void main() {
  vec4 c = texelFetch(u_a, ivec2(gl_FragCoord.xy), 0);
  vec2 p = gl_FragCoord.xy, q = vec2(u_n[0] * p.x + u_n[1] * p.y + u_n[2], u_n[3] * p.x + u_n[4] * p.y + u_n[5]), g = vec2(u_n[6], u_n[7]);
  vec4 b = vec4(u_n[9], u_n[10], u_n[11], u_n[12]), k = vec4(u_n[14], u_n[15], u_n[16], u_n[17]);
  float r = u_n[13], soft = u_n[18], a;
  if (r > 0.0) {
    vec2 d = max(b.xy + r - q, q - b.zw + r), f = clamp((r - d) / g + 0.5, 0.0, 1.0);
    a = d.x > 0.0 && d.y > 0.0 ? clamp((r - length(d)) / max(g.x, g.y) + 0.5, 0.0, 1.0) : f.x * f.y;
  } else { vec2 f = clamp(min(q - b.xy, b.zw - q) / g + 0.5, 0.0, 1.0); a = f.x * f.y; }
  a *= side(q.x - k.x, soft, g.x) * side(k.z - q.x, soft, g.x) * side(q.y - k.y, soft, g.y) * side(k.w - q.y, soft, g.y);
  if (u_n[19] > 0.5) {
    float d = depth(q), m = u_n[27] > u_n[8] ? ramp(d / u_n[27] + 0.5) : clamp(d / u_n[8] + 0.5, 0.0, 1.0);
    a *= u_n[28] > 0.5 ? 1.0 - m : m;
  }
  o_color = c * a;
}`

/** What `Frame.smear` in `scar/cutout.blood` does. */
export const SMEAR = `${HEAD}
uniform sampler2D u_a;
uniform vec2 u_size;
uniform vec3 u_ways[64];
uniform int u_many;
void main() {
  vec4 sum = vec4(0);
  vec3 p = vec3(gl_FragCoord.xy, 1);
  for (int i = 0; i < u_many; i++) sum += texture(u_a, vec2(dot(u_ways[i * 2], p), dot(u_ways[i * 2 + 1], p)) / u_size);
  o_color = sum / float(u_many);
}`

/** As it is, stretched over the target. */
export const COPY = `${HEAD}
uniform sampler2D u_a;
uniform vec2 u_size;
void main() { o_color = texture(u_a, gl_FragCoord.xy / u_size); }`

/** The same upside down, because a canvas counts from the bottom. */
export const SHOW = `${HEAD}
uniform sampler2D u_a;
uniform vec2 u_size;
void main() { vec2 p = gl_FragCoord.xy / u_size; o_color = vec4(texture(u_a, vec2(p.x, 1.0 - p.y)).rgb, 1); }`

/** One direction of a Gaussian of 4 to 8 pixels, or less. Past the edge lies the last pixel, or nothing. */
export const BLUR = `${HEAD}
uniform sampler2D u_a;
uniform vec2 u_step;
uniform float u_sigma;
uniform bool u_open;
vec4 at(vec2 uv) { return u_open && (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) ? vec4(0) : texture(u_a, uv); }
void main() {
  vec2 n = vec2(textureSize(u_a, 0)), uv = gl_FragCoord.xy / n, d = u_step / n;
  vec4 sum = at(uv);
  float all_ = 1.0, k = -0.5 / (u_sigma * u_sigma);
  int far = int(ceil(u_sigma * 3.0));
  for (int i = 1; i <= far; i += 2) {
    float a = float(i), b = a + 1.0, x = exp(a * a * k), y = exp(b * b * k), w = x + y, s = (a * x + b * y) / w;
    sum += (at(uv + d * s) + at(uv - d * s)) * w;
    all_ += 2.0 * w;
  }
  o_color = sum / all_;
}`

// Transitions. The mixes come from GL Transitions (https://github.com/gl-transitions/gl-transitions), each under the MIT licence, as Scar has them in
// `scar/gl.blood`, where their authors are named. `x` and `y` run from the bottom left there.
const JOIN = `${HEAD}
uniform sampler2D u_a, u_b;
uniform vec2 u_size;
uniform float u_p;
uniform vec2 u_way;
#define PI 3.141592653589793
vec4 A(vec2 q) { return texture(u_a, vec2(q.x, 1.0 - q.y)); }
vec4 B(vec2 q) { return texture(u_b, vec2(q.x, 1.0 - q.y)); }
bool within(vec2 q) { return q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0; }
float hash1(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
vec4 scene(vec2 q) {`
const TAIL = `}
void main() { vec2 q = gl_FragCoord.xy / u_size; q.y = 1.0 - q.y; o_color = clamp(scene(q), 0.0, 1.0); }`
// The same for those that count in pixels from the top left.
const PIXELS = `}
void main() { o_color = clamp(scene(gl_FragCoord.xy), 0.0, 1.0); }`
const old = "texture(u_a, q / u_size)", now = "texture(u_b, q / u_size)"

export const joins: Readonly<Record<number, string>> = {
  1: `${JOIN} return mix(${old}, ${now}, u_p); ${PIXELS}`,
  // The old scene leaves as the new one arrives beside it.
  2: `${JOIN}
    vec2 s = u_way * u_size, a = q - s * u_p, b = q - s * (u_p - 1.0);
    vec2 e = clamp(min(b + 0.5, u_size) - max(b - 0.5, vec2(0)), 0.0, 1.0), f = clamp(min(a + 0.5, u_size) - max(a - 0.5, vec2(0)), 0.0, 1.0);
    vec4 c = mix(${old}, texture(u_a, a / u_size), f.x * f.y);
    return mix(c, texture(u_b, b / u_size), e.x * e.y); ${PIXELS}`,
  3: `${JOIN}
    float k;
    if (u_way.y == 0.0) k = u_way.x > 0.0 ? u_size.x * u_p - q.x + 0.5 : q.x - u_size.x * (1.0 - u_p) + 0.5;
    else if (u_way.x == 0.0) k = u_way.y > 0.0 ? u_size.y * u_p - q.y + 0.5 : q.y - u_size.y * (1.0 - u_p) + 0.5;
    else {
      vec2 d = vec2(u_way.x > 0.0 ? q.x : u_size.x - q.x, u_way.y > 0.0 ? q.y : u_size.y - q.y);
      k = (2.0 * u_p - d.x / u_size.x - d.y / u_size.y) / length(1.0 / u_size) + 0.5;
    }
    return mix(${old}, ${now}, clamp(k, 0.0, 1.0)); ${PIXELS}`,
  5: `${JOIN}
    vec2 d = q - u_size / 2.0;
    float turn = atan(d.x, -d.y) / (2.0 * PI), far = length(d) * 2.0 * PI;
    if (turn < 0.0) turn += 1.0;
    float k = clamp((u_p - turn) * far + 0.5, 0.0, 1.0);
    // The first hand is an edge too.
    if (u_p < 1.0) k = max(min(k, clamp(turn * far + 0.5, 0.0, 1.0)), clamp((turn - 1.0) * far + 0.5, 0.0, 1.0));
    return mix(${old}, ${now}, k); ${PIXELS}`,
  6: `${JOIN} return mix(${old}, ${now}, clamp(length(u_size) / 2.0 * u_p - length(q - u_size / 2.0) + 0.5, 0.0, 1.0)); ${PIXELS}`,
  8: `${JOIN}
    vec4 a = A(q);
    float show = 0.5 + 0.5 * dot(a.rgb, vec3(0.299, 0.587, 0.114)) - u_p;
    if (show < 0.001) return B(q);
    float k = 1.0 - smoothstep(0.0, 0.1, show);
    vec3 burn = pow(mix(vec3(1, 0, 0), vec3(0.901960784, 0.901960784, 0.2), k), vec3(5));
    return vec4(mix(a.rgb, burn, u_p > 0.0001 ? k : 0.0), 1); ${TAIL}`,
  9: `${JOIN} float k = smoothstep(0.0, 1.0, u_p * 2.0 + q.x - 1.0); return mix(A((q - 0.5) * (1.0 - k) + 0.5), B((q - 0.5) * k + 0.5), k); ${TAIL}`,
  10: `${JOIN}
    vec2 d = q - 0.5;
    float k = (sin(u_p * length(d) * 100.0 - u_p * 50.0) + 0.5) / 30.0 * u_p;
    return mix(A(q + d * k), B(q), smoothstep(0.2, 1.0, u_p)); ${TAIL}`,
  11: `${JOIN}
    float d = 0.1 * (0.5 - abs(0.5 - u_p));
    vec4 a = vec4(0), b = vec4(0);
    for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) { vec2 s = q + d * (vec2(i, j) / 6.0 - 0.5); a += A(s); b += B(s); }
    return mix(a, b, u_p) / 36.0; ${TAIL}`,
  12: `${JOIN}
    float ratio = u_size.x / u_size.y;
    vec4 c[2];
    for (int k = 0; k < 2; k++) {
      float turn = k == 0 ? 0.5235987755982988 * u_p : -0.5235987755982988 * (1.0 - u_p), far = k == 0 ? u_p : 1.0 - u_p;
      float s = sin(turn), n = cos(turn);
      vec2 d = (q - 0.5) * vec2(ratio, 1) / (n + max(ratio, 1.0 / ratio) * abs(s));
      vec2 u = vec2((d.x * n - d.y * s) / ratio, d.x * s + d.y * n);
      c[k] = vec4(0);
      for (int i = 0; i < 16; i++) { vec2 at = 0.5 + u * (1.0 - far * 0.35 * float(i) / 15.0); c[k] += k == 0 ? A(at) : B(at); }
    }
    return mix(c[0], c[1], u_p) / 16.0; ${TAIL}`,
  13: `${JOIN}
    vec2 d = q - 0.5;
    float near = 1.0 - smoothstep(0.0, 1.0, u_p * 2.0), far = 1.0 - smoothstep(0.0, 1.0, (1.0 - u_p) * 2.0);
    if (u_p < 0.49) return mix(A(0.5 + d * near), B(q), smoothstep(0.8, 1.0, u_p));
    if (u_p < 0.51) return mix(A(0.5 + d * near), B(0.5 + d * far), smoothstep(0.8, 1.0, u_p));
    return mix(B(0.5 + d * far), A(q), smoothstep(0.8, 1.0, 1.0 - u_p)); ${TAIL}`,
  14: `${JOIN}
    const float cut = 0.45454545454545453;
    float k = u_p / cut, r = 1.0 - (u_p - cut) / (1.0 - cut), away = (u_p - cut) * 20.0;
    vec4 c = u_p < cut ? A((q - 0.5) / (1.0 + 0.04 * k * k) + 0.5) : B((q - 0.5) / (1.04 + 0.03 * (1.0 - r * r)) + 0.5);
    float flash = max(away < 0.0 ? 1.0 + away : 1.0 - away / 2.0, 0.0);
    return mix(c, vec4(0.960784314, 0.949019608, 0.929411765, 1), flash * 0.2); ${TAIL}`,
  // Each pixel is the average of a stretch, up to half the frame long. 48 samples stand for the whole of it.
  15: `${JOIN}
    float e = u_p * u_p * u_p * (u_p * (u_p * 6.0 - 15.0) + 10.0), len = min(e, 1.0 - e), k = smoothstep(0.4, 0.6, u_p);
    vec2 to = vec2(abs(u_way.x), abs(u_way.y));
    float shift = u_way.x + u_way.y > 0.0 ? e : -e;
    vec4 c = vec4(0);
    for (int i = 0; i < 48; i++) { vec2 s = fract(vec2(q.x, 1.0 - q.y) + to * shift + to * len * ((float(i) + 0.5) / 48.0 - 0.5)); c += mix(texture(u_a, s), texture(u_b, s), k); }
    return c / 48.0; ${TAIL}`,
  // Scar runs these two backwards with the scenes exchanged, as Remotion does.
  16: `${JOIN}
    float p = 1.0 - u_p, r = u_p, s1 = mix(1.0, 3.0, p), s2 = mix(1.0, 3.0, r);
    vec2 a = vec2(q.x * s1 / (1.0 - 0.2 * p), (q.y - 0.5) * s1 / (1.0 - s1 * 0.2 * p * q.x) + 0.5);
    vec2 b = vec2((q.x - 1.0) * s2 / (1.0 - 0.2 * r) + 1.0, (q.y - 0.5) * s2 / (1.0 - s2 * 0.2 * r * (0.5 - q.x)) + 0.5);
    if (within(a) && (p < 0.5 || !within(b))) return B(a);
    if (within(b)) return A(b);
    vec4 c = vec4(0, 0, 0, 1);
    vec2 u = vec2(a.x, -1.2 * a.y - 0.02), v = vec2(b.x, -1.2 * b.y - 0.02);
    if (within(u)) c.rgb += B(u).rgb * 0.4 * u.y;
    if (within(v)) c.rgb += A(v).rgb * 0.4 * v.y;
    return c; ${TAIL}`,
  17: `${JOIN}
    float p = 1.0 - u_p, t = p * 2.0;
    float k = p <= 0.0 ? 0.0 : p >= 1.0 ? 1.0 : t < 1.0 ? 0.5 * pow(2.0, 10.0 * (t - 1.0)) : 0.5 * (2.0 - pow(2.0, -10.0 * (t - 1.0)));
    float power = -0.2 * (cos(PI * p / 0.5) - 1.0), jitter = hash1(q), all_ = 0.0;
    vec2 c = vec2(0.25 + 0.5 * p, 0.5) - q;
    vec4 sum = vec4(0);
    for (int i = 0; i <= 40; i++) { float at = (float(i) + jitter) / 40.0, w = 4.0 * (at - at * at); vec2 u = q + c * at * power; sum += mix(B(u), A(u), k) * w; all_ += w; }
    return sum / all_; ${TAIL}`,
  18: `${JOIN}
    bool first = u_p < 0.5;
    float phase = first ? u_p * 2.0 : (u_p - 0.5) * 2.0, turn = 6.0 * 0.039269908 * (first ? phase : phase - 1.0), s = first ? mix(1.0, 1.2, phase) : mix(1.2, 1.0, phase), ratio = u_size.x / u_size.y;
    vec2 d = (q - 0.5) / s * vec2(ratio, 1);
    vec2 u = vec2((d.x * cos(turn) - d.y * sin(turn)) / ratio, d.x * sin(turn) + d.y * cos(turn)) + 0.5;
    return (first ? A(u) : B(u)) + (first ? phase : 1.0 - phase); ${TAIL}`,
  19: `${JOIN}
    float p = u_p, shade = max(0.7, abs(p - 0.5) * 2.0);
    bool turned = q.x >= 1.0 - p;
    if (q.x < 0.5) return turned ? vec4(B(vec2((q.x - 0.5) / (p - 0.5) * 0.5 + 0.5, (q.y - 0.5) / (0.5 + (1.0 - p) * (0.5 - q.x) / 0.5) * 0.5 + 0.5)).rgb * shade, 1) : A(q);
    return turned ? B(q) : vec4(A(vec2((q.x - p) / (0.5 - p) * 0.5, (q.y - 0.5) / (0.5 + p * (q.x - 0.5) / 0.5) * 0.5 + 0.5)).rgb * shade, 1); ${TAIL}`,
  20: `${JOIN}
    return vec4(0); }
uniform vec4 u_rate[13];
uniform vec3 u_spot[13];
uniform vec4 u_burn; // zoom, blur, how far the scenes have changed, strength
uniform vec2 u_ring[50];
float signed_(float a, float b) { float v = pow(abs(a), b); return a < 0.0 ? -v : v; }
void main() {
  vec2 q = gl_FragCoord.xy / u_size;
  float f = 0.0;
  for (int i = 0; i < 13; i++) { f += sin(q.x * u_rate[i].x + u_rate[i].y) * sin(q.y * u_rate[i].z + u_rate[i].w); f += 1.0 - clamp(length(q - u_spot[i].xy) * u_spot[i].z, 0.0, 1.0); }
  f = (f + 4.0) / 11.0;
  vec3 light = vec3(f, signed_(f * 0.7, 2.0 - u_burn.w), signed_(f * 0.6, 1.3)) * u_burn.w;
  vec2 u = (q - 0.5) * u_burn.x + 0.5;
  vec3 sum = vec3(0);
  for (int i = 0; i < 50; i++) { vec2 s = u + u_ring[i] * (hash1(vec2(i, u.x + u.y)) + u_burn.y) * u_burn.y; sum += mix(texture(u_a, s), texture(u_b, s), u_burn.z).rgb; }
  o_color = vec4(clamp(sum * 0.02 + light, 0.0, 1.0), 1);
}`,
}

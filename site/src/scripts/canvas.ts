// The canvas at the top. A drag cuts it, the cut opens, and the video behind shows through.
// When there are too many cuts the oldest one closes and leaves a scar.
// The graphics card draws the cloth in one pass, and only while something moves.

const MOST = 7;
const SHADER = `precision highp float;
uniform vec2 size; uniform float dpr; uniform sampler2D ink; uniform vec4 cut[${MOST}]; uniform float open[${MOST}]; uniform vec3 cloth, word; uniform float relief;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  float shade = 0., hole = 0., deep = 0.;
  for (int i = ${MOST - 1}; i >= 0; i--) {
    float o = open[i]; if (o == 0.) continue;
    vec2 a = cut[i].xy, b = cut[i].zw, d = b - a; float len = length(d); if (len < 2.) continue;
    vec2 t = d / len, n = vec2(-t.y, t.x); vec2 q = p - (a + b) * .5;
    float u = dot(q, t) / (len * .5), v = dot(q, n);
    float w = o * min(len * .085, 74. * dpr) * pow(max(0., 1. - u * u), 1.35);
    float reach = len * .11 + 10. * dpr, away = abs(v) - w, s = sign(v);
    if (away < 0.) {
      hole = max(hole, smoothstep(0., 1.4 * dpr, -away));
      // The upper lip throws a shadow on what is behind.
      float up = n.y > 0. ? v + w : w - v;
      deep = max(deep, .62 * exp(-up / (7. * dpr + w * .28)));
    }
    // The cloth is pushed aside, and its edge curls in: one lip catches the light and the other turns away from it.
    float far = max(0., away), near = exp(-far / (reach * .22)), side = s * (n.y > 0. ? 1. : -1.), lift = min(1., w / (10. * dpr));
    shade += lift * (side * .26 * near - .5 * exp(-far / (3.2 * dpr)) * (side > 0. ? .25 : 1.));
    // Pull lines at the two ends.
    shade += o * .07 * smoothstep(1.35, .4, abs(u)) * exp(-abs(v) / (reach * .8)) * sin(v / (5. * dpr) + u * 9.) * smoothstep(.75, 1.05, abs(u));
    p -= away < 0. ? n * v : n * s * w * exp(-far / reach);
  }
  vec4 k = texture2D(ink, p / size);
  vec2 c = p / dpr;
  float weave = (sin(c.x * 2.9) * sin(c.y * 2.9)) * .022 + (noise(c * vec2(.5, .06)) + noise(c * vec2(.06, .5)) - 1.) * .035;
  float fall = .06 - .13 * length(p / size - vec2(.3, .15)) + (noise(c * .006) - .5) * .05;
  float lit = weave + fall + shade;
  // Paper is nearly white already, so light can only add a little there before it is lost.
  lit = min(lit, .035 + relief);
  // Dark cloth hardly shows a shadow, so its light is added on top.
  vec3 col = mix(cloth, word, k.r) * (1. + lit) + lit * relief;
  // A scar is a raised line of the cloth's own colour, or of the word's where it crosses one: lit from above, dark below.
  float e = 1.4 * dpr;
  float h0 = texture2D(ink, (p - vec2(0., e)) / size).g, h1 = texture2D(ink, (p + vec2(0., e)) / size).g;
  col += (h1 - h0) * .3 * mix(1., .5, step(.5, relief * 9.)) - k.g * .09 * (1. - k.r) * step(relief, .01) + k.g * .06 * step(.01, relief) * (1. - k.r) + k.g * .1 * k.r * step(relief, .01);
  float a = 1. - hole;
  gl_FragColor = vec4(col * a, a + hole * deep);
}`;

/** `hand`: cut by a person, so it lands with the spring. The others follow a curve. */
interface Cut { a: [number, number]; b: [number, number]; open: number; speed: number; to: number; hand: boolean; from: number; at: number }

/** The y of a CSS cubic-bezier at x. */
const curve = (x1: number, y1: number, x2: number, y2: number) => (x: number) => {
  let low = 0, high = 1, t = x;
  for (let i = 0; i < 24; i++) { t = (low + high) / 2; if (3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3 < x) low = t; else high = t; }
  return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3;
};
// The design system's --ease-out, --ease-in-out and --ease-spring.
const EASE_OUT = curve(0.23, 1, 0.32, 1), EASE_IN_OUT = curve(0.77, 0, 0.175, 1), STIFFNESS = 320, DAMPING = 20;

/** The video behind the canvas, and its button. */
function film(hero: HTMLElement) {
  const video = hero.querySelector("video")!, button = hero.querySelector<HTMLButtonElement>("[data-pause]")!, still = matchMedia("(prefers-reduced-motion: reduce)");
  let wanted = !still.matches;
  const tell = () => { button.textContent = video.paused ? "Play video" : "Pause video"; };
  // A browser may refuse to start a video by itself.
  const play = () => { if (!video.src) video.src = video.dataset.src!; video.play().then(tell, tell); };
  video.addEventListener("play", tell); video.addEventListener("pause", tell); tell();
  button.addEventListener("click", () => { wanted = video.paused; if (wanted) play(); else video.pause(); });
  new IntersectionObserver(([e]) => { if (!e!.isIntersecting) video.pause(); else if (wanted && video.src) play(); }).observe(hero);
  const first = () => { if (wanted) play(); };
  if (document.readyState === "complete") first(); else addEventListener("load", first, { once: true });
}

type Line = [[number, number], [number, number]];
/** The cuts that are there at the start. They keep clear of the headline, so it can be read on every picture of the video. */
export function opening(title: HTMLElement, canvas: HTMLElement): Line[] {
  const box = canvas.getBoundingClientRect(), w = box.width, h = box.height;
  const words = [...title.querySelectorAll("span")].map((s) => { const r = document.createRange(); r.selectNodeContents(s); const b = r.getBoundingClientRect(); return { right: b.right - box.left, top: b.top - box.top, bottom: b.bottom - box.top }; });
  const wide = ([a, b]: Line) => Math.min(Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h) * 0.085, 74);
  // The cloth beside a cut moves too, so a little more than the opening stays free.
  const clear = (l: Line) => Array.from({ length: 33 }, (_, i) => i / 32).every((p) => {
    const y = (l[0][1] + (l[1][1] - l[0][1]) * p) * h, x = (l[0][0] + (l[1][0] - l[0][0]) * p) * w - wide(l) * (1 - (2 * p - 1) ** 2) ** 1.35 - 16;
    return words.every((t) => y < t.top || y > t.bottom || x > t.right);
  });
  const row = (from: number, to: number, lean: number, most: number) => {
    const lines: Line[] = [];
    for (let right = 0.985; lines.length < most;) {
      const l: Line = [[right, from], [right - lean, to]];
      if (!clear(l)) break;
      lines.unshift(l); right -= (wide(l) * 2 + 22) / w;
    }
    return lines;
  };
  if (w < 700) return [[0.12, 0.46], [0.5, 0.86]].flatMap(([from, to]) => [0.16, 0.11, 0.06, 0.02].map((lean) => row(from!, to!, lean, 1)).find((l) => l.length) ?? []);
  return [[0.08, 0.92], [0.13, 0.85], [0.19, 0.77]].map(([from, to]) => row(from!, to!, 0.08, 3)).reduce((best, l) => l.length > best.length ? l : best);
}

export function start(hero: HTMLElement) {
  const page = document.documentElement.classList;
  film(hero);
  if (!cloth(hero)) page.add("flat");
}

/** The cloth itself. False when there is no WebGL. */
function cloth(hero: HTMLElement): boolean {
  const canvas = hero.querySelector("canvas")!, title = hero.querySelector("h1")!;
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return false;
  const still = matchMedia("(prefers-reduced-motion: reduce)"), dark = matchMedia("(prefers-color-scheme: dark)");
  const part = (kind: number, text: string) => { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); return s; };
  let at: Record<string, WebGLUniformLocation | null> = {};
  /** Everything the graphics card keeps. It runs again after the card took it away. */
  const build = () => {
    const program = gl.createProgram()!;
    gl.attachShader(program, part(gl.VERTEX_SHADER, "attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }"));
    gl.attachShader(program, part(gl.FRAGMENT_SHADER, SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(program, 0, "at"); gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    at = Object.fromEntries(["size", "dpr", "cut", "open", "cloth", "word", "relief"].map((n) => [n, gl.getUniformLocation(program, n)]));
    return true;
  };
  if (!build()) return false;

  const token = (name: string) => { const v = parseInt(getComputedStyle(document.documentElement).getPropertyValue(name).trim().slice(1), 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };

  // The words and the scars, drawn once and handed to the shader: words in red, scars in green.
  const ink = document.createElement("canvas"), pen = ink.getContext("2d")!;
  // Cuts and scars are kept as parts of the width and height, so they stay in place when the window changes.
  let cuts: Cut[] = [], scars: Pick<Cut, "a" | "b">[] = [], w = 0, h = 0, dpr = 1, frame = 0, last = 0;

  const lens = (a: [number, number], b: [number, number], wide: number) => {
    const [x0, y0, x1, y1] = [a[0] * w, a[1] * h, b[0] * w, b[1] * h], l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (-(y1 - y0) / l) * wide, ny = ((x1 - x0) / l) * wide, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    pen.beginPath(); pen.moveTo(x0, y0); pen.quadraticCurveTo(mx + nx, my + ny, x1, y1); pen.quadraticCurveTo(mx - nx, my - ny, x0, y0); pen.fill();
  };
  const print = () => {
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.globalCompositeOperation = "source-over"; pen.fillStyle = "#000"; pen.fillRect(0, 0, ink.width, ink.height);
    pen.setTransform(dpr, 0, 0, dpr, 0, 0); pen.globalCompositeOperation = "lighter";
    const box = canvas.getBoundingClientRect(), style = getComputedStyle(title);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`; pen.letterSpacing = style.letterSpacing; pen.textBaseline = "alphabetic"; pen.fillStyle = "#f00";
    const size = pen.measureText("x");
    for (const l of title.querySelectorAll("span")) {
      if (!l.offsetWidth) continue;
      const r = l.getBoundingClientRect();
      pen.fillText(l.textContent!.trim(), r.left - box.left, r.top - box.top + (r.height - size.fontBoundingBoxAscent - size.fontBoundingBoxDescent) / 2 + size.fontBoundingBoxAscent);
    }
    pen.fillStyle = "#0f0"; for (const s of scars) lens(s.a, s.b, 5);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, ink);
  };
  const draw = () => {
    const xy = new Float32Array(MOST * 4), open = new Float32Array(MOST);
    cuts.forEach((c, i) => { xy.set([c.a[0] * w * dpr, c.a[1] * h * dpr, c.b[0] * w * dpr, c.b[1] * h * dpr], i * 4); open[i] = Math.max(0, c.open); });
    gl.uniform2f(at.size!, canvas.width, canvas.height); gl.uniform1f(at.dpr!, dpr); gl.uniform1f(at.relief!, dark.matches ? 0.16 : 0);
    gl.uniform3fv(at.cloth!, token("--secondary")); gl.uniform3fv(at.word!, token("--foreground"));
    gl.uniform4fv(at.cut!, xy); gl.uniform1fv(at.open!, open);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const step = (now: number) => {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016); last = now;
    let moving = false, closed = false;
    for (const c of cuts) {
      if (still.matches) { c.open = c.to; c.speed = 0; }
      else if (c.hand && c.to) for (let i = 0; i < 4; i++) { c.speed += ((c.to - c.open) * STIFFNESS - c.speed * DAMPING) * (dt / 4); c.open += c.speed * (dt / 4); }
      else { const p = Math.min(1, Math.max(0, now - c.at) / (c.to ? 900 : 700)); c.open = c.from + (c.to - c.from) * (c.to ? EASE_OUT : EASE_IN_OUT)(p); if (p === 1) c.open = c.to; }
      if (Math.abs(c.to - c.open) < 0.002 && Math.abs(c.speed) < 0.01) { c.open = c.to; c.speed = 0; if (!c.to) closed = true; } else moving = true;
    }
    if (closed) { scars.push(...cuts.filter((c) => !c.to && !c.open)); if (scars.length > 60) scars.shift(); cuts = cuts.filter((c) => c.to || c.open); print(); }
    draw(); frame = moving ? requestAnimationFrame(step) : 0;
  };
  const go = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } };
  const aim = (c: Cut, to: number) => { c.from = c.open; c.at = performance.now(); c.to = to; go(); };
  const add = (a: [number, number], b: [number, number], to = 1, hand = false) => {
    const live = cuts.filter((c) => c.to);
    if (live.length >= (w < 700 ? 4 : MOST - 1)) aim(live[0]!, 0);
    // Someone who cuts faster than the cloth can close.
    if (cuts.length >= MOST) { scars.push(cuts.shift()!); print(); }
    const c: Cut = { a, b, open: 0.001, speed: 0, to, hand, from: 0, at: performance.now() }; cuts.push(c); go(); return c;
  };
  const fit = () => {
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    w = r.width; h = r.height; dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (w * h)));
    canvas.width = ink.width = Math.round(w * dpr); canvas.height = ink.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height); print(); draw();
  };

  let held: { id: number; x: number; y: number; cut?: Cut } | undefined;
  const spot = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / w, (e.clientY - r.top) / h]; };
  canvas.addEventListener("pointerdown", (e) => { if (e.button) return; const [x, y] = spot(e); held = { id: e.pointerId, x, y }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (held?.id !== e.pointerId) return;
    const b = spot(e), far = Math.hypot((b[0] - held.x) * w, (b[1] - held.y) * h);
    if (!held.cut && far > 14) held.cut = add([held.x, held.y], b, 0.3, true);
    if (held.cut) { held.cut.b = b; go(); }
  });
  const drop = (e: PointerEvent) => { if (held?.id !== e.pointerId) return; if (held.cut) aim(held.cut, 1); held = undefined; };
  canvas.addEventListener("pointerup", drop); canvas.addEventListener("pointercancel", drop);

  /** Draws a cut from one point to another by itself, as a hand would. */
  const slice = (a: [number, number], b: [number, number], ms = 500) => {
    if (still.matches) { add(a, b); return; }
    const c = add(a, [...a], 0.3), from = performance.now();
    const run = (now: number) => { const p = Math.min(1, Math.max(0, now - from) / ms), q = EASE_OUT(p); c.b = [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q]; go(); if (p < 1) requestAnimationFrame(run); else aim(c, 1); };
    requestAnimationFrame(run);
  };
  hero.querySelector("[data-cut]")!.addEventListener("click", () => {
    const x = 0.12 + Math.random() * 0.76, lean = (Math.random() - 0.5) * 0.3, top = 0.1 + Math.random() * 0.2, end = 0.7 + Math.random() * 0.22;
    slice([x + lean / 2, top], [x - lean / 2, end]);
  });

  const page = document.documentElement.classList;
  // The still cuts stand in until the card is back. The cuts and scars somebody made are kept.
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cancelAnimationFrame(frame); frame = 0; held = undefined; page.remove("cloth"); page.add("flat"); });
  canvas.addEventListener("webglcontextrestored", () => { if (!build()) return; fit(); page.remove("flat"); page.add("cloth"); go(); });
  dark.addEventListener("change", draw);
  void document.fonts.load('600 100px "Inter Variable"', "Make videos").finally(() => {
    fit(); if (!gl.isContextLost()) page.add("cloth");
    new ResizeObserver(fit).observe(canvas);
    opening(title, canvas).forEach(([a, b], i) => setTimeout(() => slice(a, b), still.matches ? 0 : 450 + [0, 210, 370][i]!));
  });
  return true;
}

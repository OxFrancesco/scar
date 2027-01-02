// The start page's own film: three shots fall into a timeline, get cut, close their gap and play. It's drawn in one canvas, and its pictures are dithered: each
// point of the paper either has ink or none. With the pointer over the timeline the playhead follows it. It rests while the page is hidden, and stands still for
// people who want less motion.

const WIDE = 640, HIGH = 424, VIEW = { x: 0, y: 0, w: 640, h: 272 }, GRID = [214, 91] as const, LOOP = 13.2
const BAYER = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) { const b = m; m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * b[y % n]![x % n]! + [0, 2, 3, 1][(y >= n ? 2 : 0) + (x >= n ? 1 : 0)]!)) } return m.flat().map((v) => (v + 0.5) / 64) })()
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a: number, b: number, k: number) => a + (b - a) * k
/** How far something is between two moments, from 0 to 1. */
const part = (t: number, from: number, long: number) => clamp((t - from) / long)
const out = (k: number) => 1 - (1 - k) ** 4, both = (k: number) => k < 0.5 ? 8 * k ** 4 : 1 - (2 - 2 * k) ** 4 / 2
/** A spring that lands without swinging: the curve of something heavy that's put down. */
const land = (k: number) => 1 - (1 + 7 * k) * Math.exp(-7 * k)
const wave = (x: number, s: number) => Math.sin(x * 1.7 + s) * 0.5 + Math.sin(x * 3.1 + s * 2.3) * 0.3 + Math.sin(x * 6.3 + s * 0.7) * 0.12

/** A shot: how light the picture is at a point, and how much of the accent it has. `x` goes from -1.18 to 1.18 and `y` from -0.5 to 0.5, downwards. */
type Shot = (x: number, y: number, t: number) => readonly [light: number, accent: boolean]
const dawn: Shot = (x, y, t) => {
  const far = 0.16 + wave(x * 1.3 + t * 0.05, 1) * 0.07, near = 0.31 + wave(x * 0.9 + t * 0.12, 4) * 0.08, sy = 0.16 - t * 0.055, d = Math.hypot(x - 0.28, y - sy)
  if (y > near) return [0.06 + (y - near) * 0.1, false]; if (y > far) return [0.34 - (y - far) * 0.5, false]
  if (d < 0.17) return [0.45, true]; return [clamp(0.98 - Math.max(0, d - 0.17) * 0.42 - (0.5 - y) * 0.16, 0.3, 1), false]
}
const night: Shot = (x, y, t) => {
  const mx = -0.3 + t * 0.03, my = -0.14, d = Math.hypot(x - mx, y - my)
  if (y > 0.2) { const k = (y - 0.2) / 0.3, path = Math.abs(x - mx) < 0.07 + k * 0.2 + Math.sin(y * 90 + t * 3) * 0.03 * (1 + k), line = Math.sin(y * (150 - 70 * k) + Math.sin(x * 5 + t) * 1.2 - t * 2); return [path && line > -0.2 ? 0.9 : 0.1 + Math.max(0, line) * 0.16, false] }
  if (d < 0.19) { const spots = Math.hypot(x - mx + 0.06, y - my + 0.05) < 0.045 || Math.hypot(x - mx - 0.07, y - my - 0.03) < 0.06 || Math.hypot(x - mx + 0.02, y - my - 0.1) < 0.03; return [spots ? 0.72 : 0.97, false] }
  const s = Math.sin(Math.round(x * 46) * 12.9898 + Math.round(y * 46) * 78.233) * 43758.5453, star = s - Math.floor(s) > 0.985; return [star ? 1 : clamp(0.1 + Math.max(0, 0.5 - d) * 0.5), false]
}
const launch: Shot = (x, y, t) => {
  const up = 0.12 - t * t * 0.045, rx = x - 0.05, body = y > up - 0.3 && y < up, wide = y < up - 0.2 ? 0.045 * Math.sqrt(clamp((y - up + 0.3) / 0.1)) : 0.045, flame = y - up
  if (body && Math.abs(rx) < wide) return [rx > 0.012 ? 0.5 : 0.98, false]; if (flame >= 0 && flame < 0.24 && Math.abs(rx) < 0.05 * (1 - flame / 0.26) + 0.008 * Math.sin(y * 60 - t * 30)) return [0.45, true]
  const puff = (cx: number, r: number, s: number) => Math.hypot(rx - cx * (1 + t * 0.16), (y - 0.46) * 1.15) < r * (0.8 + t * 0.1) + 0.02 * Math.sin(Math.atan2(y - 0.46, rx - cx) * 7 + s + t * 2)
  if (puff(0, 0.17, 0) || puff(-0.26, 0.15, 2) || puff(0.27, 0.16, 4) || puff(-0.5, 0.11, 1) || puff(0.52, 0.1, 3)) return [clamp(0.93 - Math.abs(rx) * 0.25 - Math.max(0, y - 0.34) * 0.9), false]
  if (y > 0.43) return [0.08, false]; return [clamp(0.66 - (0.5 - y) * 0.42), false]
}
const SHOTS = [dawn, night, launch] as const

/** Where everything is at a moment. Places in the timeline count from 0 to 10. */
interface Clip { readonly shot: number; readonly x: number; readonly w: number; readonly from: number; readonly up: number; readonly a: number }
const at = (t: number) => {
  const drop = [0.45, 0.8, 1.15], gone = part(t, 5.75, 0.35), shut = both(part(t, 6.05, 0.55)), leave = (i: number) => out(part(t, 12 + i * 0.06, 0.45)), clips: Clip[] = [], parts: ReadonlyArray<readonly [shot: number, x: number, w: number, from: number, i: number]> = t < 5.45 ? [[0, 0, 3, 0, 0], [1, 3, 4.4, 0, 1], [2, 7.4, 2.6, 0, 2]] : [[0, 0, 3, 0, 0], [1, 3, 2.3, 0, 1], [1, 5.3, 2.1, 2.3, 3], [2, mix(7.4, 5.3, shut), 2.6, 0, 2]]
  for (const [shot, x, w, from, i] of parts) { const k = i === 3 ? 1 : land(part(t, drop[i]!, 0.75)), cut = i === 3 ? out(gone) : 0, l = leave(i === 3 ? 1 : i); clips.push({ shot, x: x - l * 0.5, w, from, up: (1 - k) * -64 + cut * 16, a: clamp(part(t, i === 3 ? 0 : drop[i]!, 0.2)) * (1 - cut) * (1 - l) }) }
  const head = t < 2.5 ? 0 : t < 5.2 ? mix(0, 5.3, part(t, 2.5, 2.7)) : t < 6.7 ? 5.3 : mix(5.3, 7.9, part(t, 6.7, 2.9)); return { clips, head, seen: part(t, 2.2, 0.3) * (1 - part(t, 11.9, 0.3)), sound: out(part(t, 1.5, 0.9)), end: t < 6.05 ? 10 : mix(10, 7.9, shut), title: land(part(t, 1.9, 0.6)), bye: leave(0), blade: t > 5.2 && t < 5.9 ? Math.sin(part(t, 5.2, 0.7) * Math.PI) : 0 }
}

export interface Film { readonly over: (on: boolean) => void; readonly stop: () => void }
export const film = (node: HTMLElement): Film => {
  const cv = document.createElement("canvas"), c = cv.getContext("2d")!, small = document.createElement("canvas"), s = small.getContext("2d", { willReadFrequently: true })!, still = matchMedia("(prefers-reduced-motion: reduce)"), dark = matchMedia("(prefers-color-scheme: dark)")
  small.width = GRID[0]; small.height = GRID[1]; const dots = s.createImageData(GRID[0], GRID[1]), thumbs = new Map<string, HTMLCanvasElement>(); cv.ariaHidden = "true"; node.append(cv)
  let ink = [0, 0, 0], accent = [0, 0, 0], colour = { line: "", quiet: "", paper: "", accent: "", text: "", fill: "" }, k = 1, run = 0, began = performance.now(), paused = 0, hover: number | undefined, over = false, asked = 0
  const rgb = (v: string) => { s.clearRect(0, 0, 1, 1); s.fillStyle = v; s.fillRect(0, 0, 1, 1); return [...s.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const paint = () => { const g = getComputedStyle(document.documentElement), v = (n: string) => g.getPropertyValue(n).trim(); colour = { line: v("--input"), quiet: v("--muted"), paper: v("--background"), accent: v("--primary"), text: v("--foreground"), fill: v("--accent") }; ink = rgb(colour.text); accent = rgb(colour.accent); thumbs.clear() }
  /** A shot as points of ink. On dark paper the ink is light, so it goes where the picture is. */
  const shoot = (to: CanvasRenderingContext2D, img: ImageData, shot: number, t: number, fade: number, near = 1) => {
    const { width: w, height: h, data: d } = img, night_ = dark.matches, f = SHOTS[shot]!
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [l, a] = f((x / (w - 1) - 0.5) * (w / h) * near, (y / (h - 1) - 0.5) * near + (1 - near) * 0.3, t), b = BAYER[(y & 7) * 8 + (x & 7)]!, on = a ? 0.78 > b : night_ ? l * 0.92 > b : l < b, i = (y * w + x) * 4, p = a ? accent : ink; d[i] = p[0]!; d[i + 1] = p[1]!; d[i + 2] = p[2]!; d[i + 3] = on && b < 1.2 * fade - 0.1 + b * (fade >= 1 ? 1 : 0) + (fade >= 1 ? 1 : 0) ? 255 : 0 }
    to.putImageData(img, 0, 0)
  }
  const thumb = (shot: number, n: number) => { const key = `${shot} ${n}`; let b = thumbs.get(key); if (!b) { b = document.createElement("canvas"); b.width = 48; b.height = 22; const x = b.getContext("2d")!; shoot(x, x.createImageData(48, 22), shot, n * 0.7, 1, shot === 2 ? 0.62 : 0.85); thumbs.set(key, b) } return b }
  const box = (x: number, y: number, w: number, h: number, r: number) => { c.beginPath(); c.roundRect(x, y, Math.max(0, w), h, Math.min(r, w / 2)) }
  const LEFT = 20, PER = (WIDE - 40) / 10, V2 = 296, V1 = 324, A1 = 378, px = (x: number) => LEFT + x * PER
  const draw = (t: number) => {
    const m = at(t), head = hover !== undefined && m.seen >= 1 ? clamp((hover - LEFT) / PER, 0, m.end) : m.head, now = m.clips.find((x) => x.a > 0.5 && head >= x.x && head < x.x + x.w) ?? m.clips.filter((x) => x.a > 0.5).at(-1)
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, WIDE, HIGH); c.globalAlpha = over ? 0.35 : 1; const A = c.globalAlpha
    // The viewer: the shot under the playhead, which comes in as more and more points.
    box(VIEW.x, VIEW.y, VIEW.w, VIEW.h, 10); c.fillStyle = colour.quiet; c.fill()
    const shown = part(t, 1.1, 0.7) * (1 - part(t, 12, 0.5)); if (now && shown > 0) { shoot(s, dots, now.shot, now.from + Math.max(0, head - now.x), shown); c.save(); box(VIEW.x, VIEW.y, VIEW.w, VIEW.h, 10); c.clip(); c.imageSmoothingEnabled = false; c.drawImage(small, VIEW.x, VIEW.y, VIEW.w, VIEW.h); c.restore() }
    if (shown >= 1 && head > 0.6 && head < 3) { const k2 = out(part(head, 0.6, 0.35)) * (1 - part(head, 2.7, 0.3)); c.globalAlpha = A * k2; c.fillStyle = colour.paper; box(28, 222 + (1 - k2) * 10, 150, 26, 6); c.fill(); c.fillStyle = colour.text; box(40, 232 + (1 - k2) * 10, 84, 6, 3); c.fill(); c.globalAlpha = A }
    // The tracks.
    for (const [y, h] of [[V2, 20], [V1, 46], [A1, 30]] as const) { box(LEFT - 20, y, WIDE, h, 6); c.fillStyle = colour.quiet; c.fill() }
    if (m.title > 0 && m.bye < 1) { c.globalAlpha = A * clamp(m.title * 2) * (1 - m.bye); box(px(0.6 - m.bye * 0.5), V2 + 2 - (1 - m.title) * 30, 2.4 * PER, 16, 5); c.fillStyle = colour.text; c.fill(); c.globalAlpha = A }
    for (const x of m.clips) {
      if (x.a <= 0) continue; c.globalAlpha = A * x.a; const l = px(x.x) + 1, w = x.w * PER - 2, y = V1 + 2 + x.up; c.save(); box(l, y, w, 42, 6); c.fillStyle = colour.paper; c.fill(); c.clip(); c.imageSmoothingEnabled = false; for (let i = 0; i * 92 < w; i++) c.drawImage(thumb(x.shot, i + Math.round(x.from)), l + i * 92, y, 92, 42); c.restore()
      const on = x === now && m.seen >= 1; box(l + 0.5, y + 0.5, w - 1, 41, 6); c.lineWidth = on ? 1.75 : 1; c.strokeStyle = on ? colour.text : colour.line; c.stroke()
    }
    c.globalAlpha = A * (1 - m.bye); c.fillStyle = colour.line; for (let i = 0; i < 150; i++) { const x = i / 15; if (x > m.end - 0.05 || x > m.sound * 10) break; const h = 4 + 18 * Math.abs(wave(i * 0.37, 2) * 0.7 + wave(i * 0.11, 5) * 0.5) * clamp((m.sound * 10 - x) * 3); box(px(x), A1 + 15 - h / 2, 2, h, 1); c.fill() }
    if (m.blade) { c.globalAlpha = A * m.blade; c.fillStyle = colour.accent; c.fillRect(px(5.3) - 1, V1 - 6 - m.blade * 4, 2, 58 + m.blade * 8) }
    if (m.seen > 0) { c.globalAlpha = A * m.seen; const x = px(head); c.fillStyle = colour.accent; c.fillRect(x - 0.875, V2 - 8, 1.75, A1 + 30 - V2 + 8); box(x - 5, V2 - 14, 10, 12, 3); c.fill() } c.globalAlpha = 1
    if (over) { c.strokeStyle = colour.accent; c.lineWidth = 2; c.setLineDash([7, 6]); c.lineDashOffset = still.matches ? 0 : -performance.now() / 40; box(1, V1 - 1, WIDE - 2, 48, 8); c.stroke(); c.setLineDash([]) }
  }
  const tick = () => { asked = 0; if (!run) return; const t = ((performance.now() - began) / 1000) % LOOP; if (hover !== undefined && t > 11.4) began += performance.now() - paused; paused = performance.now(); draw(hover !== undefined && t > 11.4 ? 11.3 : t); go() }, go = () => { if (!asked && run) asked = requestAnimationFrame(tick) }
  const size = () => { const r = node.getBoundingClientRect(); if (!r.width) return; const d = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.width * HIGH / WIDE * d); k = cv.width / WIDE; if (!run) draw(still.matches ? 9 : 0) }
  const wake = () => { const want = !document.hidden && !still.matches ? 1 : 0; if (want && !run) began = performance.now() - ((paused - began) % (LOOP * 1000) || 0); run = want; paused = performance.now(); if (want) go(); else draw(9) }, look = () => { paint(); if (!run) draw(9) }
  const point = (e: PointerEvent) => { const r = cv.getBoundingClientRect(), y = (e.clientY - r.top) / r.height * HIGH; hover = e.pointerType !== "touch" && y > V2 - 16 ? (e.clientX - r.left) / r.width * WIDE : undefined; if (!run) draw(9) }, leave = () => { hover = undefined; if (!run) draw(9) }
  const eye = new ResizeObserver(size); paint(); eye.observe(node); document.addEventListener("visibilitychange", wake); still.addEventListener("change", wake); dark.addEventListener("change", look); cv.addEventListener("pointermove", point); cv.addEventListener("pointerleave", leave); wake()
  return { over: (on) => { if (on === over) return; over = on; if (!run) draw(9) }, stop: () => { run = 0; cancelAnimationFrame(asked); eye.disconnect(); document.removeEventListener("visibilitychange", wake); still.removeEventListener("change", wake); dark.removeEventListener("change", look); cv.remove() } }
}

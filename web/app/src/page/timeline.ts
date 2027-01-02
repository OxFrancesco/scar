// The timeline: the playhead stands still and the video runs under it. Pull it to scrub, let go and it slides on, catch it again. Edges trim, a lifted clip makes room for itself.
import type { Desk } from "./desk.ts"
import { Glide, type Mover, Speed, Spring, buzz, calm, clamp, hold, loop, mix, rubber, wake } from "./feel.ts"
import { keyed, spanned } from "./cut.ts";
import { type Smalls, loud } from "./smalls.ts"
import { seen } from "./looking.ts"
import { step } from "../../../core/core.ts"
import { type Layer, type Piece, type View, limits, snap } from "./view.ts"

type Lane = [start: number, size: number];
/** Which lanes there are, in pixels from the top. A size of 0 leaves one out. */
export type Lanes = { time: Lane; layers: Lane; pics: Lane; wave: Lane; words: Lane; music: Lane };
export type Look = { pps: number; min: number; max: number; lifted: number; font: number; lanes: Lanes };
/** Between two sets of lanes, for a timeline that opens under a finger. What's too thin to read stays away. */
export const between = (a: Lanes, b: Lanes, k: number): Lanes => Object.fromEntries(Object.keys(a).map((n) => { const p = a[n as keyof Lanes], q = b[n as keyof Lanes], size = mix(p[1], q[1], k); return [n, [mix(p[0], q[0], k), size < 9 ? 0 : size]]; })) as Lanes;
const FONT = '"Inter Variable", sans-serif';
type Side = "in" | "out"
type Hit = { k: "edge"; piece: Piece; side: Side } | { k: "clip"; piece: Piece } | { k: "word"; piece: Piece; row: number } | { k: "layer"; id: string; edge: -1 | 0 | 1 } | { k: "music" } | { k: "none" };
type Rect = { x: number; y: number; w: number; h: number };

let theme: Record<string, string> = {};
export function readTheme() {
  const c = getComputedStyle(document.documentElement);
  for (const k of ["background", "foreground", "muted", "accent", "secondary", "muted-foreground", "meta-foreground", "border", "input", "card", "popover", "overlay", "primary", "success", "warning", "destructive", "secondary-text"]) theme[k] = c.getPropertyValue("--" + k).trim();
  wake();
}
export const ink = (k: string) => theme[k] ?? "";
/** The soft shadow of things that float, from the same token as the shade behind a dialog. */
const lift = (g: CanvasRenderingContext2D, blur: number, y: number, k = 1) => { g.shadowColor = ink("overlay"); g.shadowBlur = blur * k; g.shadowOffsetY = y * k; };
/** Selected things take the soft fill, everything else stands on a card with a hairline. */
const plate = (g: CanvasRenderingContext2D, on: boolean) => { g.fillStyle = ink(on ? "accent" : "card"); g.fill(); };
const hair = (g: CanvasRenderingContext2D) => { g.strokeStyle = ink("border"); g.lineWidth = 1; g.stroke(); };

/** A squircle, like the corners everywhere else. */
export function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 10) {
  r = Math.min(r, w / 2, h / 2); if (r < 3 || r === w / 2 || r === h / 2) { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, r)); return; }
  const q = Math.min(r * 1.28, w / 2, h / 2), c = q * 0.12;
  g.beginPath(); g.moveTo(x + q, y); g.lineTo(x + w - q, y); g.bezierCurveTo(x + w - c, y, x + w, y + c, x + w, y + q); g.lineTo(x + w, y + h - q); g.bezierCurveTo(x + w, y + h - c, x + w - c, y + h, x + w - q, y + h);
  g.lineTo(x + q, y + h); g.bezierCurveTo(x + c, y + h, x, y + h - c, x, y + h - q); g.lineTo(x, y + q); g.bezierCurveTo(x, y + c, x + c, y, x + q, y); g.closePath();
}
export function fitCanvas(cv: HTMLCanvasElement) {
  const r = Math.min(3, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const g = cv.getContext("2d")!; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}

/** Which rows of the text are said in each piece. */
const rowsIn = new WeakMap<View, ReadonlyMap<string, readonly [number, number]>>();
const rowsOf = (v: View, p: Piece) => {
  let all = rowsIn.get(v);
  if (!all) {
    const m = new Map<string, [number, number]>(); let k = 0;
    v.words.forEach((w, i) => { if (!w.at) return; const t = (w.at.start + w.at.end) / 2; while (k + 1 < v.pieces.length && v.pieces[k]!.end <= t) k++; while (k > 0 && v.pieces[k]!.start > t) k--; const key = v.pieces[k]?.key; if (!key) return; const r = m.get(key); if (r) r[1] = i; else m.set(key, [i, i]); });
    rowsIn.set(v, all = m);
  }
  return all.get(p.key);
};

/** Pixels a second below which an edge can't be set by hand. */
const FINE = 24;
export class Timeline {
  readonly cv = document.createElement("canvas");
  /** 0 to 1: how much of the lanes that come with opening can be seen. */
  open = 1;
  private pps: Mover; private zoom: number; private W = 1; private H = 1;
  private off = new Map<string, Glide>();
  private seen: View | null = null; private seenNow = 0;
  private lift: { id: string; at: number; px: number; py: number; part: number; cross: number; home: Mover | null; hx: number; hy: number; scroll: number } | null = null;
  private over = 0; private hover: Hit | null = null; private trimming: { key: string; side: Side; by: number } | null = null;
  private words: (Rect & { row: number; piece: Piece })[] = []; private bars: (Rect & { id: string })[] = [];
  private g!: CanvasRenderingContext2D; private readonly ends: (() => void)[] = [];

  constructor(private readonly d: Desk, private readonly smalls: Smalls, public o: Look, host: HTMLElement) { seen.line = this;
    this.pps = new Glide(o.pps); this.zoom = o.pps; this.cv.className = "timeline"; host.append(this.cv);
    this.ends.push(d.on((k) => { if (k === "edit") this.settle(); if (k === "open") { this.off.clear(); this.seen = null; } if (k === "sel" || k === "edit") this.reach(); }));
    const size = new ResizeObserver(() => wake()); size.observe(this.cv); this.ends.push(() => size.disconnect()); this.touch();
    this.ends.push(loop((dt) => {
      let busy = this.pps.step(dt);
      for (const [k, s] of this.off) if (s.step(dt, 0.002)) busy = true; else this.off.delete(k);
      const l = this.lift; if (l?.home) { if (l.home.step(dt, 0.004)) busy = true; else this.lift = null; } else if (l?.scroll) { this.d.now = clamp(this.d.now + l.scroll * dt, 0, this.d.view.seconds); this.place(); busy = true; }
      this.draw(); return busy;
    }));
  }
  close() { for (const f of this.ends) f(); this.cv.remove(); }
  pos(t: number) { return this.W / 2 + (t - this.d.now) * this.pps.x; }
  at(p: number) { return this.d.now + (p - this.W / 2) / this.pps.x; }
  get scale() { return this.pps.x; }
  /** What lies under a place on the screen, for something that's dropped there: the moment, a layer or a piece of a clip, and their boxes on the screen. */
  under(cx: number, cy: number, _seconds = 5) {
    const b = this.cv.getBoundingClientRect(), x = cx - b.left, y = cy - b.top; if (x < 0 || y < 0 || x > b.width || y > b.height) return undefined;
    const on = (r: Rect) => new DOMRect(b.left + r.x, b.top + r.y, r.w, r.h), bar = [...this.bars].reverse().find((r) => x >= r.x && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h + 1), t = this.at(x), [la, lh] = this.lane(), piece = y >= la ? this.d.view.pieces.find((p) => t >= p.start && t < p.end) : undefined;
    const box = (from: number, to: number) => on({ x: this.pos(from), y: la, w: this.pos(to) - this.pos(from), h: lh });
    return { t, layer: bar && { id: bar.id, box: on(bar) }, piece, box, track: undefined as string | undefined, lane: box };
  }
  /** What the timeline shows, in seconds. */
  range(): [number, number] { return [this.at(0), this.at(this.W)]; }

  /** A chosen clip has both its ends on the screen, or there would be nothing to trim it by. When that's too small for a finger, the nearer end has to do. */
  private reach() {
    if (this.lift || this.W < 2) return; let z = this.zoom; const p = this.held();
    if (p) { const t = this.d.time, H = this.W / 2; if (t >= p.start - 0.01 && t <= p.end + 0.01) { const a = (H - 30) / Math.max(0.01, t - p.start), b = (H - 30) / Math.max(0.01, p.end - t), fit = [Math.min(a, b), Math.max(a, b)].find((x) => x >= FINE); if (fit) z = Math.min(z, fit); } }
    if (Math.abs(this.pps.to - z) > 0.01) this.pps.aim(z);
  }
  /** The piece of the chosen clip that the playhead is on, or its first. */
  private held() { const c = this.d.chosen; if (!c) return undefined; const all = this.d.view.pieces.filter((p) => p.clip.id === c.id), t = this.d.time; return all.find((p) => t >= p.start - 0.01 && t <= p.end + 0.01) ?? all[0]; }
  /** After a change, everything starts from where it was on the screen and slides to its new place. */
  private settle() {
    const was = this.seen; if (!was || this.lift || calm()) return; const old = new Map<string, Piece[]>(); for (const p of was.pieces) { const l = old.get(p.clip.id); if (l) l.push(p); else old.set(p.clip.id, [p]); }
    for (const p of this.d.view.pieces) {
      const q = old.get(p.clip.id)?.find((q) => p.from >= q.from - 1e-3 && p.from < q.to); if (!q) continue;
      const by = q.start + (p.from - q.from) / q.rate - this.seenNow - (p.start - this.d.now); if (Math.abs(by) > 0.004 && Math.abs(by) * this.scale < this.W * 3) this.off.set(p.key, new Glide(by).aim(0));
    }
  }
  zoomTo(z: number) { this.zoom = clamp(z, this.o.min, this.o.max); this.pps.aim(this.zoom); wake(); }

  // ---- fingers
  private touch() {
    const cv = this.cv, d = this.d, fingers = new Map<number, { x: number; y: number }>();
    let mode: "" | "wait" | "pan" | "trim" | "lift" | "words" | "layer" | "pinch" | "dead" = "", sx = 0, sy = 0, timer = 0, hit: Hit = { k: "none" }, speed = new Speed(), touchy = false, caught = false;
    let from0 = 0, now0 = 0, z0 = 1, span0 = 1, row0 = 0, long0 = 0, snapped = -1, piece0: Piece | undefined;
    const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const choose = (a: number, b: number) => { const k = d.view.keys, s = d.sel, x = k[Math.min(a, b)]!, y = k[Math.max(a, b)]!; if (s?.kind !== "words" || s.a !== x || s.b !== y) { d.select({ kind: "words", a: x, b: y }); if (touchy) buzz(3); } };
    const beginLift = (p: { x: number; y: number }) => {
      if (hit.k !== "clip" && hit.k !== "word") return; const c = hit.piece.clip, first = d.view.pieces.find((q) => q.clip.id === c.id)!; if (d.view.clips.length < 2) return;
      mode = "lift"; const all = this.long(c.id); this.lift = { id: c.id, at: c.index, px: p.x, py: p.y, part: clamp((this.at(p.x) - first.start) / all, 0, 1), cross: p.y - this.lane()[0], home: null, hx: 0, hy: 0, scroll: 0 };
      d.begin(); d.select({ kind: "clip", id: c.id }); this.pps.aim(this.o.lifted); buzz(12); wake();
    };
    cv.addEventListener("pointerdown", (e) => {
      if (e.button) return; const p = at(e); fingers.set(e.pointerId, p); cv.setPointerCapture(e.pointerId); touchy = e.pointerType !== "mouse";
      if (fingers.size === 2) { clearTimeout(timer); if (mode === "trim" || mode === "lift" || mode === "layer") return; const [a, b] = [...fingers.values()]; mode = "pinch"; span0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); z0 = this.pps.x; return; }
      if (fingers.size > 2 || this.lift) { mode = "dead"; return; }
      caught = d.player.on; now0 = d.grab(); sx = p.x; sy = p.y; speed = new Speed(); speed.add(p.x, p.y); hit = this.hit(p.x, p.y, touchy); mode = "wait";
      timer = window.setTimeout(() => { if (mode !== "wait") return; if (hit.k === "word" && touchy) { mode = "words"; row0 = hit.row; choose(row0, row0); buzz(12); } else beginLift(p); }, touchy ? 400 : 420); wake();
    });
    cv.addEventListener("pointermove", (e) => {
      const p = at(e);
      if (!fingers.has(e.pointerId)) { if (e.pointerType === "mouse") { this.hover = this.hit(p.x, p.y, false); cv.style.cursor = this.hover.k === "edge" || this.hover.k === "layer" && this.hover.edge ? "ew-resize" : "grab"; wake(); } return; }
      fingers.set(e.pointerId, p); speed.add(p.x, p.y); const dx = p.x - sx, dy = p.y - sy;
      if (mode === "pinch") { const [a, b] = [...fingers.values()]; if (a && b) { this.zoom = clamp(z0 * Math.hypot(a.x - b.x, a.y - b.y) / span0, this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); } return; }
      if (mode === "wait") {
        if (Math.hypot(dx, dy) < (hit.k === "edge" ? 2 : touchy ? 8 : 3)) return; clearTimeout(timer);
        if (hit.k === "edge") { mode = "trim"; this.pps.jump(this.pps.x); piece0 = hit.piece; from0 = hit.side === "in" ? piece0.from : piece0.to; now0 = d.now; snapped = -1; d.begin(); if (d.sel?.kind !== "cut") d.select({ kind: "clip", id: piece0.clip.id }); }
        else if (hit.k === "layer" && (!touchy || d.sel?.kind === "layer" && d.sel.id === hit.id)) { const l = d.layer(hit.id)!; mode = "layer"; from0 = l.start; long0 = l.end - l.start; d.begin(); d.select({ kind: "layer", id: l.id }); }
        else if (hit.k === "word" && !touchy) { mode = "words"; row0 = hit.row; }
        else if (Math.abs(dy) > Math.abs(dx) && dy < 0 && hit.k === "clip") beginLift(p);
        else mode = "pan";
        if ((mode as string) === "wait") mode = "pan"; if (mode === "pan") { sx = p.x; sy = p.y; now0 = d.now; }
      }
      if (mode === "pan") d.drag(now0 - (p.x - sx) / this.pps.x, this.W / this.pps.x);
      if (mode === "words") { const w = this.wordNear(p.x); if (w >= 0) choose(row0, w); }
      if (mode === "trim" && hit.k === "edge" && piece0) {
        const side = hit.side, now = d.piece(piece0) ?? piece0, [lo, hi] = limits(d.view, now, side, d.facts.get(now.clip.src)?.seconds ?? Infinity), z = this.scale / piece0.rate, want = from0 + dx / z; let s = clamp(want, lo, hi); this.over = rubber((want - s) * z, 60);
        // Edges are drawn to the quiet between words.
        const q = snap(d.spoken(now.clip.src), side, s, Math.min(8 / z, 0.09)); if (q !== undefined && q >= lo && q <= hi) { s = q; if (snapped !== q) { snapped = q; buzz(4); } } else snapped = -1;
        this.trimming = { key: now.key, side, by: (s - from0) / piece0.rate }; trimTo(d, now, side, s, side === "in" ? () => now0 - (s - from0) / piece0!.rate : undefined);
      }
      if (mode === "layer" && hit.k === "layer") { const h = hit, by = dx / this.scale, end = d.view.seconds, start = h.edge > 0 ? from0 : clamp(from0 + by, 0, end - 0.3), long = h.edge > 0 ? Math.max(0.4, long0 + by) : h.edge < 0 ? Math.max(0.4, long0 - by) : long0; placeLayer(d, h.id, start, Math.min(end, start + long)); }
      if (mode === "lift" && this.lift) { const l = this.lift, near = Math.min(70, this.W * 0.18), lo = near - p.x, hi = p.x - (this.W - near); l.px = p.x; l.py = p.y; l.scroll = lo > 0 ? -(lo / near) * 9 : hi > 0 ? (hi / near) * 9 : 0; this.place(); wake(); }
    });
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return; clearTimeout(timer); const p = at(e), v = speed.get(), m = mode;
      if (m === "pinch") { if (!fingers.size) { mode = ""; d.let(0); } return; }
      if (fingers.size) return; mode = "";
      if (m === "wait") { d.let(0); if (e.type === "pointerup") this.tap(hit, p, touchy, caught); }
      else if (m === "pan") d.let(-v.x / this.pps.x);
      else if (m === "trim") { this.trimming = null; this.over = 0; d.commit(); }
      else if (m === "layer") d.commit();
      else if (m === "lift" && this.lift) {
        const l = this.lift, r = this.liftRect(); l.scroll = 0; this.seen = null; l.home = new Spring(1).aim(0); l.hx = r.x; l.hy = r.y; if (l.at !== d.clip(l.id)?.index) d.live(d.carrying(l.id, l.at));
        const t = d.view.pieces.find((q) => q.clip.id === l.id)?.start ?? d.now; d.commit(); buzz(8); this.pps.aim(this.zoom); d.glide(t + 0.001); if (calm()) this.lift = null;
      } else d.let(0);
      wake();
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", () => { this.hover = null; wake(); });
    cv.addEventListener("wheel", (e) => {
      e.preventDefault(); if (e.ctrlKey || e.metaKey) { this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.006), this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); return; }
      d.seek(d.time + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.pps.x);
    }, { passive: false });
  }

  /** Seconds a clip plays, struck parts left out. */
  private long(id: string) { let n = 0; for (const p of this.d.view.pieces) if (p.clip.id === id) n += p.end - p.start; return n; }
  /** Clips in the order they'd have if the lifted one were let go now, with where each begins. */
  private order() {
    const v = this.d.view, l = this.lift; if (!l || l.home) return undefined;
    const ids = v.clips.map((c) => c.id).filter((x) => x !== l.id); ids.splice(l.at, 0, l.id); const at = new Map<string, number>(); let t = 0; for (const id of ids) { at.set(id, t); t += this.long(id); } return { ids, at };
  }
  /** Where a piece stands, also while clips make room for a lifted one. */
  private startOf(p: Piece, o: ReturnType<Timeline["order"]>) { if (!o) return p.start; const first = this.d.view.pieces.find((q) => q.clip.id === p.clip.id)!; return o.at.get(p.clip.id)! + p.start - first.start; }
  private place() {
    const l = this.lift; if (!l || l.home) return; const o = this.order()!, t = this.at(l.px); let to = 0; for (const id of o.ids) if (id !== l.id && o.at.get(id)! + this.long(id) / 2 < t) to++; if (to === l.at) return;
    const was = new Map(this.d.view.pieces.map((p) => [p.key, this.startOf(p, o) + (this.off.get(p.key)?.x ?? 0)])); l.at = to; buzz(4); const next = this.order(); if (calm()) return;
    for (const p of this.d.view.pieces) { const by = was.get(p.key)! - this.startOf(p, next); if (p.clip.id !== l.id && Math.abs(by) > 0.004) this.off.set(p.key, new Glide(by).aim(0)); }
  }
  private liftRect(): Rect { const l = this.lift!, n = this.long(l.id) * this.scale; return { x: l.px - n * l.part, y: l.py - l.cross, w: n, h: this.lane()[1] }; }
  /** All that belongs to a clip, across the timeline. */
  private lane(): [number, number] { const o = this.o.lanes, parts = [o.pics, o.wave, o.words].filter((x) => x[1] > 0), a = Math.min(...parts.map((x) => x[0])); return [a, Math.max(...parts.map((x) => x[0] + x[1])) - a]; }

  private tap(h: Hit, p: { x: number; y: number }, touchy: boolean, wasPlaying: boolean) {
    const d = this.d, k = d.view.keys;
    if (h.k === "word") { const s = d.sel, r = s?.kind === "words" ? d.range() : null, same = !!r && r[0] === h.row && r[1] === h.row; if (r && !same && touchy) return d.select({ kind: "words", a: k[Math.min(r[0], h.row)]!, b: k[Math.max(r[1], h.row)]! }); return d.select(same ? null : { kind: "words", a: k[h.row]!, b: k[h.row]! }); }
    if (h.k === "clip" || h.k === "edge") { const on = d.sel?.kind === "clip" && d.sel.id === h.piece.clip.id; d.select(on ? null : { kind: "clip", id: h.piece.clip.id }); if (!touchy && !on) d.glide(this.at(p.x)); return; }
    if (h.k === "layer") return d.select({ kind: "layer", id: h.id });
    if (h.k === "music") return d.select({ kind: "music" });
    if (d.sel) d.select(null); else if (!wasPlaying) d.glide(this.at(p.x));
  }
  private hit(x: number, y: number, touchy: boolean): Hit {
    const d = this.d, o = this.o.lanes, v = d.view, [la, lh] = this.lane(), inside = (r: Rect, s = 0) => x >= r.x - s && x <= r.x + r.w + s && y >= r.y - s && y <= r.y + r.h + s;
    for (const b of [...this.bars].reverse()) if (inside(b, touchy ? 6 : 1)) { const near = touchy ? 16 : 8, p = x - b.x, on = d.sel?.kind === "layer" && d.sel.id === b.id; return { k: "layer", id: b.id, edge: (on || !touchy) && b.w > near * 2 ? p < near ? -1 : p > b.w - near ? 1 : 0 : 0 }; }
    if (y >= la - 8 && y <= la + lh + 8) {
      const reach = touchy ? 24 : 9;
      if (d.sel?.kind === "clip") { let best: Hit | undefined, off = reach; for (const p of v.pieces) if (p.clip.id === d.sel.id) for (const side of ["in", "out"] as const) { const e = Math.abs(x - this.pos(side === "in" ? p.start : p.end) + (side === "in" ? -5 : 5)); if (e < off) { off = e; best = { k: "edge", piece: p, side }; } } if (best) return best; }
      const cut = this.cutEnds(); if (cut) { const e0 = cut[0] ? this.pos(cut[0].end) - x : 1e9, e1 = cut[1] ? x - this.pos(cut[1].start) : 1e9; if (cut[0] && e0 >= -1 && e0 < reach + 8) return { k: "edge", piece: cut[0], side: "out" }; if (cut[1] && e1 >= -1 && e1 < reach + 8) return { k: "edge", piece: cut[1], side: "in" }; }
      const t = this.at(x), piece = v.pieces.find((p) => t >= p.start && t < p.end); if (!piece) return { k: "none" };
      const w = o.words[1] > 0 && this.words.find((w) => w.piece === piece && inside(w, 3)); if (w) return { k: "word", piece, row: w.row };
      const p0 = this.pos(piece.start), p1 = this.pos(piece.end); if (!touchy && p1 - p0 > 30) { if (x - p0 < 8) return { k: "edge", piece, side: "in" }; if (p1 - x < 8) return { k: "edge", piece, side: "out" }; }
      return { k: "clip", piece };
    }
    return o.music[1] && y >= o.music[0] && y <= o.music[0] + o.music[1] && v.music ? { k: "music" } : { k: "none" };
  }
  /** The pieces on both sides of a chosen cut. */
  private cutEnds(): readonly [Piece | undefined, Piece | undefined] | undefined {
    const d = this.d, r = d.sel?.kind === "cut" ? d.range() : null; if (!r) return undefined; const v = d.view; let a = r[0] - 1, b = r[1] + 1; while (a >= 0 && !v.words[a]!.at) a--; while (b < v.words.length && !v.words[b]!.at) b++;
    const of = (i: number) => { const w = v.words[i]; if (!w?.at) return undefined; const t = (w.at.start + w.at.end) / 2; return v.pieces.find((p) => t >= p.start && t < p.end); }; return [of(a), of(b)];
  }
  private wordNear(x: number) { let best = -1, bd = 260; for (const w of this.words) { const dx = Math.max(w.x - x, 0, x - w.x - w.w); if (dx < bd) { bd = dx; best = w.row; } } return best; }

  // ---- drawing
  draw() {
    const { g, w, h } = fitCanvas(this.cv), o = this.o.lanes, d = this.d, v = d.view; if (!w || !h) return;
    this.g = g; this.W = w; this.H = h; const z = this.scale, order = this.order(), extra = clamp(this.open * 2 - 1, 0, 1); this.words = []; this.bars = []; g.globalAlpha = extra;
    if (o.time[1] && extra) this.drawTime(z, v.seconds); if (o.music[1] && extra && v.music) this.drawMusic(v, z); g.globalAlpha = 1;
    const ends = this.cutEnds(); for (const p of v.pieces) if (this.lift?.id !== p.clip.id) this.drawPiece(p, this.pos(this.startOf(p, order) + (this.off.get(p.key)?.x ?? 0)), false, ends);
    this.seen = v; this.seenNow = d.now; if (o.layers[1] && extra) for (const l of v.layers) if (l.kind !== "captions") { g.globalAlpha = extra; this.drawLayer(l, z); g.globalAlpha = 1; }
    this.drawHead(); if (this.trimming) this.drawTrim();
    const l = this.lift; if (!l) return; const r = this.liftRect(), first = v.pieces.find((p) => p.clip.id === l.id); let { x, y } = r, k = 1; if (!first) return;
    if (l.home) { x = mix(this.pos(first.start), l.hx, l.home.x); y = mix(this.lane()[0], l.hy, l.home.x); k = Math.max(0, l.home.x); }
    g.save(); lift(g, 26, 10, clamp(k, 0, 1)); box(g, x, y, r.w, r.h); plate(g, true); g.restore();
    g.save(); g.translate(0, y - this.lane()[0]); for (const p of v.pieces) if (p.clip.id === l.id) this.drawPiece(p, x + (p.start - first.start) * z, true); g.restore();
  }
  private drawTime(z: number, end: number) {
    const g = this.g, o = this.o.lanes, step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((k) => k * z > 74) ?? 600; g.font = '500 11px "IBM Plex Mono", monospace'; g.fillStyle = ink("meta-foreground"); g.textBaseline = "middle"; g.textAlign = "center";
    const from = Math.max(0, Math.floor(this.at(-40) / step) * step), to = Math.min(end, this.at(this.W + 40));
    for (let t = from; t <= to; t += step) { const p = this.pos(t); if (Math.abs(p - this.W / 2) < 26) continue; g.fillText(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}${step < 1 ? t % 1 ? ".5" : ".0" : ""}`, p, o.time[0] + o.time[1] / 2); }
  }
  private drawPiece(piece: Piece, p: number, up: boolean, cut?: ReturnType<Timeline["cutEnds"]>) {
    const g = this.g, o = this.o.lanes, d = this.d, z = this.scale, n = (piece.end - piece.start) * z; if (!up && (p > this.W + 20 || p + n < -20)) return;
    const [la, lh] = this.lane(), gap = Math.min(1.5, n * 0.12), tr = this.trimming?.key === piece.key ? this.trimming : null; let a = p + gap, b = p + n - gap; if (tr && this.over) { if (tr.side === "in") a += this.over; else b += this.over; }
    const on = d.sel?.kind === "clip" && d.sel.id === piece.clip.id, r: Rect = { x: a, y: la, w: b - a, h: lh }; if (r.w <= 0 || r.h <= 0) return;
    g.save(); box(g, r.x, r.y, r.w, r.h); plate(g, on || up); g.clip();
    // Pictures stay where they are in the recording, so a trimmed edge uncovers them instead of sliding them.
    const size = d.facts.get(piece.clip.src), shape = Math.min(2.2, Math.max(0.5, (size?.width ?? 16) / (size?.height ?? 9))), ps = o.pics[1] * shape, fz = z / piece.rate, every = ps / fz;
    if (o.pics[1]) for (let k = Math.floor(Math.max(piece.from, piece.from - p / fz - every) / every); k * every < piece.to; k++) {
      const q = p + (k * every - piece.from) * fz; if (q > this.W + 4) break; if (q + ps < -4) continue; const m = this.smalls.get(piece.clip.src, clamp((k + 0.5) * every, piece.from, piece.to));
      if (m) { const c = Math.min(m.width / ps, m.height / o.pics[1]), sw = ps * c, sh = o.pics[1] * c; g.drawImage(m, (m.width - sw) / 2, (m.height - sh) / 2, sw, sh, q, o.pics[0], ps + 0.7, o.pics[1]); } else { g.fillStyle = ink("muted"); g.fillRect(q, o.pics[0], ps + 0.7, o.pics[1]); }
    }
    if (o.wave[1] && size?.sound) {
      const mid = o.wave[0] + o.wave[1] / 2, l = d.levels.get(piece.clip.src), k0 = Math.floor(piece.from * fz / 3), volume = 0.35 + Math.min(1.4, d.view.voice) * 0.65; g.fillStyle = ink("meta-foreground"); g.globalAlpha = 0.75; g.beginPath();
      for (let k = Math.max(0, Math.floor(-p / 3)); k < Math.min(n, this.W - p) / 3; k++) { const s = (k0 + k) * 3 / fz, v = Math.max(0.6, loud(l, s) * o.wave[1] * 0.5 * volume); g.rect(p + (s - piece.from) * fz, mid - v, 1.7, v * 2); } g.fill(); g.globalAlpha = 1;
    }
    if (o.words[1] && z > 58) { g.globalAlpha = clamp(this.open * 2 - 1, 0, 1); this.drawWords(piece, p, up); g.globalAlpha = 1; }
    g.restore(); g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); hair(g); g.restore(); if (up) return;
    const hot = !on && this.hover?.k === "edge" && this.hover.piece.key === piece.key ? this.hover.side : null, chosen = (side: Side) => on || (side === "out" ? cut?.[0] === piece : cut?.[1] === piece);
    for (const side of ["in", "out"] as const) {
      if (!chosen(side) && hot !== side) continue; const t = Math.min(13, n * 0.3), q = side === "in" ? a : b - t;
      g.save(); box(g, r.x, r.y, r.w, r.h); g.clip(); g.fillStyle = ink("foreground"); g.globalAlpha = chosen(side) ? 1 : 0.7; g.fillRect(q, r.y, t, r.h); g.fillStyle = ink("background"); g.globalAlpha = 1; box(g, q + t / 2 - 1.25, r.y + r.h / 2 - 12, 2.5, 24, 1.2); g.fill(); g.restore();
    }
  }
  private drawWords(piece: Piece, p: number, up: boolean) {
    const d = this.d, v = d.view, rows = rowsOf(v, piece); if (!rows) return; const g = this.g, [top, tall] = this.o.lanes.words, font = this.o.font, z = this.scale, r0 = d.sel?.kind === "words" ? d.range() : null, y = top + tall / 2 + font * 0.35, now = d.time;
    g.font = `500 ${font}px ${FONT}`; g.textBaseline = "alphabetic"; g.textAlign = "left";
    for (let i = rows[0]; i <= rows[1]; i++) {
      const w = v.words[i]!; if (!w.at) continue; let k = i + 1; while (k <= rows[1] && !v.words[k]!.at) k++; const next = k <= rows[1] ? v.words[k]!.at!.start : piece.end, x = p + (w.at.start - piece.start) * z; if (x > this.W + 20) break; if (x < -160) continue;
      const room = Math.max(6, (next - w.at.start) * z - 3), long = g.measureText(w.text).width, on = !!r0 && i >= r0[0] && i <= r0[1], r = { x: x - 3, y: top + 3, w: on && i < r0![1] ? room + 3 : Math.max(8, Math.min(long, room) + 6), h: tall - 6 }; if (!up) this.words.push({ ...r, row: i, piece });
      if (on) { const first = i === r0![0], last = i === r0![1]; g.fillStyle = ink("accent"); g.save(); g.beginPath(); g.rect(r.x - (first ? 0 : 0.5), r.y, r.w + (last ? 0 : 0.5), r.h); g.clip(); box(g, r.x - (first ? 0 : 12), r.y + 1, r.w + (first ? 0 : 12) + (last ? 0 : 16), r.h - 2); g.fill(); g.restore(); }
      // The spoken word is where the playhead stands in the text, so it wears the same ink line.
      if (now >= w.at.start - 0.02 && now < next - 0.02) { g.fillStyle = ink("foreground"); box(g, r.x + 3, r.y + r.h - 3, Math.max(4, r.w - 6), 2, 1); g.fill(); }
      g.fillStyle = ink(r0 && !on ? "muted-foreground" : "foreground"); g.fillText(w.text, x, y, long > room ? room : undefined);
    }
  }
  private drawLayer(l: Layer, z: number) {
    const g = this.g, o = this.o.lanes, a = this.pos(l.start), n = Math.max(6, (l.end - l.start) * z), r: Rect = { x: a, y: o.layers[0], w: n, h: o.layers[1] }; if (a > this.W + 10 || a + n < -10) return;
    this.bars.push({ ...r, id: l.id }); const on = this.d.sel?.kind === "layer" && this.d.sel.id === l.id, name = l.kind === "title" ? l.text.replace(/\s+/g, " ") : l.text.replace(/^.*\//, "").replace(/\.\w+$/, "").replace(/^./, (x) => x.toUpperCase());
    g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); plate(g, on); hair(g); g.clip(); g.fillStyle = ink("foreground"); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; const x = Math.max(r.x, 0) + 9, y = r.y + r.h / 2 + 0.5;
    if (n > 120 || r.x + r.w - x > g.measureText(name).width + 6) { g.fillText(name, x, y); g.restore(); } else { g.restore(); g.save(); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.fillStyle = ink("muted-foreground"); g.fillText(name, r.x + r.w + 7, y); g.restore(); }
    if (on) { g.fillStyle = ink("foreground"); for (const e of [5, n - 7]) { box(g, r.x + e, r.y + r.h / 2 - 6, 2, 12, 1); if (n > 60 || e > 5) g.fill(); } }
  }
  private drawMusic(v: View, z: number) {
    const g = this.g, o = this.o.lanes, m = v.music!, j = m.json, start = typeof j.start === "number" ? j.start : 0, end = Math.min(v.seconds, typeof j.end === "number" ? j.end : start + Math.max(0, (this.d.facts.get(String(j.src))?.seconds ?? Infinity) - (typeof j.in === "number" ? j.in : 0))), a = Math.max(-4, this.pos(start)), b = Math.min(this.W + 4, this.pos(end)), on = this.d.sel?.kind === "music" && (!this.d.sel.id || this.d.sel.id === m.address); if (b <= a) return;
    g.save(); box(g, a + 0.5, o.music[0] + 0.5, b - a - 1, o.music[1] - 1); plate(g, on); hair(g); g.clip(); g.fillStyle = ink(on ? "foreground" : "muted-foreground"); g.globalAlpha *= 0.8; g.beginPath();
    const mid = o.music[0] + o.music[1] / 2, l = this.d.levels.get(String(j.src)), off = typeof j.in === "number" ? j.in : 0;
    for (let k = Math.floor(this.at(a) * z / 3); k < this.at(b) * z / 3; k++) { const t = k * 3 / z, h = Math.max(0.7, o.music[1] * 0.46 * loud(l, off + t - start) * Math.min(1, 0.35 + m.volume)); if (t >= start) g.rect(this.pos(t), mid - h, 1.7, h * 2); } g.fill(); g.restore();
  }
  private drawHead() {
    const g = this.g, o = this.o.lanes, p = this.W / 2, a = Math.max(0, o.time[0] + o.time[1] - 4), line = (from: number, to: number) => { box(g, p - 1.25, from, 2.5, to - from, 1.25); g.fill(); };
    // A thin edge in the page's colour keeps the ink line readable over dark footage.
    g.save(); g.fillStyle = ink("foreground"); g.shadowColor = ink("background"); g.shadowBlur = 2;
    // It stops at the words, where the spoken one has the line under it instead.
    if (o.words[1] && this.d.view.words.length && this.pps.x > 58) { line(a, o.words[0]); line(o.words[0] + o.words[1], this.H); } else line(a, this.H);
    if (o.time[1]) { box(g, p - 5, a - 9, 10, 16, 5); g.fill(); } g.restore();
  }
  /** What's being cut to, written at the edge. */
  private drawTrim() {
    const t = this.trimming!, g = this.g, q = this.d.view.pieces.find((p) => p.key === t.key); if (!q) return; const p = this.pos(t.side === "in" ? q.start : q.end) + this.over, change = t.side === "in" ? -t.by : t.by, txt = `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(2)} s`;
    g.save(); g.font = '500 13px "IBM Plex Mono", monospace'; const w = g.measureText(txt).width + 20, h = 28, x = clamp(p - w / 2, 4, this.W - w - 4), y = Math.max(2, this.lane()[0] - h - 8);
    lift(g, 12, 3); box(g, x, y, w, h); g.fillStyle = ink("foreground"); g.fill(); g.shadowColor = "transparent"; g.fillStyle = ink("background"); g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, x + 10, y + h / 2 + 0.5); g.restore();
  }
}

/** Moves one end of a piece to second `s` of its file. */
export const trimTo = (d: Desk, p: Piece, side: Side, s: number, at?: (v: View) => number) => {
  const which = d.view.pieces.findIndex((q) => q.key === p.key); if (which < 0) return false;
  const ok = d.live([step.trim(which, side === "in" ? "start" : "end", Math.round(s * 1000) / 1000)], at);
  const now = d.piece(p); if (!now) return ok; const all = d.view.pieces, i = all.indexOf(now), q = all[side === "in" ? i - 1 : i + 1], me = { src: now.clip.src, t: side === "in" ? now.from : now.to - 0.03 }, other = q ? { src: q.clip.src, t: side === "in" ? q.to - 0.03 : q.from } : null;
  d.sides(side === "in" ? other : me, side === "in" ? me : other, side === "in" ? 1 : 0); return ok;
};
/** Puts a layer from one second of the video to another. It hangs on the clip it's over, or on the video when it's over several. When only its start moves, the
 *  keys of a picture or a title stay where they are in the video. Those of a video or a page go along, because that begins with the same picture as before. */
export const placeLayer = (d: Desk, id: string, start: number, end: number) => {
  const l = d.layer(id); if (!l) return false; const v = d.view, r = (x: number) => Math.round(x * 1000) / 1000, first = new Map<string, Piece>(); for (const p of v.pieces) if (!first.has(p.clip.id)) first.set(p.clip.id, p);
  const over = v.clips.find((c) => { const a = first.get(c.id); if (!a || !c.json.id || c.struck.length) return false; const all = v.pieces.filter((p) => p.clip.id === c.id); return start >= a.start - 1e-6 && end <= all[all.length - 1]!.end + 1e-6; }), base = over ? first.get(over.id)!.start : 0, by = Math.abs(end - l.end) < 2e-3 && !["video", "html"].includes(String(l.json.type)) ? r(start) - l.start : 0, { clip: _, ...own } = spanned(l.json, [0, l.end - l.start], [by, by + r(end) - r(start)]) ?? l.json, rest = Math.abs(by) > 1e-9 ? keyed(own, (t) => Math.round((t - by) * 1e6) / 1e6) : own;
  return d.live([step.set(`layers[${l.index}]`, { ...rest, ...(over ? { clip: over.id } : {}), start: r(start - base), end: r(end - base) })]);
};

/** The whole video at once. Touch anywhere to go there. */
export function overview(d: Desk, host: HTMLElement, view: () => readonly [number, number]) {
  const cv = document.createElement("canvas"); cv.className = "overview"; host.append(cv); let down = false;
  const go = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); d.now = clamp((e.clientX - r.left) / r.width, 0, 1) * d.view.seconds; wake(); }, up = () => { if (down) { down = false; d.let(0); } };
  cv.addEventListener("pointerdown", (e) => { if (e.button) return; down = true; cv.setPointerCapture(e.pointerId); d.grab(); go(e); }); cv.addEventListener("pointermove", (e) => { if (down) go(e); }); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  const off = loop(() => {
    const { g, w, h } = fitCanvas(cv), v = d.view, end = Math.max(0.1, v.seconds), k = w / end; if (!w || !h) return false;
    g.save(); box(g, 0, 0, w, h); g.clip(); for (const p of v.pieces) { g.fillStyle = ink(d.sel?.kind === "clip" && d.sel.id === p.clip.id ? "meta-foreground" : "input"); g.fillRect(p.start * k + 0.5, 0, Math.max(0.6, (p.end - p.start) * k - 1), h); } g.restore();
    for (const l of v.layers) if (l.kind !== "captions") { g.fillStyle = ink("muted-foreground"); box(g, l.start * k, 3, Math.max(4, (l.end - l.start) * k), 4, 2); g.fill(); }
    const [a, b] = view(), p = clamp(a, 0, end) * k, n = (clamp(b, 0, end) - clamp(a, 0, end)) * k; if (n < w - 1) { g.strokeStyle = ink("foreground"); g.lineWidth = 2; box(g, p + 1, 1, Math.max(6, n - 2), h - 2); g.stroke(); } g.fillStyle = ink("foreground"); g.fillRect(clamp(d.time * k, 1.5, w - 1.5) - 1.25, 0, 2.5, h); return false;
  });
  return () => { off(); cv.remove(); };
}

/** A roller for the thumb: slow and exact, a frame at a time, and it spins on. */
export function roller(d: Desk, host: HTMLElement) {
  const cv = document.createElement("canvas"); cv.className = "roller"; host.append(cv); cv.setAttribute("role", "slider"); cv.setAttribute("aria-label", "Fine scrubbing"); let t0 = 0; const per = 1 / 110;
  hold(cv, { slack: 0, down() { t0 = d.grab(); }, move(dx) { d.drag(t0 - dx * per, 2); }, up(v) { d.let(-v.x * per); } });
  const off = loop(() => {
    const { g, w, h } = fitCanvas(cv); if (h < 6) return false; const R = w / 2, step = Math.PI / Math.max(36, w / 9), turn = (d.now / per / R) % step;
    for (let a = -Math.PI / 2 - turn; a < Math.PI / 2; a += step) { if (a < -Math.PI / 2) continue; const x = R + Math.sin(a) * R, c = Math.cos(a); g.globalAlpha = c * 0.75; g.fillStyle = ink("muted-foreground"); g.fillRect(x - 0.9 * c, h * 0.2, 1.8 * c, h * 0.6); }
    g.globalAlpha = 1; return false;
  });
  return () => { off(); cv.remove(); };
}

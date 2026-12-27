// The timeline itself: one engine, drawn left to right (tape) or top to bottom (column).
// Pull it to scrub, let go and it slides on, catch it again. Edges trim, a lifted clip makes room for itself.
import { type Desk } from "./desk";
import { Glide, type Mover, Speed, Spring, buzz, calm, clamp, loop, mix, rubber, wake } from "./feel";
import * as P from "./project";
import { WORDS, border, loud, tail, wordAfter } from "./talk";
import { FONT, mini } from "./picture";

export type Look = {
  axis: "x" | "y"; pps: number; min: number; max: number; lifted: number;
  /** Where the playhead stands, as a part of the length. */
  head: number;
  /** Across the timeline, in pixels: start and size of each lane. A size of 0 leaves it out. */
  time: [number, number]; layers: [number, number]; pics: [number, number]; wave: [number, number]; words: [number, number]; music: [number, number];
  font: number; line: number;
  /** Shows the whole video until something is worked on. */
  whole?: boolean;
};
type Hit =
  | { k: "edge"; id: string; side: "in" | "out" } | { k: "clip"; id: string } | { k: "word"; id: string; w: number }
  | { k: "layer"; id: string; edge: -1 | 0 | 1 } | { k: "flag"; c: P.Change } | { k: "music" } | { k: "none" };
type Rect = { x: number; y: number; w: number; h: number };

let theme: Record<string, string> = {};
export function readTheme() {
  const c = getComputedStyle(document.documentElement);
  for (const k of ["background", "foreground", "muted", "accent", "secondary", "muted-foreground", "meta-foreground", "border", "input", "card", "popover", "info", "overlay"]) theme[k] = c.getPropertyValue("--" + k).trim();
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

export class Timeline {
  cv = document.createElement("canvas");
  pps: Mover; fit = new Glide(0, 300); focus = new Glide(0, 300);
  private zoom: number;
  private off = new Map<string, Glide>();
  private seen: { at: Map<string, number>; now: number } | null = null;
  private L = 1; private W = 1; private H = 1;
  private lift: { id: string; at: number; px: number; py: number; part: number; cross: number; home: Mover | null; hx: number; hy: number; scroll: number } | null = null;
  private slice: { p: number; from: number; to: number } | null = null;
  private over = 0; private hover: Hit | null = null;
  private trimming: { id: string; side: "in" | "out"; by: number } | null = null;
  private words: (Rect & { w: number; id: string })[] = [];
  private flags: (Rect & { c: P.Change })[] = [];
  private bars: (Rect & { id: string })[] = [];
  private lines = new Map<string, { key: string; rows: { from: number; to: number }[] }>();
  private g!: CanvasRenderingContext2D;

  constructor(private d: Desk, public o: Look, host: HTMLElement) {
    this.pps = new Glide(o.pps); this.zoom = o.pps;
    if (o.whole) this.fit.jump(1);
    (globalThis as { timeline?: Timeline }).timeline = this; // For tools/, which measure it.
    this.cv.className = "timeline"; this.cv.tabIndex = -1; host.append(this.cv);
    d.on((k) => { if (k === "edit") this.settle(); if (k === "load") { this.off.clear(); this.seen = null; } if (k === "sel" || k === "edit") this.reach(); wake(); });
    new ResizeObserver(() => wake()).observe(this.cv);
    this.touch();
    loop((dt) => {
      if (!this.cv.isConnected) return false;
      let busy = this.pps.step(dt); busy = this.fit.step(dt, 0.001) || busy; busy = this.focus.step(dt, 0.001) || busy;
      for (const [k, s] of this.off) if (s.step(dt, 0.002)) busy = true; else this.off.delete(k);
      const l = this.lift;
      if (l?.home) { if (l.home.step(dt, 0.004)) busy = true; else this.lift = null; }
      else if (l && l.scroll) { this.d.seek(this.d.now + l.scroll * dt); this.place(); busy = true; }
      this.draw();
      return busy;
    });
  }

  // ---- time to pixels and back
  private get center() { return this.o.whole ? this.focus.x : this.d.now; }
  private line(): [number, number] {
    const z = this.pps.x, b = this.L * this.o.head - this.center * z;
    if (!this.o.whole) return [z, b];
    const k = (this.L - 24) / Math.max(1, P.total(this.d.s));
    // Between the two views the scale changes by the same share each moment.
    const f = this.fit.x, zz = Math.exp(mix(Math.log(z), Math.log(k), f));
    return [zz, mix(this.L * this.o.head - this.focus.x * zz, 12, f)];
  }
  pos(t: number) { const [a, b] = this.line(); return a * t + b; }
  at(p: number) { const [a, b] = this.line(); return (p - b) / a; }
  get scale() { return this.line()[0]; }

  /** A chosen clip has both its ends on the screen, or there would be nothing to trim it by. */
  private reach() {
    if (this.o.whole || this.lift || !this.L) return;
    const x = this.d.sel, i = x?.kind === "clip" ? this.d.s.clips.findIndex((c) => c.id === x.id) : -1; let z = this.zoom;
    if (i >= 0) {
      const a = P.starts(this.d.s)[i]!, b = a + P.len(this.d.s.clips[i]!), t = this.d.time, H = this.L * this.o.head;
      if (t >= a - 0.01 && t <= b + 0.01) z = Math.max(this.o.min, Math.min(z, (H - 30) / Math.max(0.01, t - a), (this.L - H - 30) / Math.max(0.01, b - t)));
    }
    if (Math.abs(this.pps.to - z) > 0.01) this.pps.aim(z);
  }
  /** After a change, everything starts from where it was on the screen and slides to its new place. */
  private settle() {
    if (!this.seen || this.lift) return;
    const st = P.starts(this.d.s), ref = this.o.whole ? 0 : this.d.now;
    this.d.s.clips.forEach((c, i) => {
      const was = this.seen!.at.get(c.id); if (was === undefined) return;
      const by = was - (st[i]! - ref);
      if (Math.abs(by) > 0.004 && Math.abs(by) * this.scale < this.L * 3) this.nudge(c.id, by);
    });
  }
  private nudge(id: string, by: number) { if (calm()) return; this.off.set(id, new Glide(by).aim(0)); }
  private order() { const l = this.lift; return l ? P.move(this.d.s, [l.id], l.at).clips : this.d.s.clips; }

  /** Opens the seconds around a moment (only for a strip that shows the whole video). */
  open(t: number) { if (this.fit.x > 0.98) this.focus.jump(t); else this.focus.aim(t); this.fit.aim(0); wake(); }
  close() { this.fit.aim(1); wake(); }
  zoomTo(z: number) { this.zoom = clamp(z, this.o.min, this.o.max); this.pps.aim(this.zoom); wake(); }
  zoomBy(k: number) { this.zoomTo(this.zoom * k); }

  // ---- fingers
  private touch() {
    const cv = this.cv, d = this.d, X = this.o.axis === "x";
    const fingers = new Map<number, { x: number; y: number }>();
    let mode: "" | "wait" | "pan" | "trim" | "lift" | "slice" | "words" | "layer" | "pinch" | "dead" = "";
    let sx = 0, sy = 0, timer = 0, hit: Hit = { k: "none" }, speed = new Speed(), touchy = false, caught = false;
    let src0 = 0, now0 = 0, focus0 = 0, z0 = 1, span0 = 1, w0 = 0, dur0 = 0, snapped = -1;
    const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const along = (p: { x: number; y: number }) => (X ? p.x : p.y), across = (p: { x: number; y: number }) => (X ? p.y : p.x);

    const beginLift = (p: { x: number; y: number }) => {
      if (hit.k !== "clip" && hit.k !== "word") return;
      const id = hit.id, i = d.s.clips.findIndex((c) => c.id === id); if (i < 0 || d.s.clips.length < 2) return;
      mode = "lift"; const c = d.s.clips[i]!, a = P.starts(d.s)[i]!;
      this.lift = { id, at: i, px: p.x, py: p.y, part: clamp((this.at(along(p)) - a) / P.len(c), 0, 1), cross: across(p) - this.lane()[0], home: null, hx: 0, hy: 0, scroll: 0 };
      d.begin(); d.select({ kind: "clip", id }); if (!this.o.whole) this.pps.aim(this.o.lifted); buzz(12); wake();
    };

    cv.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      const p = at(e); fingers.set(e.pointerId, p); cv.setPointerCapture(e.pointerId); touchy = e.pointerType !== "mouse";
      if (fingers.size === 2) {
        clearTimeout(timer); if (mode === "trim" || mode === "lift" || mode === "layer") return;
        const [a, b] = [...fingers.values()]; mode = "pinch"; span0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); z0 = this.pps.x; return;
      }
      if (fingers.size > 2 || this.lift) { mode = "dead"; return; }
      caught = d.playing; now0 = d.grab(); sx = p.x; sy = p.y; speed = new Speed(); speed.add(p.x, p.y);
      hit = this.hit(p.x, p.y, touchy); mode = "wait";
      timer = window.setTimeout(() => {
        if (mode !== "wait") return;
        if (hit.k === "word" && (touchy || !X)) { mode = "words"; w0 = hit.w; d.select({ kind: "words", a: w0, b: w0 }); buzz(12); }
        else beginLift(p);
      }, touchy ? 400 : 420);
      wake();
    });

    cv.addEventListener("pointermove", (e) => {
      const p = at(e);
      if (!fingers.has(e.pointerId)) { if (e.pointerType === "mouse") { this.hover = this.hit(p.x, p.y, false); cv.style.cursor = this.hover.k === "edge" || (this.hover.k === "layer" && this.hover.edge) ? (X ? "ew-resize" : "ns-resize") : this.hover.k === "flag" ? "pointer" : "grab"; wake(); } return; }
      fingers.set(e.pointerId, p); speed.add(p.x, p.y);
      const dx = p.x - sx, dy = p.y - sy, da = X ? dx : dy, dc = X ? dy : dx;
      if (mode === "pinch") { const [a, b] = [...fingers.values()]; if (a && b) { this.zoom = clamp(z0 * Math.hypot(a.x - b.x, a.y - b.y) / span0, this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); } return; }
      if (mode === "wait") {
        if (Math.hypot(dx, dy) < (hit.k === "edge" ? 2 : touchy ? 8 : 3)) return;
        clearTimeout(timer);
        const flat = Math.abs(da) >= Math.abs(dc);
        if (hit.k === "edge") {
          const h = hit, c = d.begin().clips.find((c) => c.id === h.id)!; mode = "trim"; this.pps.jump(this.pps.x); src0 = c[h.side]; now0 = d.now; focus0 = this.focus.x; snapped = -1; if (d.sel?.kind !== "cut") d.select({ kind: "clip", id: h.id });
        } else if (hit.k === "layer" && (!touchy || (d.sel?.kind === "layer" && d.sel.id === hit.id))) {
          const h = hit, l = d.begin().layers.find((l) => l.id === h.id)!; mode = "layer"; src0 = P.layerStart(d.s, l); dur0 = l.dur; d.select({ kind: "layer", id: l.id });
        } else if (hit.k === "word" && !touchy) { mode = "words"; w0 = hit.w; }
        else if (hit.k === "word" && !X && !flat) { mode = "words"; w0 = hit.w; }
        else if (!X && !flat && hit.k === "clip") mode = "slice";
        else if (X && !flat && dy < 0 && hit.k === "clip") beginLift(p);
        else mode = "pan";
        if ((mode as string) === "wait") mode = "pan";
        if (mode === "pan") { sx = p.x; sy = p.y; now0 = d.now; }
        if (mode === "slice") this.slice = { p: sy, from: sx, to: p.x };
      }
      if (mode === "pan") { if (this.o.whole) d.seek(this.at(along(p))); else d.drag(now0 - (X ? p.x - sx : p.y - sy) / this.pps.x, this.L / this.pps.x); }
      if (mode === "slice" && this.slice) { this.slice.to = p.x; wake(); }
      if (mode === "words") { const w = this.wordNear(p.x, p.y); if (w >= 0) { const s = { kind: "words" as const, a: Math.min(w0, w), b: Math.max(w0, w) }; if (d.sel?.kind !== "words" || d.sel.a !== s.a || d.sel.b !== s.b) { d.select(s); if (touchy) buzz(3); } } }
      if (mode === "trim" && hit.k === "edge") {
        const h = hit, [lo, hi] = P.limits(d.s, h.id, h.side), z = this.scale, want = src0 + da / z;
        let src = clamp(want, lo, hi); this.over = rubber((want - src) * z, 60);
        // Edges are drawn to the gaps between words.
        const k = wordAfter(src); let best = -1, bd = Math.min(8 / z, 0.09);
        for (const j of [k - 1, k, k + 1]) if (j >= 0 && j < WORDS.length) { const q = h.side === "in" ? border(j) : tail(j); if (Math.abs(q - src) < bd && q >= lo && q <= hi) { bd = Math.abs(q - src); best = q; } }
        if (best >= 0) { src = best; if (snapped !== best) { snapped = best; buzz(4); } } else snapped = -1;
        this.trimming = { id: h.id, side: h.side, by: src - src0 };
        if (d.sel?.kind === "cut") d.sel = h.side === "in" ? { ...d.sel, b: src } : { ...d.sel, a: src };
        d.live((s) => P.trim(s, h.id, h.side, src), h.side === "in" ? now0 - (src - src0) : undefined);
        if (h.side === "in" && this.o.whole) this.focus.jump(focus0 - (src - src0));
        const i = d.s.clips.findIndex((c) => c.id === h.id), c = d.s.clips[i]!, q = d.s.clips[h.side === "in" ? i - 1 : i + 1];
        d.pair = h.side === "in" ? { a: q ? { src: q.out - 0.03, zoom: q.zoom } : null, b: { src: c.in, zoom: c.zoom }, active: 1 } : { a: { src: c.out - 0.03, zoom: c.zoom }, b: q ? { src: q.in, zoom: q.zoom } : null, active: 0 };
      }
      if (mode === "layer" && hit.k === "layer") {
        const h = hit, by = da / this.scale, end = P.total(d.s);
        d.live((s) => {
          if (h.edge > 0) return P.layer(s, h.id, { dur: Math.max(0.4, dur0 + by) });
          let t = clamp(src0 + by, 0, end - 0.3); const src = P.toSource(s, t).src, w = WORDS[wordAfter(src)];
          if (w && Math.abs(w.t0 - src) * this.scale < 7) t += w.t0 - src;
          return P.layer(s, h.id, { at: P.toSource(s, Math.max(0, t)).src, dur: h.edge < 0 ? Math.max(0.4, dur0 - by) : dur0 });
        });
      }
      if (mode === "lift" && this.lift) {
        const l = this.lift, a = along(p); l.px = p.x; l.py = p.y;
        const near = Math.min(70, this.L * 0.18), lo = near - a, hi = a - (this.L - near);
        l.scroll = this.o.whole ? 0 : lo > 0 ? -(lo / near) * 9 : hi > 0 ? (hi / near) * 9 : 0;
        this.place(); wake();
      }
    });

    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      clearTimeout(timer);
      const p = at(e), v = speed.get(), m = mode;
      if (m === "pinch") { if (!fingers.size) { mode = ""; d.let(0); } return; }
      if (fingers.size) return;
      mode = "";
      if (m === "wait") { d.let(0); if (e.type === "pointerup") this.tap(hit, p, touchy, caught); }
      else if (m === "pan") d.let(this.o.whole ? 0 : -(X ? v.x : v.y) / this.pps.x);
      else if (m === "trim") { this.trimming = null; this.over = 0; d.commit(); }
      else if (m === "layer") d.commit();
      else if (m === "words") d.let(0);
      else if (m === "slice" && this.slice) {
        const s = this.slice; this.slice = null; const far = Math.abs(s.to - s.from) > 54, t = this.at(s.p); d.let(0);
        if (far && e.type === "pointerup") this.splitAt(t);
      } else if (m === "lift" && this.lift) {
        const l = this.lift, id = l.id, to = l.at, r = this.liftRect(); l.scroll = 0;
        this.seen = null;
        const next = P.move(d.s, [id], to), t = P.starts(next)[next.clips.findIndex((c) => c.id === id)]!;
        l.home = new Spring(1).aim(0); l.hx = r.x; l.hy = r.y;
        d.live((s) => P.move(s, [id], to)); d.commit(); buzz(8);
        if (!this.o.whole) { this.pps.aim(this.zoom); d.glide(t + 0.001); }
        if (calm()) this.lift = null;
      } else d.let(0);
      wake();
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", () => { this.hover = null; wake(); });
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.006), this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); return; }
      const by = X ? (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) : e.deltaY;
      if (this.o.whole) d.seek(d.time + by / 60); else d.seek(d.time + by / this.pps.x);
    }, { passive: false });
  }

  splitAt(t: number) {
    const d = this.d, before = d.s.clips.length;
    d.edit((s) => P.split(s, t));
    if (d.s.clips.length > before) { buzz(10); const i = P.starts(d.s).findIndex((a) => Math.abs(a - t) < 0.01); d.s.clips.forEach((c, k) => this.nudge(c.id, k < i ? -7 / this.scale : 7 / this.scale)); }
  }

  /** The place a lifted clip would drop into. */
  private place() {
    const l = this.lift; if (!l || l.home) return;
    const clips = this.order(), st = P.starts({ ...this.d.s, clips }), t = this.at(this.o.axis === "x" ? l.px : l.py);
    let to = 0; clips.forEach((c, i) => { if (c.id !== l.id && st[i]! + P.len(c) / 2 < t) to++; });
    if (to === l.at) return;
    const was = new Map(clips.map((c, i) => [c.id, st[i]! + (this.off.get(c.id)?.x ?? 0)]));
    l.at = to; buzz(4);
    const next = this.order(), ns = P.starts({ ...this.d.s, clips: next });
    next.forEach((c, i) => { const by = was.get(c.id)! - ns[i]!; if (c.id !== l.id && Math.abs(by) > 0.004) this.nudge(c.id, by); });
  }
  private liftRect(): Rect {
    const l = this.lift!, c = this.d.s.clips.find((c) => c.id === l.id)!, n = P.len(c) * this.scale, h = this.lane()[1];
    return this.o.axis === "x" ? { x: l.px - n * l.part, y: l.py - l.cross, w: n, h } : { x: l.px - l.cross, y: l.py - n * l.part, w: h, h: n };
  }
  /** All that belongs to a clip, across the timeline. */
  private lane(): [number, number] {
    const o = this.o, parts = [o.pics, o.wave, o.words].filter((x) => x[1] > 0), a = Math.min(...parts.map((x) => x[0]));
    return [a, Math.max(...parts.map((x) => x[0] + x[1])) - a];
  }

  private tap(h: Hit, p: { x: number; y: number }, touchy: boolean, wasPlaying: boolean) {
    const d = this.d, a = this.o.axis === "x" ? p.x : p.y;
    if (h.k === "flag") return d.takeBack(h.c);
    if (h.k === "word") {
      const same = d.sel?.kind === "words" && d.sel.a === h.w && d.sel.b === h.w;
      if (d.sel?.kind === "words" && !same && touchy) return d.select({ kind: "words", a: Math.min(d.sel.a, h.w), b: Math.max(d.sel.b, h.w) });
      return d.select(same ? null : { kind: "words", a: h.w, b: h.w });
    }
    if (h.k === "clip" || h.k === "edge") {
      const on = d.sel?.kind === "clip" && d.sel.id === h.id;
      d.select(on ? null : { kind: "clip", id: h.id });
      if (this.o.whole) d.glide(this.at(a)); else if (!touchy && !on) d.glide(this.at(a));
      return;
    }
    if (h.k === "layer") return d.select({ kind: "layer", id: h.id });
    if (h.k === "music") return d.select({ kind: "music" });
    if (d.sel) d.select(null); else if (!wasPlaying) d.glide(this.at(a));
  }

  private hit(x: number, y: number, touchy: boolean): Hit {
    const d = this.d, X = this.o.axis === "x", a = X ? x : y, c = X ? y : x, st = P.starts(d.s), [la, lh] = this.lane();
    const inside = (r: Rect, s = 0) => x >= r.x - s && x <= r.x + r.w + s && y >= r.y - s && y <= r.y + r.h + s;
    for (const f of this.flags) if (inside(f, touchy ? 8 : 2)) return { k: "flag", c: f.c };
    for (const b of [...this.bars].reverse()) if (inside(b, touchy ? 6 : 1)) {
      const near = touchy ? 16 : 8, p = X ? x - b.x : y - b.y, n = X ? b.w : b.h, on = d.sel?.kind === "layer" && d.sel.id === b.id;
      return { k: "layer", id: b.id, edge: (on || !touchy) && n > near * 2 ? (p < near ? -1 : p > n - near ? 1 : 0) : 0 };
    }
    if (c >= la - 8 && c <= la + lh + 8) {
      const pick = d.sel?.kind === "clip" ? d.sel.id : null, reach = touchy ? 24 : 9;
      if (pick) { const i = d.s.clips.findIndex((q) => q.id === pick); if (i >= 0) { const p0 = this.pos(st[i]!), p1 = this.pos(st[i]! + P.len(d.s.clips[i]!)); const e0 = Math.abs(a - p0 - 5), e1 = Math.abs(a - p1 + 5); if (Math.min(e0, e1) < reach) return { k: "edge", id: pick, side: e0 < e1 ? "in" : "out" }; } }
      if (d.sel?.kind === "cut") {
        const x = d.sel, i = d.s.clips.findIndex((q) => Math.abs(q.out - x.a) < 0.02), j = d.s.clips.findIndex((q) => Math.abs(q.in - x.b) < 0.02);
        const e0 = i < 0 ? 1e9 : this.pos(st[i]! + P.len(d.s.clips[i]!)) - a, e1 = j < 0 ? 1e9 : a - this.pos(st[j]!);
        if (e0 >= -1 && e0 < reach + 8) return { k: "edge", id: d.s.clips[i]!.id, side: "out" };
        if (e1 >= -1 && e1 < reach + 8) return { k: "edge", id: d.s.clips[j]!.id, side: "in" };
      }
      const t = this.at(a), i = st.findIndex((s, k) => t >= s && t < s + P.len(d.s.clips[k]!));
      if (i < 0) return { k: "none" };
      const q = d.s.clips[i]!, p0 = this.pos(st[i]!), p1 = this.pos(st[i]! + P.len(q));
      // A word right at the edge is still a word.
      const hitWord = this.o.words[1] > 0 && this.words.find((w) => w.id === q.id && inside(w)); if (hitWord) return { k: "word", id: q.id, w: hitWord.w };
      if (!touchy && p1 - p0 > 30 && this.fit.x < 0.5) { if (a - p0 < 8) return { k: "edge", id: q.id, side: "in" }; if (p1 - a < 8) return { k: "edge", id: q.id, side: "out" }; }
      if (this.o.words[1]) for (const w of this.words) if (w.id === q.id && inside(w, X ? 3 : 4)) return { k: "word", id: q.id, w: w.w };
      if (this.o.words[1] && !X && c > this.o.words[0]) { const w = this.wordNear(x, y); if (w >= 0) return { k: "word", id: q.id, w }; }
      return { k: "clip", id: q.id };
    }
    if (this.o.music[1] && c >= this.o.music[0] && c <= this.o.music[0] + this.o.music[1] && d.s.music > 0) return { k: "music" };
    return { k: "none" };
  }
  private wordNear(x: number, y: number) {
    let best = -1, bd = 1e9;
    for (const w of this.words) { const dx = Math.max(w.x - x, 0, x - w.x - w.w), dy = Math.max(w.y - y, 0, y - w.y - w.h), q = this.o.axis === "x" ? dx : dx + dy * 6; if (q < bd) { bd = q; best = w.w; } }
    return bd < 260 ? best : -1;
  }

  // ---- drawing
  draw() {
    const { g, w, h } = fitCanvas(this.cv), o = this.o, d = this.d, X = o.axis === "x";
    if (!w || !h) return;
    this.g = g; this.W = w; this.H = h; this.L = X ? w : h;
    const s = d.s, clips = this.order(), st = P.starts({ ...s, clips }), z = this.scale, end = P.total(s);
    this.words = []; this.flags = []; this.bars = [];
    if (o.time[1]) this.drawTime(z, end);
    if (o.music[1] && s.music > 0) this.drawMusic(s, z, end);
    const seen = new Map<string, number>();
    clips.forEach((c, i) => {
      const a = st[i]! + (this.off.get(c.id)?.x ?? 0); seen.set(c.id, a - (o.whole ? 0 : d.now));
      if (this.lift?.id === c.id) return;
      this.drawClip(c, this.pos(a), P.len(c) * z, false);
    });
    this.seen = { at: seen, now: d.now };
    if (o.layers[1]) for (const l of s.layers) this.drawLayer(l, z);
    this.drawFlags();
    if (this.slice) { const q = this.slice; g.strokeStyle = ink("foreground"); g.lineWidth = 3; g.lineCap = "round"; g.beginPath(); g.moveTo(q.from, q.p); g.lineTo(q.to, q.p); g.stroke(); }
    this.drawHead();
    if (this.trimming) this.drawTrim();
    if (this.lift) {
      const r = this.liftRect(), l = this.lift; let { x, y } = r, k = 1;
      if (l.home) { const i = clips.findIndex((c) => c.id === l.id), a = this.pos(st[i]!), [la] = this.lane(); x = mix(X ? a : la, l.hx, l.home.x); y = mix(X ? la : a, l.hy, l.home.x); k = Math.max(0, l.home.x); }
      const c = s.clips.find((c) => c.id === l.id)!;
      g.save(); lift(g, 26, 10, clamp(k, 0, 1));
      box(g, x, y, r.w, r.h); plate(g, true); g.restore();
      const cross = (X ? y : x) - this.lane()[0]; g.save(); if (X) g.translate(0, cross); else g.translate(cross, 0); this.drawClip(c, X ? x : y, P.len(c) * z, true); g.restore();
    }
  }

  private drawTime(z: number, end: number) {
    const g = this.g, o = this.o, X = o.axis === "x", step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((k) => k * z > (X ? 74 : 54)) ?? 60;
    g.font = '500 11px "IBM Plex Mono", monospace'; g.fillStyle = ink("meta-foreground"); g.textBaseline = "middle"; g.textAlign = X ? "center" : "right";
    const from = Math.max(0, Math.floor(this.at(-40) / step) * step), to = Math.min(end, this.at(this.L + 40));
    for (let t = from; t <= to; t += step) { const p = this.pos(t); if (Math.abs(p - this.pos(o.whole ? -99 : this.d.now)) < (X ? 26 : 12)) continue; const txt = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}${step < 1 ? (t % 1 ? ".5" : ".0") : ""}`; if (X) g.fillText(txt, p, o.time[0] + o.time[1] / 2); else g.fillText(txt, o.time[0] + o.time[1] - 6, p + 6); }
  }

  private drawClip(c: P.Clip, p: number, n: number, up: boolean) {
    if (!up && (p > this.L + 20 || p + n < -20)) return;
    const g = this.g, o = this.o, d = this.d, X = o.axis === "x", [la, lh] = this.lane(), gap = Math.min(1.5, n * 0.12);
    let a = p + gap, b = p + n - gap;
    const tr = this.trimming?.id === c.id ? this.trimming : null;
    if (tr && this.over) { if (tr.side === "in") a += this.over; else b += this.over; }
    const on = d.sel?.kind === "clip" && d.sel.id === c.id, r: Rect = X ? { x: a, y: la, w: b - a, h: lh } : { x: la, y: a, w: lh, h: b - a };
    if (r.w <= 0 || r.h <= 0) return;
    g.save(); box(g, r.x, r.y, r.w, r.h); plate(g, on || up); g.clip();
    // Pictures stay where they are in the recording, so a trimmed edge uncovers them instead of sliding them.
    const z = this.scale, ps = X ? o.pics[1] * 1.6 : o.pics[1] / 1.6, every = ps / z;
    for (let k = Math.floor(c.in / every); k * every < c.out; k++) {
      const q = p + (k * every - c.in) * z; if (q > this.L + 4 || q + ps < -4) continue;
      const m = mini(clamp((k + 0.5) * every, c.in, c.out));
      if (X) g.drawImage(m, 0, 0, m.width, m.height, q, o.pics[0], ps + 0.7, o.pics[1]); else g.drawImage(m, 0, 0, m.width, m.height, o.pics[0], q, o.pics[1], ps + 0.7);
    }
    if (o.wave[1]) {
      g.fillStyle = ink("meta-foreground"); g.globalAlpha = 0.75; const mid = o.wave[0] + o.wave[1] / 2;
      const from = Math.max(0, Math.floor((-p) / 3)), to = Math.min(n / 3, (this.L - p) / 3);
      g.beginPath(); const s0 = Math.floor(c.in * z / 3);
      for (let k = from; k < to; k++) { const src = (s0 + k) * 3 / z, v = loud(src) * o.wave[1] * 0.5 * (0.35 + d.s.voice * 0.7), q = p + (src - c.in) * z; if (X) g.rect(q, mid - v, 1.7, v * 2); else g.rect(mid - v, q, v * 2, 1.7); }
      g.fill(); g.globalAlpha = 1;
    }
    if (o.words[1] && z > (X ? 58 : 8)) this.drawWords(c, p, n, up);
    g.restore();
    const hot = !on && !up && this.hover?.k === "edge" && this.hover.id === c.id ? this.hover.side : null;
    g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); hair(g); g.restore();
    const cut = d.sel?.kind === "cut" ? d.sel : null, ends = cut ? [Math.abs(c.in - cut.b) < 0.02 && "in", Math.abs(c.out - cut.a) < 0.02 && "out"] : [];
    if ((on || hot || ends.some(Boolean)) && !up && this.fit.x < 0.6) for (const side of ["in", "out"] as const) {
      if ((hot && hot !== side && !ends.includes(side)) || (!on && !hot && !ends.includes(side))) continue;
      const t = Math.min(13, n * 0.3), q = side === "in" ? a : b - t;
      g.save(); box(g, r.x, r.y, r.w, r.h); g.clip(); g.fillStyle = ink("foreground"); g.globalAlpha = hot && !ends.includes(side) ? 0.7 : 1;
      if (X) g.fillRect(q, r.y, t, r.h); else g.fillRect(r.x, q, r.w, t);
      g.fillStyle = ink("background"); g.globalAlpha = 1; const m = 24;
      if (X) { box(g, q + t / 2 - 1.25, r.y + r.h / 2 - m / 2, 2.5, m, 1.2); } else { box(g, r.x + r.w / 2 - m / 2, q + t / 2 - 1.25, m, 2.5, 1.2); }
      g.fill(); g.restore();
    }
  }

  private rows(c: P.Clip, z: number) {
    // Text runs in rows, and every row stands at the moment it's said. A pause is empty space.
    const o = this.o, [a, b] = P.wordsOf(c), key = `${a}|${b}|${Math.round(z)}|${o.words[1]}|${Object.keys(this.d.s.fixes).length}`, had = this.lines.get(c.id);
    if (had?.key === key) return had.rows;
    const g = this.g, rows: { from: number; to: number }[] = []; let from = a, w = 0;
    for (let i = a; i <= b; i++) {
      const q = g.measureText(this.d.s.fixes[i] ?? WORDS[i]!.text).width + o.font * 0.28, tall = (WORDS[i]!.t0 - WORDS[from]!.t0) * z, pause = i > a && ((WORDS[i]!.t0 - WORDS[i - 1]!.t1 > 0.3 && tall >= o.line) || tall > o.line * 1.7);
      if (i > from && (w + q > o.words[1] - 22 || pause)) { rows.push({ from, to: i - 1 }); from = i; w = 0; }
      w += q;
    }
    if (b >= from) rows.push({ from, to: b });
    // No single word left alone when it still fits above.
    for (let k = rows.length - 1; k > 0; k--) {
      const end = rows[k]!, prev = rows[k - 1]!; if (end.from !== end.to || /[.]$/.test(WORDS[prev.to]!.text)) continue;
      let q = 0; for (let i = prev.from; i <= end.to; i++) q += g.measureText(this.d.s.fixes[i] ?? WORDS[i]!.text).width + o.font * 0.28; if (q < o.words[1] - 22) { prev.to = end.to; rows.splice(k, 1); }
    }
    this.lines.set(c.id, { key, rows });
    return rows;
  }

  private drawWords(c: P.Clip, p: number, n: number, up: boolean) {
    const g = this.g, o = this.o, d = this.d, z = this.scale, X = o.axis === "x", sel = d.sel?.kind === "words" ? d.sel : null;
    const here = P.toSource(d.s, d.time).src, inHere = here >= c.in && here < c.out;
    g.font = `500 ${o.font}px ${FONT}`; g.textBaseline = "alphabetic"; g.textAlign = "left";
    const put = (i: number, x: number, y: number, w: number, txt: string, max?: number) => {
      const on = sel && i >= sel.a && i <= sel.b, W = WORDS[i]!, now = inHere && here >= W.t0 - 0.05 && here < (WORDS[i + 1]?.t0 ?? W.t1) - 0.05;
      const r = X ? { x: x - 3, y: o.words[0] + 3, w: on && sel!.b > i ? (max ?? w) + 3 : Math.max(8, Math.min(w, max ?? w) + 6), h: o.words[1] - 6 } : { x: x - 3, y: y - o.line * 0.76, w: w + 6, h: o.line };
      if (!up) this.words.push({ ...r, w: i, id: c.id });
      // The spoken word is where the playhead stands in the text, so it wears the same ink line.
      if (on) { g.fillStyle = ink("accent"); const first = sel.a === i, last = sel.b === i; g.save(); g.beginPath(); g.rect(r.x - (first ? 0 : 0.5), r.y, r.w + (last ? 0 : X ? 0.5 : 4.5), r.h); g.clip(); box(g, r.x - (first ? 0 : 12), r.y + 1, r.w + (first ? 0 : 12) + (last ? 0 : 16), r.h - 2); g.fill(); g.restore(); }
      if (now) { g.fillStyle = ink("foreground"); box(g, r.x + 3, r.y + r.h - 3, Math.max(4, r.w - 6), 2, 1); g.fill(); }
      g.fillStyle = sel && !on ? ink("muted-foreground") : W.filler && !on ? ink("meta-foreground") : ink("foreground");
      if (i < d.heard) g.fillText(txt, x, y, X && max && w > max ? max : undefined);
    };
    if (X) {
      const [a, b] = P.wordsOf(c), y = o.words[0] + o.words[1] / 2 + o.font * 0.35;
      for (let i = a; i <= b; i++) {
        const W = WORDS[i]!, x = p + (W.t0 - c.in) * z, room = ((WORDS[i + 1]?.t0 ?? W.t1) - W.t0) * z - 3; if (x > this.W + 20 || x < -120) continue;
        const txt = d.s.fixes[i] ?? W.text; put(i, x, y, g.measureText(txt).width, txt, Math.max(6, room));
      }
    } else {
      // Rows keep their moment as long as they fit, then close up, and leave what has no room.
      const x0 = o.words[0] + 12, rows = this.rows(c, z), held = !up && d.sel?.kind === "clip" && d.sel.id === c.id ? 9 : 0, top = p + o.line * 0.95 + held, low = p + n - o.line * 0.42 - held, ys: number[] = [];
      rows.forEach((r, k) => ys.push(Math.max(p + Math.max(0, WORDS[r.from]!.t0 - c.in) * z + o.line * 0.86, k ? ys[k - 1]! + o.line : top)));
      for (let k = ys.length - 1, most = low; k >= 0; k--, most -= o.line) ys[k] = Math.min(ys[k]!, most);
      ys.forEach((y, k) => { ys[k] = Math.max(y, top + k * o.line); });
      for (const [k, r] of rows.entries()) {
        const y = ys[k]!; if (y < -20 || y > this.H + 30 || (k && y > low + 3)) continue;
        let x = x0; for (let i = r.from; i <= r.to; i++) { const txt = d.s.fixes[i] ?? WORDS[i]!.text, w = g.measureText(txt).width; put(i, x, y, w, txt); x += w + o.font * 0.28; }
      }
    }
  }

  private drawLayer(l: P.Layer, z: number) {
    const g = this.g, o = this.o, X = o.axis === "x", a = this.pos(P.layerStart(this.d.s, l)), n = Math.max(6, l.dur * z), r: Rect = X ? { x: a, y: o.layers[0], w: n, h: o.layers[1] } : { x: o.layers[0], y: a, w: o.layers[1], h: n };
    if (a > this.L + 10 || a + n < -10) return;
    this.bars.push({ ...r, id: l.id }); const on = this.d.sel?.kind === "layer" && this.d.sel.id === l.id;
    g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); plate(g, on); hair(g); g.clip();
    g.fillStyle = ink("foreground"); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
    const name = l.kind === "picture" ? "Loaf" : l.text;
    if (X) {
      const x = Math.max(r.x, 0) + 9, room = r.x + r.w - x > g.measureText(name).width + 6;
      if (room || n > 120) g.fillText(name, x, r.y + r.h / 2 + 0.5); else { g.restore(); g.save(); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = ink("muted-foreground"); g.fillText(name, r.x + r.w + 7, r.y + r.h / 2 + 0.5); }
    }
    else { g.translate(r.x + r.w / 2, r.y + 9); g.rotate(Math.PI / 2); g.fillText(name, 0, 0); }
    g.restore();
    if (on) { g.fillStyle = ink("foreground"); for (const e of [5, n - 7]) { if (X) box(g, r.x + e, r.y + r.h / 2 - 6, 2, 12, 1); else box(g, r.x + r.w / 2 - 6, r.y + e, 12, 2, 1); if (n > 60 || e > 5) g.fill(); } }
  }

  private drawMusic(s: P.State, z: number, end: number) {
    const g = this.g, o = this.o, X = o.axis === "x", a = Math.max(-4, this.pos(0)), b = Math.min(this.L + 4, this.pos(end)), on = this.d.sel?.kind === "music";
    if (b <= a) return;
    g.save(); if (X) box(g, a + 0.5, o.music[0] + 0.5, b - a - 1, o.music[1] - 1); else box(g, o.music[0] + 0.5, a + 0.5, o.music[1] - 1, b - a - 1); plate(g, on); hair(g); g.clip();
    g.fillStyle = ink(on ? "foreground" : "muted-foreground"); g.globalAlpha = 0.8; g.beginPath();
    const mid = o.music[0] + o.music[1] / 2, k0 = Math.floor(this.at(a) * z / 3), k1 = this.at(b) * z / 3; let low = 0;
    for (let k = k0; k < k1; k++) {
      const t = k * 3 / z; if (t < 0) continue; const src = P.toSource(s, t).src, w = WORDS[wordAfter(src - 0.2)], speaks = !!w && w.t0 < src + 0.2;
      low = s.duck ? low + ((speaks ? 1 : 0) - low) * 0.25 : 0; if (k === k0) low = s.duck && speaks ? 1 : 0;
      const beat = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(t * 3.3)), 3) * (0.6 + 0.4 * Math.sin(t * 0.7)), v = Math.max(0.7, o.music[1] * 0.56 * beat * Math.min(1, 0.45 + s.music * 1.3) * (1 - low * 0.66) * Math.min(1, t * 2, (end - t) / 2)), q = this.pos(t);
      if (X) g.rect(q, mid - v, 1.7, v * 2); else g.rect(mid - v, q, v * 2, 1.7);
    }
    g.fill(); g.restore();
  }

  private drawFlags() {
    const g = this.g, o = this.o, X = o.axis === "x"; if (this.fit.x > 0.5) return;
    g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
    for (const c of this.d.changes) {
      if (c.kind !== "cut") continue; const at = P.toTime(this.d.s, c.a), p = this.pos(at.t); if (p < -60 || p > this.L + 60 || at.there) continue;
      const w = g.measureText(c.text).width + 18, h = 22, [la, lh] = this.lane(), r: Rect = X ? { x: p - w / 2, y: la - 13, w, h } : { x: la + lh - w - 8, y: p - h / 2, w, h };
      g.save(); lift(g, 8, 2); box(g, r.x, r.y, r.w, r.h); g.fillStyle = ink("popover"); g.fill(); g.restore(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); hair(g);
      g.fillStyle = ink("info"); g.fillText(c.text, r.x + 9, r.y + h / 2 + 0.5); g.fillRect(r.x + 7, r.y + h / 2 + 1, w - 14, 1.5);
      this.flags.push({ ...r, c });
    }
  }

  private drawHead() {
    const g = this.g, X = this.o.axis === "x", p = this.pos(this.o.whole ? this.d.time : this.d.now), [la, lh] = this.lane();
    const a = this.o.whole ? la - 5 : X ? this.o.time[0] + this.o.time[1] - 4 : 0, b = this.o.whole ? la + lh + 5 : X ? this.H : this.W;
    const c = this.o.words[0], e = c + this.o.words[1];
    // A thin edge in the page's colour keeps the ink line readable over dark footage.
    g.save(); g.fillStyle = ink("foreground"); g.shadowColor = ink("background"); g.shadowBlur = 2;
    // It stops at the words, where the spoken one has the line under it instead.
    if (X && this.o.words[1] && this.pps.x > 58) { box(g, p - 1.25, a, 2.5, c - a, 1.25); g.fill(); box(g, p - 1.25, e, 2.5, b - e, 1.25); g.fill(); box(g, p - 5, a - 9, 10, 16, 5); g.fill(); }
    else if (X) { box(g, p - 1.25, a, 2.5, b - a, 1.25); g.fill(); if (!this.o.whole) { box(g, p - 5, a - 9, 10, 16, 5); g.fill(); } } else {
      box(g, a, p - 1.25, c - a, 2.5, 1.2); g.fill(); box(g, c + this.o.words[1] + 4, p - 1.25, b - c - this.o.words[1] - 4, 2.5, 1.2); g.fill();
    }
    g.restore();
  }

  /** What's being cut to, written at the edge. */
  private drawTrim() {
    const t = this.trimming!, g = this.g, o = this.o, X = o.axis === "x", s = this.d.s, i = s.clips.findIndex((c) => c.id === t.id), c = s.clips[i]; if (!c) return;
    const start = P.starts(s)[i]!, p = this.pos(t.side === "in" ? start : start + P.len(c)) + this.over, change = t.side === "in" ? -t.by : t.by;
    const txt = `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(2)} s`;
    g.save(); g.font = '500 13px "IBM Plex Mono", monospace'; const w = g.measureText(txt).width + 20, h = 28, [la, lh] = this.lane();
    const x = X ? clamp(p - w / 2, 4, this.W - w - 4) : la + lh / 2 - w / 2, y = X ? Math.max(2, la - h - 8) : t.side === "in" ? p - h - 8 : p + 8;
    lift(g, 12, 3); box(g, x, y, w, h); g.fillStyle = ink("foreground"); g.fill(); g.shadowColor = "transparent";
    g.fillStyle = ink("background"); g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, x + 10, y + h / 2 + 0.5); g.restore();
  }
}

/** The whole video at once. Touch anywhere to go there. */
export class Overview {
  cv = document.createElement("canvas");
  constructor(private d: Desk, private axis: "x" | "y", host: HTMLElement, private view: () => [number, number]) {
    const cv = this.cv; cv.className = "overview"; host.append(cv);
    const go = (e: PointerEvent) => { const r = cv.getBoundingClientRect(), k = axis === "x" ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height; d.seek(clamp(k, 0, 1) * P.total(d.s)); };
    let down = false;
    cv.addEventListener("pointerdown", (e) => { if (e.button) return; down = true; cv.setPointerCapture(e.pointerId); d.grab(); go(e); });
    cv.addEventListener("pointermove", (e) => { if (down) go(e); });
    const up = () => { if (down) { down = false; d.let(0); } }; cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    d.on(() => wake()); loop(() => { if (cv.isConnected) this.draw(); return false; });
  }
  draw() {
    const { g, w, h } = fitCanvas(this.cv), s = this.d.s, X = this.axis === "x", L = X ? w : h, C = X ? h : w, end = Math.max(0.1, P.total(s)), k = L / end, st = P.starts(s);
    if (!w || !h) return;
    g.save(); box(g, 0, 0, w, h); g.clip();
    s.clips.forEach((c, i) => {
      const a = st[i]! * k, n = P.len(c) * k, on = this.d.sel?.kind === "clip" && this.d.sel.id === c.id;
      g.fillStyle = ink(on ? "meta-foreground" : "input"); if (X) g.fillRect(a + 0.5, 0, Math.max(1, n - 1), C); else g.fillRect(0, a + 0.5, C, Math.max(1, n - 1));
    });
    g.restore();
    for (const l of s.layers) { const a = P.layerStart(s, l) * k, n = Math.max(3, l.dur * k); g.fillStyle = ink("muted-foreground"); if (X) { box(g, a, 3, n, 4, 2); } else { box(g, 3, a, 4, n, 2); } g.fill(); }
    for (const c of this.d.changes) { const a = P.toTime(s, c.a).t * k; g.fillStyle = ink("info"); if (X) box(g, a - 1.5, C - 9, 3, 9, 1); else box(g, C - 9, a - 1.5, 9, 3, 1); g.fill(); }
    const [a, b] = this.view(), p = clamp(a, 0, end) * k, n = (clamp(b, 0, end) - clamp(a, 0, end)) * k;
    g.strokeStyle = ink("foreground"); g.lineWidth = 2; if (X) box(g, p + 1, 1, Math.max(6, n - 2), C - 2); else box(g, 1, p + 1, C - 2, Math.max(6, n - 2)); g.stroke();
    g.fillStyle = ink("foreground"); const q = clamp(this.d.time * k, 1.5, L - 1.5); if (X) g.fillRect(q - 1.25, 0, 2.5, C); else g.fillRect(0, q - 1.25, C, 2.5);
  }
}

// The timeline: the playhead stands still and the video runs under it. Pull it to scrub, let go and it slides on, catch it again. Edges trim, a lifted clip makes room for itself.
import { type Desk } from "./desk";
import { Glide, type Mover, hold, Speed, Spring, buzz, calm, clamp, loop, mix, rubber, wake } from "./feel";
import * as P from "./project";
import { WORDS, border, loud, tail, wordAfter } from "./recordings";
import { behind } from "./behind";

type Lane = [start: number, size: number];
/** Which lanes there are, in pixels from the top. A size of 0 leaves one out. */
export type Lanes = { time: Lane; layers: Lane; pics: Lane; wave: Lane; words: Lane; music: Lane };
export type Look = { pps: number; min: number; max: number; lifted: number; font: number; lanes: Lanes };
/** Between two sets of lanes, for a timeline that opens under a finger. What's too thin to read stays away. */
export const between = (a: Lanes, b: Lanes, k: number): Lanes => Object.fromEntries(Object.keys(a).map((n) => { const p = a[n as keyof Lanes], q = b[n as keyof Lanes], size = mix(p[1], q[1], k); return [n, [mix(p[0], q[0], k), size < 9 ? 0 : size]]; })) as Lanes;
const FONT = '"Inter Variable", sans-serif';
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
  pps: Mover;
  /** 0 to 1: how much of the lanes that come with opening can be seen. */
  open = 1;
  private zoom: number;
  private off = new Map<string, Glide>();
  private seen: { at: Map<string, number>; now: number } | null = null;
  private W = 1; private H = 1;
  private lift: { id: string; at: number; px: number; py: number; part: number; cross: number; home: Mover | null; hx: number; hy: number; scroll: number } | null = null;
  private over = 0; private hover: Hit | null = null;
  private trimming: { id: string; side: "in" | "out"; by: number } | null = null;
  private words: (Rect & { w: number; id: string })[] = [];
  private flags: (Rect & { c: P.Change })[] = [];
  private bars: (Rect & { id: string })[] = [];
  private g!: CanvasRenderingContext2D;

  constructor(private d: Desk, public o: Look, host: HTMLElement) {
    this.pps = new Glide(o.pps); this.zoom = o.pps;
    (globalThis as { timeline?: Timeline }).timeline = this; // For tools/, which measure it.
    this.cv.className = "timeline"; this.cv.tabIndex = -1; host.append(this.cv);
    d.on((k) => { if (k === "edit") this.settle(); if (k === "load") { this.off.clear(); this.seen = null; } if (k === "sel" || k === "edit") this.reach(); wake(); });
    new ResizeObserver(() => wake()).observe(this.cv);
    this.touch();
    loop((dt) => {
      if (!this.cv.isConnected) return false;
      let busy = this.pps.step(dt);
      for (const [k, s] of this.off) if (s.step(dt, 0.002)) busy = true; else this.off.delete(k);
      const l = this.lift;
      if (l?.home) { if (l.home.step(dt, 0.004)) busy = true; else this.lift = null; }
      else if (l && l.scroll) { this.d.seek(this.d.now + l.scroll * dt); this.place(); busy = true; }
      this.draw();
      return busy;
    });
  }

  // ---- time to pixels and back
  pos(t: number) { return this.W / 2 + (t - this.d.now) * this.pps.x; }
  at(p: number) { return this.d.now + (p - this.W / 2) / this.pps.x; }
  get scale() { return this.pps.x; }

  /** A chosen clip has both its ends on the screen, or there would be nothing to trim it by. */
  private reach() {
    if (this.lift || this.W < 2) return;
    const x = this.d.sel, i = x?.kind === "clip" ? this.d.s.clips.findIndex((c) => c.id === x.id) : -1; let z = this.zoom;
    if (i >= 0) {
      const a = P.starts(this.d.s)[i]!, b = a + P.len(this.d.s.clips[i]!), t = this.d.time, H = this.W / 2;
      if (t >= a - 0.01 && t <= b + 0.01) z = Math.max(this.o.min, Math.min(z, (H - 30) / Math.max(0.01, t - a), (H - 30) / Math.max(0.01, b - t)));
    }
    if (Math.abs(this.pps.to - z) > 0.01) this.pps.aim(z);
  }
  /** After a change, everything starts from where it was on the screen and slides to its new place. */
  private settle() {
    if (!this.seen || this.lift) return;
    const st = P.starts(this.d.s), ref = this.d.now;
    this.d.s.clips.forEach((c, i) => {
      const was = this.seen!.at.get(c.id); if (was === undefined) return;
      const by = was - (st[i]! - ref);
      if (Math.abs(by) > 0.004 && Math.abs(by) * this.scale < this.W * 3) this.nudge(c.id, by);
    });
  }
  private nudge(id: string, by: number) { if (calm()) return; this.off.set(id, new Glide(by).aim(0)); }
  private order() { const l = this.lift; return l ? P.move(this.d.s, [l.id], l.at).clips : this.d.s.clips; }

  zoomTo(z: number) { this.zoom = clamp(z, this.o.min, this.o.max); this.pps.aim(this.zoom); wake(); }

  // ---- fingers
  private touch() {
    const cv = this.cv, d = this.d;
    const fingers = new Map<number, { x: number; y: number }>();
    let mode: "" | "wait" | "pan" | "trim" | "lift" | "words" | "layer" | "pinch" | "dead" = "";
    let sx = 0, sy = 0, timer = 0, hit: Hit = { k: "none" }, speed = new Speed(), touchy = false, caught = false;
    let src0 = 0, now0 = 0, z0 = 1, span0 = 1, w0 = 0, dur0 = 0, snapped = -1;
    const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    const beginLift = (p: { x: number; y: number }) => {
      if (hit.k !== "clip" && hit.k !== "word") return;
      const id = hit.id, i = d.s.clips.findIndex((c) => c.id === id); if (i < 0 || d.s.clips.length < 2) return;
      mode = "lift"; const c = d.s.clips[i]!, a = P.starts(d.s)[i]!;
      this.lift = { id, at: i, px: p.x, py: p.y, part: clamp((this.at(p.x) - a) / P.len(c), 0, 1), cross: p.y - this.lane()[0], home: null, hx: 0, hy: 0, scroll: 0 };
      d.begin(); d.select({ kind: "clip", id }); this.pps.aim(this.o.lifted); buzz(12); wake();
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
        if (hit.k === "word" && touchy) { mode = "words"; w0 = hit.w; d.select({ kind: "words", a: w0, b: w0 }); buzz(12); }
        else beginLift(p);
      }, touchy ? 400 : 420);
      wake();
    });

    cv.addEventListener("pointermove", (e) => {
      const p = at(e);
      if (!fingers.has(e.pointerId)) { if (e.pointerType === "mouse") { this.hover = this.hit(p.x, p.y, false); cv.style.cursor = this.hover.k === "edge" || (this.hover.k === "layer" && this.hover.edge) ? "ew-resize" : this.hover.k === "flag" ? "pointer" : "grab"; wake(); } return; }
      fingers.set(e.pointerId, p); speed.add(p.x, p.y);
      const dx = p.x - sx, dy = p.y - sy;
      if (mode === "pinch") { const [a, b] = [...fingers.values()]; if (a && b) { this.zoom = clamp(z0 * Math.hypot(a.x - b.x, a.y - b.y) / span0, this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); } return; }
      if (mode === "wait") {
        if (Math.hypot(dx, dy) < (hit.k === "edge" ? 2 : touchy ? 8 : 3)) return;
        clearTimeout(timer);
        const flat = Math.abs(dx) >= Math.abs(dy);
        if (hit.k === "edge") {
          const h = hit, c = d.begin().clips.find((c) => c.id === h.id)!; mode = "trim"; this.pps.jump(this.pps.x); src0 = c[h.side]; now0 = d.now; snapped = -1; if (d.sel?.kind !== "cut") d.select({ kind: "clip", id: h.id });
        } else if (hit.k === "layer" && (!touchy || (d.sel?.kind === "layer" && d.sel.id === hit.id))) {
          const h = hit, l = d.begin().layers.find((l) => l.id === h.id)!; mode = "layer"; src0 = P.layerStart(d.s, l); dur0 = l.dur; d.select({ kind: "layer", id: l.id });
        } else if (hit.k === "word" && !touchy) { mode = "words"; w0 = hit.w; }
        else if (!flat && dy < 0 && hit.k === "clip") beginLift(p);
        else mode = "pan";
        if ((mode as string) === "wait") mode = "pan";
        if (mode === "pan") { sx = p.x; sy = p.y; now0 = d.now; }
      }
      if (mode === "pan") d.drag(now0 - (p.x - sx) / this.pps.x, this.W / this.pps.x);
      if (mode === "words") { const w = this.wordNear(p.x); if (w >= 0) { const s = { kind: "words" as const, a: Math.min(w0, w), b: Math.max(w0, w) }; if (d.sel?.kind !== "words" || d.sel.a !== s.a || d.sel.b !== s.b) { d.select(s); if (touchy) buzz(3); } } }
      if (mode === "trim" && hit.k === "edge") {
        const h = hit, [lo, hi] = P.limits(d.s, h.id, h.side), z = this.scale, want = src0 + dx / z;
        let src = clamp(want, lo, hi); this.over = rubber((want - src) * z, 60);
        // Edges are drawn to the gaps between words.
        const k = wordAfter(src); let best = -1, bd = Math.min(8 / z, 0.09);
        for (const j of [k - 1, k, k + 1]) if (j >= 0 && j < WORDS.length) { const q = h.side === "in" ? border(j) : tail(j); if (Math.abs(q - src) < bd && q >= lo && q <= hi) { bd = Math.abs(q - src); best = q; } }
        if (best >= 0) { src = best; if (snapped !== best) { snapped = best; buzz(4); } } else snapped = -1;
        this.trimming = { id: h.id, side: h.side, by: src - src0 };
        if (d.sel?.kind === "cut") d.sel = h.side === "in" ? { ...d.sel, b: src } : { ...d.sel, a: src };
        d.live((s) => P.trim(s, h.id, h.side, src), h.side === "in" ? now0 - (src - src0) : undefined);
        const i = d.s.clips.findIndex((c) => c.id === h.id), c = d.s.clips[i]!, q = d.s.clips[h.side === "in" ? i - 1 : i + 1];
        d.pair = h.side === "in" ? { a: q ? { src: q.out - 0.03, zoom: q.zoom } : null, b: { src: c.in, zoom: c.zoom }, active: 1 } : { a: { src: c.out - 0.03, zoom: c.zoom }, b: q ? { src: q.in, zoom: q.zoom } : null, active: 0 };
      }
      if (mode === "layer" && hit.k === "layer") {
        const h = hit, by = dx / this.scale, end = P.total(d.s);
        d.live((s) => {
          if (h.edge > 0) return P.layer(s, h.id, { dur: Math.max(0.4, dur0 + by) });
          let t = clamp(src0 + by, 0, end - 0.3); const src = P.toSource(s, t).src, w = WORDS[wordAfter(src)];
          if (w && Math.abs(w.t0 - src) * this.scale < 7) t += w.t0 - src;
          return P.layer(s, h.id, { at: P.toSource(s, Math.max(0, t)).src, dur: h.edge < 0 ? Math.max(0.4, dur0 - by) : dur0 });
        });
      }
      if (mode === "lift" && this.lift) {
        const l = this.lift, a = p.x; l.px = p.x; l.py = p.y;
        const near = Math.min(70, this.W * 0.18), lo = near - a, hi = a - (this.W - near);
        l.scroll = lo > 0 ? -(lo / near) * 9 : hi > 0 ? (hi / near) * 9 : 0;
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
      else if (m === "pan") d.let(-v.x / this.pps.x);
      else if (m === "trim") { this.trimming = null; this.over = 0; d.commit(); }
      else if (m === "layer") d.commit();
      else if (m === "words") d.let(0);
      else if (m === "lift" && this.lift) {
        const l = this.lift, id = l.id, to = l.at, r = this.liftRect(); l.scroll = 0;
        this.seen = null;
        const next = P.move(d.s, [id], to), t = P.starts(next)[next.clips.findIndex((c) => c.id === id)]!;
        l.home = new Spring(1).aim(0); l.hx = r.x; l.hy = r.y;
        d.live((s) => P.move(s, [id], to)); d.commit(); buzz(8);
        this.pps.aim(this.zoom); d.glide(t + 0.001);
        if (calm()) this.lift = null;
      } else d.let(0);
      wake();
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", () => { this.hover = null; wake(); });
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.006), this.o.min, this.o.max); this.pps.jump(this.zoom); wake(); return; }
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      d.seek(d.time + by / this.pps.x);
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
    const clips = this.order(), st = P.starts({ ...this.d.s, clips }), t = this.at(l.px);
    let to = 0; clips.forEach((c, i) => { if (c.id !== l.id && st[i]! + P.len(c) / 2 < t) to++; });
    if (to === l.at) return;
    const was = new Map(clips.map((c, i) => [c.id, st[i]! + (this.off.get(c.id)?.x ?? 0)]));
    l.at = to; buzz(4);
    const next = this.order(), ns = P.starts({ ...this.d.s, clips: next });
    next.forEach((c, i) => { const by = was.get(c.id)! - ns[i]!; if (c.id !== l.id && Math.abs(by) > 0.004) this.nudge(c.id, by); });
  }
  private liftRect(): Rect {
    const l = this.lift!, c = this.d.s.clips.find((c) => c.id === l.id)!, n = P.len(c) * this.scale, h = this.lane()[1];
    return { x: l.px - n * l.part, y: l.py - l.cross, w: n, h };
  }
  /** All that belongs to a clip, across the timeline. */
  private lane(): [number, number] {
    const o = this.o.lanes, parts = [o.pics, o.wave, o.words].filter((x) => x[1] > 0), a = Math.min(...parts.map((x) => x[0]));
    return [a, Math.max(...parts.map((x) => x[0] + x[1])) - a];
  }

  private tap(h: Hit, p: { x: number; y: number }, touchy: boolean, wasPlaying: boolean) {
    const d = this.d, a = p.x;
    if (h.k === "flag") return d.takeBack(h.c);
    if (h.k === "word") {
      const same = d.sel?.kind === "words" && d.sel.a === h.w && d.sel.b === h.w;
      if (d.sel?.kind === "words" && !same && touchy) return d.select({ kind: "words", a: Math.min(d.sel.a, h.w), b: Math.max(d.sel.b, h.w) });
      return d.select(same ? null : { kind: "words", a: h.w, b: h.w });
    }
    if (h.k === "clip" || h.k === "edge") {
      const on = d.sel?.kind === "clip" && d.sel.id === h.id;
      d.select(on ? null : { kind: "clip", id: h.id });
      if (!touchy && !on) d.glide(this.at(a));
      return;
    }
    if (h.k === "layer") return d.select({ kind: "layer", id: h.id });
    if (h.k === "music") return d.select({ kind: "music" });
    if (d.sel) d.select(null); else if (!wasPlaying) d.glide(this.at(a));
  }

  private hit(x: number, y: number, touchy: boolean): Hit {
    const d = this.d, o = this.o.lanes, a = x, c = y, st = P.starts(d.s), [la, lh] = this.lane();
    const inside = (r: Rect, s = 0) => x >= r.x - s && x <= r.x + r.w + s && y >= r.y - s && y <= r.y + r.h + s;
    for (const f of this.flags) if (inside(f, touchy ? 8 : 2)) return { k: "flag", c: f.c };
    for (const b of [...this.bars].reverse()) if (inside(b, touchy ? 6 : 1)) {
      const near = touchy ? 16 : 8, p = x - b.x, n = b.w, on = d.sel?.kind === "layer" && d.sel.id === b.id;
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
      const hitWord = o.words[1] > 0 && this.words.find((w) => w.id === q.id && inside(w)); if (hitWord) return { k: "word", id: q.id, w: hitWord.w };
      if (!touchy && p1 - p0 > 30) { if (a - p0 < 8) return { k: "edge", id: q.id, side: "in" }; if (p1 - a < 8) return { k: "edge", id: q.id, side: "out" }; }
      if (o.words[1]) for (const w of this.words) if (w.id === q.id && inside(w, 3)) return { k: "word", id: q.id, w: w.w };
      return { k: "clip", id: q.id };
    }
    if (o.music[1] && c >= o.music[0] && c <= o.music[0] + o.music[1] && d.s.music > 0) return { k: "music" };
    return { k: "none" };
  }
  private wordNear(x: number) {
    let best = -1, bd = 1e9;
    for (const w of this.words) { const dx = Math.max(w.x - x, 0, x - w.x - w.w); if (dx < bd) { bd = dx; best = w.w; } }
    return bd < 260 ? best : -1;
  }

  // ---- drawing
  draw() {
    const { g, w, h } = fitCanvas(this.cv), o = this.o.lanes, d = this.d;
    if (!w || !h) return;
    this.g = g; this.W = w; this.H = h;
    const s = d.s, clips = this.order(), st = P.starts({ ...s, clips }), z = this.scale, end = P.total(s);
    this.words = []; this.flags = []; this.bars = [];
    const extra = clamp(this.open * 2 - 1, 0, 1); g.globalAlpha = extra;
    if (o.time[1] && extra) this.drawTime(z, end);
    if (o.music[1] && extra && s.music > 0) this.drawMusic(s, z, end);
    g.globalAlpha = 1;
    const seen = new Map<string, number>();
    clips.forEach((c, i) => {
      const a = st[i]! + (this.off.get(c.id)?.x ?? 0); seen.set(c.id, a - d.now);
      if (this.lift?.id === c.id) return;
      this.drawClip(c, this.pos(a), P.len(c) * z, false);
    });
    this.seen = { at: seen, now: d.now };
    if (o.layers[1] && extra) for (const l of s.layers) { g.globalAlpha = extra; this.drawLayer(l, z); g.globalAlpha = 1; }
    this.drawFlags();
    this.drawHead();
    if (this.trimming) this.drawTrim();
    if (this.lift) {
      const r = this.liftRect(), l = this.lift; let { x, y } = r, k = 1;
      if (l.home) { const i = clips.findIndex((c) => c.id === l.id), a = this.pos(st[i]!), [la] = this.lane(); x = mix(a, l.hx, l.home.x); y = mix(la, l.hy, l.home.x); k = Math.max(0, l.home.x); }
      const c = s.clips.find((c) => c.id === l.id)!;
      g.save(); lift(g, 26, 10, clamp(k, 0, 1));
      box(g, x, y, r.w, r.h); plate(g, true); g.restore();
      g.save(); g.translate(0, y - this.lane()[0]); this.drawClip(c, x, P.len(c) * z, true); g.restore();
    }
  }

  private drawTime(z: number, end: number) {
    const g = this.g, o = this.o.lanes, step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((k) => k * z > 74) ?? 60;
    g.font = '500 11px "IBM Plex Mono", monospace'; g.fillStyle = ink("meta-foreground"); g.textBaseline = "middle"; g.textAlign = "center";
    const from = Math.max(0, Math.floor(this.at(-40) / step) * step), to = Math.min(end, this.at(this.W + 40));
    for (let t = from; t <= to; t += step) { const p = this.pos(t); if (Math.abs(p - this.W / 2) < 26) continue; const txt = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}${step < 1 ? (t % 1 ? ".5" : ".0") : ""}`; g.fillText(txt, p, o.time[0] + o.time[1] / 2); }
  }

  private drawClip(c: P.Clip, p: number, n: number, up: boolean) {
    if (!up && (p > this.W + 20 || p + n < -20)) return;
    const g = this.g, o = this.o.lanes, d = this.d, [la, lh] = this.lane(), gap = Math.min(1.5, n * 0.12);
    let a = p + gap, b = p + n - gap;
    const tr = this.trimming?.id === c.id ? this.trimming : null;
    if (tr && this.over) { if (tr.side === "in") a += this.over; else b += this.over; }
    const on = d.sel?.kind === "clip" && d.sel.id === c.id, r: Rect = { x: a, y: la, w: b - a, h: lh };
    if (r.w <= 0 || r.h <= 0) return;
    g.save(); box(g, r.x, r.y, r.w, r.h); plate(g, on || up); g.clip();
    // Pictures stay where they are in the recording, so a trimmed edge uncovers them instead of sliding them.
    const z = this.scale, ps = o.pics[1] * 1.6, every = ps / z;
    for (let k = Math.floor(c.in / every); k * every < c.out; k++) {
      const q = p + (k * every - c.in) * z; if (q > this.W + 4 || q + ps < -4) continue;
      const m = behind.small(clamp((k + 0.5) * every, c.in, c.out));
      g.drawImage(m, 0, 0, m.width, m.height, q, o.pics[0], ps + 0.7, o.pics[1]);
    }
    if (o.wave[1]) {
      g.fillStyle = ink("meta-foreground"); g.globalAlpha = 0.75; const mid = o.wave[0] + o.wave[1] / 2;
      const from = Math.max(0, Math.floor((-p) / 3)), to = Math.min(n / 3, (this.W - p) / 3);
      g.beginPath(); const s0 = Math.floor(c.in * z / 3);
      for (let k = from; k < to; k++) { const src = (s0 + k) * 3 / z, v = loud(src) * o.wave[1] * 0.5 * (0.35 + d.s.voice * 0.7), q = p + (src - c.in) * z; g.rect(q, mid - v, 1.7, v * 2); }
      g.fill(); g.globalAlpha = 1;
    }
    if (o.words[1] && z > 58) { g.globalAlpha = clamp(this.open * 2 - 1, 0, 1); this.drawWords(c, p, up); g.globalAlpha = 1; }
    g.restore();
    const hot = !on && !up && this.hover?.k === "edge" && this.hover.id === c.id ? this.hover.side : null;
    g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); hair(g); g.restore();
    const cut = d.sel?.kind === "cut" ? d.sel : null, ends = cut ? [Math.abs(c.in - cut.b) < 0.02 && "in", Math.abs(c.out - cut.a) < 0.02 && "out"] : [];
    if ((on || hot || ends.some(Boolean)) && !up) for (const side of ["in", "out"] as const) {
      if ((hot && hot !== side && !ends.includes(side)) || (!on && !hot && !ends.includes(side))) continue;
      const t = Math.min(13, n * 0.3), q = side === "in" ? a : b - t;
      g.save(); box(g, r.x, r.y, r.w, r.h); g.clip(); g.fillStyle = ink("foreground"); g.globalAlpha = hot && !ends.includes(side) ? 0.7 : 1;
      g.fillRect(q, r.y, t, r.h);
      g.fillStyle = ink("background"); g.globalAlpha = 1; const m = 24;
      box(g, q + t / 2 - 1.25, r.y + r.h / 2 - m / 2, 2.5, m, 1.2);
      g.fill(); g.restore();
    }
  }

  private drawWords(c: P.Clip, p: number, up: boolean) {
    const g = this.g, [top, tall] = this.o.lanes.words, font = this.o.font, d = this.d, z = this.scale, sel = d.sel?.kind === "words" ? d.sel : null;
    const here = P.toSource(d.s, d.time).src, inHere = here >= c.in && here < c.out, [a, b] = P.wordsOf(c), y = top + tall / 2 + font * 0.35;
    g.font = `500 ${font}px ${FONT}`; g.textBaseline = "alphabetic"; g.textAlign = "left";
    for (let i = a; i <= b; i++) {
      const W = WORDS[i]!, next = WORDS[i + 1]?.t0 ?? W.t1, x = p + (W.t0 - c.in) * z, room = Math.max(6, (next - W.t0) * z - 3); if (x > this.W + 20 || x < -120) continue;
      const txt = d.s.fixes[i] ?? W.text, w = g.measureText(txt).width, on = sel && i >= sel.a && i <= sel.b;
      const r = { x: x - 3, y: top + 3, w: on && sel!.b > i ? room + 3 : Math.max(8, Math.min(w, room) + 6), h: tall - 6 };
      if (!up) this.words.push({ ...r, w: i, id: c.id });
      if (on) { const first = sel.a === i, last = sel.b === i; g.fillStyle = ink("accent"); g.save(); g.beginPath(); g.rect(r.x - (first ? 0 : 0.5), r.y, r.w + (last ? 0 : 0.5), r.h); g.clip(); box(g, r.x - (first ? 0 : 12), r.y + 1, r.w + (first ? 0 : 12) + (last ? 0 : 16), r.h - 2); g.fill(); g.restore(); }
      // The spoken word is where the playhead stands in the text, so it wears the same ink line.
      if (inHere && here >= W.t0 - 0.05 && here < next - 0.05) { g.fillStyle = ink("foreground"); box(g, r.x + 3, r.y + r.h - 3, Math.max(4, r.w - 6), 2, 1); g.fill(); }
      g.fillStyle = ink(sel && !on ? "muted-foreground" : W.filler && !on ? "meta-foreground" : "foreground");
      if (i < d.heard) g.fillText(txt, x, y, w > room ? room : undefined);
    }
  }

  private drawLayer(l: P.Layer, z: number) {
    const g = this.g, o = this.o.lanes, a = this.pos(P.layerStart(this.d.s, l)), n = Math.max(6, l.dur * z), r: Rect = { x: a, y: o.layers[0], w: n, h: o.layers[1] };
    if (a > this.W + 10 || a + n < -10) return;
    this.bars.push({ ...r, id: l.id }); const on = this.d.sel?.kind === "layer" && this.d.sel.id === l.id;
    g.save(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); plate(g, on); hair(g); g.clip();
    g.fillStyle = ink("foreground"); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
    const name = l.kind === "title" ? l.text : l.text.replace(/\.\w+$/, "").replace(/^./, (x) => x.toUpperCase());
    const x = Math.max(r.x, 0) + 9;
    if (n > 120 || r.x + r.w - x > g.measureText(name).width + 6) g.fillText(name, x, r.y + r.h / 2 + 0.5); else { g.restore(); g.save(); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = ink("muted-foreground"); g.fillText(name, r.x + r.w + 7, r.y + r.h / 2 + 0.5); }
    g.restore();
    if (on) { g.fillStyle = ink("foreground"); for (const e of [5, n - 7]) { box(g, r.x + e, r.y + r.h / 2 - 6, 2, 12, 1); if (n > 60 || e > 5) g.fill(); } }
  }

  private drawMusic(s: P.State, z: number, end: number) {
    const g = this.g, o = this.o.lanes, a = Math.max(-4, this.pos(0)), b = Math.min(this.W + 4, this.pos(end)), on = this.d.sel?.kind === "music";
    if (b <= a) return;
    g.save(); box(g, a + 0.5, o.music[0] + 0.5, b - a - 1, o.music[1] - 1); plate(g, on); hair(g); g.clip();
    g.fillStyle = ink(on ? "foreground" : "muted-foreground"); g.globalAlpha *= 0.8; g.beginPath();
    const mid = o.music[0] + o.music[1] / 2, k0 = Math.floor(this.at(a) * z / 3), k1 = this.at(b) * z / 3; let low = 0;
    for (let k = k0; k < k1; k++) {
      const t = k * 3 / z; if (t < 0) continue; const src = P.toSource(s, t).src, w = WORDS[wordAfter(src - 0.2)], speaks = !!w && w.t0 < src + 0.2;
      low = s.duck ? low + ((speaks ? 1 : 0) - low) * 0.25 : 0; if (k === k0) low = s.duck && speaks ? 1 : 0;
      const beat = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(t * 3.3)), 3) * (0.6 + 0.4 * Math.sin(t * 0.7)), v = Math.max(0.7, o.music[1] * 0.56 * beat * Math.min(1, 0.45 + s.music * 1.3) * (1 - low * 0.66) * Math.min(1, t * 2, (end - t) / 2)), q = this.pos(t);
      g.rect(q, mid - v, 1.7, v * 2);
    }
    g.fill(); g.restore();
  }

  private drawFlags() {
    const g = this.g;
    g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
    for (const c of this.d.changes) {
      if (c.kind !== "cut") continue; const at = P.toTime(this.d.s, c.a), p = this.pos(at.t); if (p < -60 || p > this.W + 60 || at.there) continue;
      const w = g.measureText(c.text).width + 18, h = 22, la = this.lane()[0], r: Rect = { x: p - w / 2, y: Math.max(1, la - 13), w, h };
      g.save(); lift(g, 8, 2); box(g, r.x, r.y, r.w, r.h); g.fillStyle = ink("popover"); g.fill(); g.restore(); box(g, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); hair(g);
      g.fillStyle = ink("info"); g.fillText(c.text, r.x + 9, r.y + h / 2 + 0.5); g.fillRect(r.x + 7, r.y + h / 2 + 1, w - 14, 1.5);
      this.flags.push({ ...r, c });
    }
  }

  private drawHead() {
    const g = this.g, o = this.o.lanes, p = this.W / 2, a = Math.max(0, o.time[0] + o.time[1] - 4), line = (from: number, to: number) => { box(g, p - 1.25, from, 2.5, to - from, 1.25); g.fill(); };
    // A thin edge in the page's colour keeps the ink line readable over dark footage.
    g.save(); g.fillStyle = ink("foreground"); g.shadowColor = ink("background"); g.shadowBlur = 2;
    // It stops at the words, where the spoken one has the line under it instead.
    if (o.words[1] && WORDS.length && this.pps.x > 58) { line(a, o.words[0]); line(o.words[0] + o.words[1], this.H); } else line(a, this.H);
    if (o.time[1]) { box(g, p - 5, a - 9, 10, 16, 5); g.fill(); }
    g.restore();
  }

  /** What's being cut to, written at the edge. */
  private drawTrim() {
    const t = this.trimming!, g = this.g, s = this.d.s, i = s.clips.findIndex((c) => c.id === t.id), c = s.clips[i]; if (!c) return;
    const start = P.starts(s)[i]!, p = this.pos(t.side === "in" ? start : start + P.len(c)) + this.over, change = t.side === "in" ? -t.by : t.by;
    const txt = `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(2)} s`;
    g.save(); g.font = '500 13px "IBM Plex Mono", monospace'; const w = g.measureText(txt).width + 20, h = 28, la = this.lane()[0], x = clamp(p - w / 2, 4, this.W - w - 4), y = Math.max(2, la - h - 8);
    lift(g, 12, 3); box(g, x, y, w, h); g.fillStyle = ink("foreground"); g.fill(); g.shadowColor = "transparent";
    g.fillStyle = ink("background"); g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, x + 10, y + h / 2 + 0.5); g.restore();
  }
}

/** The whole video at once. Touch anywhere to go there. */
export function overview(d: Desk, view: () => [number, number]) {
  const cv = document.createElement("canvas"); cv.className = "overview"; let down = false;
  const go = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); d.seek(clamp((e.clientX - r.left) / r.width, 0, 1) * P.total(d.s)); }, up = () => { if (down) { down = false; d.let(0); } };
  cv.addEventListener("pointerdown", (e) => { if (e.button) return; down = true; cv.setPointerCapture(e.pointerId); d.grab(); go(e); });
  cv.addEventListener("pointermove", (e) => { if (down) go(e); }); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  loop(() => {
    if (!cv.isConnected) return false; const { g, w, h } = fitCanvas(cv), s = d.s, end = Math.max(0.1, P.total(s)), k = w / end, st = P.starts(s); if (!w || !h) return false;
    g.save(); box(g, 0, 0, w, h); g.clip();
    s.clips.forEach((c, i) => { g.fillStyle = ink(d.sel?.kind === "clip" && d.sel.id === c.id ? "meta-foreground" : "input"); g.fillRect(st[i]! * k + 0.5, 0, Math.max(1, P.len(c) * k - 1), h); }); g.restore();
    for (const l of s.layers) { g.fillStyle = ink("muted-foreground"); box(g, P.layerStart(s, l) * k, 3, Math.max(4, l.dur * k), 4, 2); g.fill(); }
    for (const c of d.changes) { g.fillStyle = ink("info"); box(g, P.toTime(s, c.a).t * k - 1.5, h - 9, 3, 9, 1); g.fill(); }
    const [a, b] = view(), p = clamp(a, 0, end) * k, n = (clamp(b, 0, end) - clamp(a, 0, end)) * k;
    g.strokeStyle = ink("foreground"); g.lineWidth = 2; box(g, p + 1, 1, Math.max(6, n - 2), h - 2); g.stroke(); g.fillStyle = ink("foreground"); g.fillRect(clamp(d.time * k, 1.5, w - 1.5) - 1.25, 0, 2.5, h);
    return false;
  });
  return cv;
}

/** A roller for the thumb: slow and exact, a frame at a time, and it spins on. */
export function roller(d: Desk) {
  const cv = document.createElement("canvas"); cv.className = "roller"; cv.setAttribute("role", "slider"); cv.setAttribute("aria-label", "Fine scrubbing"); let t0 = 0; const per = 1 / 110;
  hold(cv, { slack: 0, down() { t0 = d.grab(); }, move(dx) { d.drag(t0 - dx * per, 2); }, up(v) { d.let(-v.x * per); } });
  loop(() => {
    if (!cv.isConnected) return false; const { g, w, h } = fitCanvas(cv); if (h < 6) return false; const R = w / 2, step = Math.PI / Math.max(36, w / 9), turn = (d.now / per / R) % step;
    for (let a = -Math.PI / 2 - turn; a < Math.PI / 2; a += step) { if (a < -Math.PI / 2) continue; const x = R + Math.sin(a) * R, c = Math.cos(a); g.globalAlpha = c * 0.75; g.fillStyle = ink("muted-foreground"); g.fillRect(x - 0.9 * c, h * 0.2, 1.8 * c, h * 0.6); }
    g.globalAlpha = 1; return false;
  });
  return cv;
}

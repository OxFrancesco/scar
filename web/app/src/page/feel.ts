// How things move, on the design system's motion tokens: springs you can catch, flings, resistance at the ends, and how fast a finger was going.
export const now = () => performance.now();
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Something that goes from where it is to where it's told, and can be caught on the way. */
export interface Mover { x: number; to: number; v: number; readonly still: boolean; jump(x: number): this; aim(to: number, v?: number): this; step(dt: number, eps?: number): boolean }

/** The design system's one bounce (stiffness 320, damping 20), only for what a person drags, as it lands. */
export class Spring implements Mover {
  v = 0; to: number;
  constructor(public x: number) { this.to = x; }
  jump(x: number) { this.x = this.to = x; this.v = 0; return this; }
  aim(to: number, v?: number) { this.to = to; if (v !== undefined) this.v = v; if (calm()) this.jump(to); return this; }
  get still() { return this.x === this.to && this.v === 0; }
  step(dt: number, eps = 0.01) {
    if (this.still) return false;
    for (let left = Math.min(dt, 0.064); left > 0; left -= 0.004) { const h = Math.min(left, 0.004); this.v += (-320 * (this.x - this.to) - 20 * this.v) * h; this.x += this.v * h; }
    if (Math.abs(this.x - this.to) < eps && Math.abs(this.v) < eps * 8) { this.x = this.to; this.v = 0; }
    return true;
  }
}

/** Everything else moves on --ease-out, over --duration-ui unless it crosses the screen (300 ms, the layout's time). */
export class Glide implements Mover {
  v = 0; to: number; private from: number; private t = 1;
  constructor(public x: number, private ms = 200) { this.to = this.from = x; }
  jump(x: number) { this.x = this.to = this.from = x; this.t = 1; return this; }
  aim(to: number) { if (to === this.to && this.t < 1) return this; this.from = this.x; this.to = to; this.t = 0; if (calm() || to === this.x) this.jump(to); return this; }
  get still() { return this.t >= 1; }
  step(dt: number, _eps?: number) { if (this.still) return false; this.t = Math.min(1, this.t + (dt * 1000) / this.ms); this.x = this.t >= 1 ? this.to : mix(this.from, this.to, easeOut(this.t)); return true; }
}
/** --ease-out, cubic-bezier(0.23, 1, 0.32, 1), as a number. */
export function easeOut(x: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (at(0.23, 0.32, m) < x) lo = m; else hi = m; } return at(1, 1, (lo + hi) / 2);
}

/** Past the end, less and less follows. */
export const rubber = (over: number, size: number, c = 0.55) => (Math.sign(over) * Math.abs(over) * size * c) / (size + c * Math.abs(over));

/** Speed over the last 80 ms, in pixels per second. */
export class Speed {
  p: { t: number; x: number; y: number }[] = [];
  add(x: number, y: number) { const t = now(); this.p.push({ t, x, y }); while (this.p.length > 2 && t - this.p[0]!.t > 80) this.p.shift(); }
  get() {
    const a = this.p[0], b = this.p[this.p.length - 1];
    if (!a || !b || b.t - a.t < 4 || now() - b.t > 60) return { x: 0, y: 0 };
    return { x: ((b.x - a.x) / (b.t - a.t)) * 1000, y: ((b.y - a.y) / (b.t - a.t)) * 1000 };
  }
}

export const buzz = (ms = 5) => { try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* Not every phone lets a page do this. */ } };

type Loop = (dt: number) => boolean | void;
const loops = new Map<Loop, boolean>();
/** For the tests: hears how long everything that's drawn took in each frame. */
export const meter: { heard?: ((ms: number) => void) | undefined } = {};
let last = 0, on = false, asked = false;
/** Runs until it has nothing left to do. `wake` starts it again. */
export function loop(f: Loop, stays = false) { loops.set(f, stays); wake(); return () => void loops.delete(f); }
/** Ends what the screen before this one was drawing. */
export const clearLoops = () => { for (const [f, stays] of loops) if (!stays) loops.delete(f); };
export function wake() { asked = true; if (!on) { on = true; last = now(); requestAnimationFrame(frame); } }
function frame() {
  const t = now(), dt = Math.min(0.05, (t - last) / 1000);
  last = t; asked = false;
  let busy = false;
  for (const f of [...loops.keys()]) if (f(dt)) busy = true;
  meter.heard?.(now() - t);
  if (busy || asked) requestAnimationFrame(frame); else on = false;
}

/** A sheet or list row that the finger holds. Calls back with the distance; the caller moves things. */
export function hold(el: HTMLElement, h: {
  down?(e: PointerEvent): boolean | void; move(dx: number, dy: number, e: PointerEvent): void;
  up(v: { x: number; y: number }, moved: boolean, e: PointerEvent): void; slack?: number;
}) {
  el.addEventListener("pointerdown", (e) => {
    if (e.button || h.down?.(e) === false) return;
    const x = e.clientX, y = e.clientY, speed = new Speed();
    let moved = false;
    speed.add(x, y);
    el.setPointerCapture(e.pointerId);
    const mv = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < (h.slack ?? 4)) return;
      moved = true; speed.add(m.clientX, m.clientY); h.move(m.clientX - x, m.clientY - y, m); wake();
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end);
      h.up(speed.get(), moved, m); wake();
    };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  });
}

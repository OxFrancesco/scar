// One open project: the edit, the playhead, what's selected, undo, and the agent that works in the same file.
import { Glide, type Mover, Spring, buzz, calm, clamp, loop, rubber, wake } from "./feel";
import * as P from "./project";
import { type Side, behind } from "./behind";
import { type Timeline, read, write } from "./document";
import { WORDS, border, lay } from "./recordings";

type Kind = "edit" | "live" | "sel" | "agent" | "load" | "speech";

export class Desk {
  s!: P.State;
  name = "";
  /** Whether anybody speaks. Unknown while a new file is listened to. */
  speech: boolean | undefined;
  private listening: (() => void) | null = null;
  sel: P.Sel = null;
  past: P.State[] = []; future: P.State[] = [];
  /** Seconds into the finished video. Past either end while a finger pulls it there. */
  now = 0;
  playing = false;
  pair: { a: Side; b: Side; active: 0 | 1 } | null = null;
  /** A moment to show without going there, while the pointer runs over the words. */
  peek: number | null = null;
  changes: P.Change[] = [];
  agent: { at: "off" | "working" | "question" | "done"; text: string } = { at: "off", text: "" };
  /** How many words have been recognised so far, for a file that was just opened. */
  heard = Infinity;
  private base: P.State | null = null;
  private waiting: (() => void)[] = [];
  private vel = 0; private spring: Mover | null = null; private held = false;
  private fs = new Set<(k: Kind) => void>();

  constructor() {
    loop((dt) => {
      if (!this.s) return false;
      const end = P.total(this.s), was = this.now;
      if (this.playing) {
        this.now += dt;
        if (this.now >= end) { this.now = end; this.playing = false; this.tell("sel"); }
      } else if (this.spring) {
        if (!this.spring.step(dt, 0.001)) this.spring = null; else this.now = this.spring.x;
      } else if (this.vel) {
        // The same slowing down as scrolling on a phone.
        this.now += this.vel * dt; this.vel *= Math.exp(-2.1 * dt);
        if (this.now < 0 || this.now > end) { this.spring = new Spring(this.now).aim(this.now < 0 ? 0 : end, this.vel * 0.5); this.vel = 0; }
        else if (Math.abs(this.vel) < 0.02) this.vel = 0;
      }
      if (!this.playing && was !== this.now) this.tick(was);
      return this.playing || !!this.spring || !!this.vel;
    }, true);
  }
  on(f: (k: Kind) => void) { this.fs.add(f); }
  /** Before the screen is built anew. */
  forget() { this.fs.clear(); }
  /** The timeline as `scar` reads it. */
  get document(): Timeline { return write(this.s); }
  tell(k: Kind) { /* A copy: a listener may build the screen anew, with new listeners. */ for (const f of [...this.fs]) f(k); wake(); }

  // ---- playhead
  private tick(was: number) { for (const a of P.starts(this.s)) if (a > 0 && (was < a) !== (this.now < a)) { buzz(4); break; } }
  stop() { this.vel = 0; this.spring = null; this.playing = false; }
  /** The finger is on it now: everything that was moving stops where it is. */
  grab() { const was = this.playing; this.stop(); this.held = true; if (was) this.tell("sel"); return this.now; }
  drag(t: number, size: number) { const end = P.total(this.s), was = this.now; this.now = t < 0 ? rubber(t, size) : t > end ? end + rubber(t - end, size) : t; this.tick(was); wake(); }
  let(v = 0) {
    this.held = false;
    const end = P.total(this.s);
    if (this.now < 0 || this.now > end) this.spring = new Spring(this.now).aim(clamp(this.now, 0, end), v);
    else if (Math.abs(v) > 0.05 && !calm()) this.vel = clamp(v, -60, 60);
    this.flush(); wake();
  }
  seek(t: number) { this.stop(); const was = this.now; this.now = clamp(t, 0, P.total(this.s)); this.tick(was); wake(); }
  glide(t: number) { this.vel = 0; this.playing = false; this.spring = new Glide(this.now, 300).aim(clamp(t, 0, P.total(this.s))); if (calm()) { this.now = this.spring.x; } wake(); }
  play() { this.vel = 0; this.spring = null; if (this.now >= P.total(this.s) - 0.05) this.now = 0; this.playing = !this.playing; this.tell("sel"); }
  /** Something is held, by a finger on the text, the picture or the timeline. */
  get busy() { return !!this.base; }
  get time() { return clamp(this.now, 0, P.total(this.s)); }

  // ---- changing things
  select(sel: P.Sel) { this.sel = sel; this.tell("sel"); }
  /** Makes a change and keeps the playhead on the same picture. */
  edit(f: (s: P.State) => P.State, o: { sel?: P.Sel; at?: number } = {}) {
    const next = f(this.s);
    if (next === this.s) return false;
    this.past.push(this.s); this.future = [];
    this.swap(next, o.at);
    if (o.sel !== undefined) this.sel = o.sel; else this.check();
    this.tell("edit");
    return true;
  }
  private swap(next: P.State, at?: number) {
    const here = P.toSource(this.s, this.time).src;
    this.s = next; this.spring = null; this.vel = 0;
    this.now = at ?? P.toTime(next, here).t;
  }
  private check() {
    const x = this.sel;
    if (x?.kind === "clip" && !this.s.clips.some((c) => c.id === x.id)) this.sel = null;
    if (x?.kind === "layer" && !this.s.layers.some((l) => l.id === x.id)) this.sel = null;
  }
  /** While something is held: `live` redraws from where it started, `commit` makes it one step to undo. */
  begin() { this.base = this.s; this.held = true; return this.s; }
  live(f: (s: P.State) => P.State, at?: number) { this.s = f(this.base!); if (at !== undefined) this.now = at; this.tell("live"); }
  commit() {
    const b = this.base; this.base = null; this.pair = null;
    if (b && b !== this.s) { this.past.push(b); this.future = []; }
    this.check(); this.tell("edit"); this.let(0);
  }
  cancel() { if (this.base) this.s = this.base; this.base = null; this.pair = null; this.tell("edit"); this.let(0); }
  undo() { const p = this.past.pop(); if (!p) return; this.future.push(this.s); this.swap(p); this.check(); this.tell("edit"); }
  redo() { const p = this.future.pop(); if (!p) return; this.past.push(this.s); this.swap(p); this.check(); this.tell("edit"); }

  // ---- the agent
  /** Someone else's change goes under your undo steps too, so undoing yours never undoes theirs. */
  private everywhere(f: (s: P.State) => P.State) {
    this.swap(f(this.s)); this.past = this.past.map(f); this.future = this.future.map(f); this.check(); this.tell("edit");
  }
  /** Runs now, or as soon as nothing is held. */
  private whenFree(f: () => void) { if (this.held || this.base) this.waiting.push(f); else f(); }
  private flush() { const w = this.waiting; this.waiting = []; for (const f of w) setTimeout(f, 180); }
  ask(what = "") {
    if (this.agent.at === "working") return;
    const mute = !this.speech, cuts = mute ? P.slow(this.s) : P.slack(this.s), titled = this.s.layers.some((l) => l.text === "Day two");
    this.agent = { at: "working", text: mute ? "Claude is shortening the long shots" : "Claude is cutting pauses and fillers" }; this.tell("agent");
    setTimeout(() => this.whenFree(() => {
      const made: P.Change[] = cuts.map((c, i) => {
        const w = WORDS.filter((x) => x.t0 >= c.a - 0.02 && x.t1 <= c.b + 0.02);
        return { id: `${Date.now()}-${i}`, kind: "cut" as const, a: c.a, b: c.b, text: w.map((x) => x.text.replace(/,$/, "")).join(" ") || (mute ? "slow end" : "pause"), back: false };
      });
      const two = WORDS.findIndex((w, i) => w.text === "Day" && WORDS[i + 1]!.text === "two");
      const title = !mute && !titled && two >= 0 ? { id: "daytwo", kind: "title" as const, text: "Day two", at: border(two) + 0.1, dur: 2.2, place: "bottom" as const } : null;
      this.everywhere((s) => { let x = s; for (const c of cuts) x = P.cut(x, c.a, c.b); if (title && !x.layers.some((l) => l.id === title.id)) x = { ...x, layers: [...x.layers, title] }; return x; });
      if (title) made.push({ id: title.id, kind: "title", a: title.at, b: title.at, text: title.text, back: false });
      this.changes = [...this.changes, ...made];
      const n = cuts.length, what = [n ? `${n} ${n === 1 ? "cut" : "cuts"}` : "", title ? "a title" : ""].filter(Boolean).join(" and ");
      if (what) this.agent = { at: "question", text: `Keep Claude's ${what}?` }; else this.settled("Claude found nothing to cut");
      buzz(10); this.tell("agent");
    }), what ? 2200 : 3000);
  }
  takeBack(c?: P.Change) {
    for (const x of c ? [c] : this.changes) if (!x.back) {
      x.back = true;
      this.everywhere((s) => (x.kind === "title" ? P.dropLayer(s, x.id) : P.restore(s, x.a, x.b)));
    }
    this.changes = this.changes.filter((x) => !x.back);
    if (!this.changes.length) this.agent = { at: "off", text: "" };
    this.tell("agent");
  }
  keep() { this.changes = []; this.settled("Kept"); this.tell("agent"); }
  /** Done is said for four seconds. */
  private settled(text: string) { const said = { at: "done" as const, text }; this.agent = said; setTimeout(() => { if (this.agent === said) { this.agent = { at: "off", text: "" }; this.tell("agent"); } }, 4000); }

  // ---- opening
  load(id: string) {
    this.stop(); this.listening?.(); this.listening = null;
    const o = behind.open(id); lay(o.recordings); this.s = read(o.doc); this.name = o.name;
    this.past = []; this.future = []; this.sel = null; this.now = 0; this.changes = []; this.peek = null; this.agent = { at: "off", text: "" };
    this.heard = Infinity; this.speech = WORDS.length > 0;
    if (o.listen) {
      this.heard = 0; this.speech = undefined; this.agent = { at: "working", text: "Finding the words" };
      this.listening = o.listen((n) => {
        this.heard = n; if (this.speech === undefined) { this.speech = n > 0; this.tell("speech"); }
        if (n === Infinity) { this.listening = null; this.agent = { at: "off", text: "" }; this.tell("agent"); this.tell("edit"); } else this.tell("live");
      });
    }
    this.tell("load");
  }
}
export const clock = (t: number, parts = true) => { const s = Math.max(0, t), m = Math.floor(s / 60), r = Math.floor(s % 60); return `${m}:${String(r).padStart(2, "0")}${parts ? "." + Math.floor((s % 1) * 10) : ""}`; };

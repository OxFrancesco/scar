// The edit, and every way to change it. States are never changed in place, so undo is a list of them.
// It's a small model of edit/'s timeline: clips with in and out in seconds of the recording, layers held
// to a moment of the recording so they follow the words when something before them is cut.
import { LENGTH, LINES, WORDS, border, tail, wordAfter } from "./talk";

export type Clip = { id: string; in: number; out: number; zoom: number };
export type Place = "top" | "center" | "bottom";
export type Layer = { id: string; kind: "title" | "picture"; text: string; at: number; dur: number; place: Place };
export type State = {
  clips: Clip[]; layers: Layer[];
  captions: { on: boolean; look: number; place: Place };
  music: number; voice: number; duck: boolean; clean: boolean;
  fixes: Record<number, string>;
};
export type Change = { id: string; kind: "cut" | "title"; a: number; b: number; text: string; back: boolean };
export type Sel =
  | { kind: "clip"; id: string } | { kind: "layer"; id: string }
  | { kind: "words"; a: number; b: number } // words of the recording, both included
  | { kind: "cut"; a: number; b: number }   // a stretch that was cut: from this moment to that one
  | { kind: "music" } | null;

export const MIN = 0.2;
let n = 0;
const id = (p: string) => p + (++n).toString(36);

export function edited(): State {
  const clips = LINES.filter((l) => l.kept).map((l, i) => ({
    id: id("c"), in: Math.max(0, l.a - 0.1), out: tail(l.to), zoom: [1, 1.22, 1, 1.1, 1.32, 1, 1.16][i % 7]!,
  }));
  const loaf = LINES.find((l) => WORDS[l.from]!.text === "You" && WORDS[l.from + 1]!.text === "can")!;
  return {
    clips,
    layers: [
      { id: "title", kind: "title", text: "Bread takes two days", at: clips[0]!.in + 0.3, dur: 3.4, place: "bottom" },
      { id: "loaf", kind: "picture", text: "loaf.jpg", at: loaf.a + 0.5, dur: 3.6, place: "top" },
    ],
    captions: { on: true, look: 0, place: "bottom" }, music: 0.3, voice: 0.9, duck: true, clean: true, fixes: {},
  };
}
/** The recording as it comes off the camera. */
export function raw(): State {
  return { clips: [{ id: id("c"), in: 0, out: LENGTH, zoom: 1 }], layers: [], captions: { on: false, look: 0, place: "bottom" }, music: 0, voice: 0.9, duck: true, clean: false, fixes: {} };
}

export const len = (c: Clip) => c.out - c.in;
export const total = (s: State) => s.clips.reduce((a, c) => a + len(c), 0);
export function starts(s: State): number[] { let t = 0; return s.clips.map((c) => { const a = t; t += len(c); return a; }); }

export function toSource(s: State, t: number): { i: number; src: number } {
  let a = 0;
  for (let i = 0; i < s.clips.length; i++) {
    const d = len(s.clips[i]!);
    if (t < a + d || i === s.clips.length - 1) return { i, src: s.clips[i]!.in + Math.min(d - 0.001, Math.max(0, t - a)) };
    a += d;
  }
  return { i: -1, src: 0 };
}
/** Where a moment of the recording plays. A moment that was cut gives the join that replaced it. */
export function toTime(s: State, src: number): { t: number; there: boolean } {
  let a = 0, best = { t: 0, d: Infinity };
  for (const c of s.clips) {
    if (src >= c.in - 1e-6 && src < c.out) return { t: a + src - c.in, there: true };
    const d = src >= c.out ? src - c.out : (c.in - src) * 1.0001;
    if (d < best.d) best = { t: src >= c.out ? a + len(c) : a, d };
    a += len(c);
  }
  return { t: best.t, there: false };
}
export const layerStart = (s: State, l: Layer) => toTime(s, l.at).t;

/** The clip whose footage comes right before or after this one in the recording. */
export function around(s: State, c: Clip) {
  let lo = 0, hi = LENGTH;
  for (const o of s.clips) if (o.id !== c.id) {
    if (o.out <= c.in + 1e-6) lo = Math.max(lo, o.out);
    if (o.in >= c.out - 1e-6) hi = Math.min(hi, o.in);
  }
  return { lo, hi };
}

const cp = (s: State, p: Partial<State>): State => ({ ...s, ...p });

export function split(s: State, t: number): State {
  const { i, src } = toSource(s, t), c = s.clips[i];
  if (!c || src - c.in < MIN || c.out - src < MIN) return s;
  const clips = s.clips.slice();
  clips.splice(i, 1, { ...c, out: src }, { ...c, id: id("c"), in: src });
  return cp(s, { clips });
}
export const remove = (s: State, cid: string) => (s.clips.length > 1 ? cp(s, { clips: s.clips.filter((c) => c.id !== cid) }) : s);
export function trim(s: State, cid: string, side: "in" | "out", src: number): State {
  return cp(s, { clips: s.clips.map((c) => (c.id === cid ? { ...c, [side]: src } : c)) });
}
export function limits(s: State, cid: string, side: "in" | "out"): [number, number] {
  const c = s.clips.find((x) => x.id === cid)!, { lo, hi } = around(s, c);
  return side === "in" ? [lo, c.out - MIN] : [c.in + MIN, hi];
}
/** Puts these clips, in their order, before clip number `to` of the ones that stay. */
export function move(s: State, ids: string[], to: number): State {
  const lifted = s.clips.filter((c) => ids.includes(c.id)), rest = s.clips.filter((c) => !ids.includes(c.id));
  rest.splice(to, 0, ...lifted);
  return cp(s, { clips: rest });
}
export function cut(s: State, a: number, b: number): State {
  const clips: Clip[] = [];
  for (const c of s.clips) {
    if (b <= c.in || a >= c.out) { clips.push(c); continue; }
    const left = a - c.in > 0.08, right = c.out - b > 0.08;
    if (left) clips.push({ ...c, out: a });
    if (right) clips.push({ ...c, id: left ? id("c") : c.id, in: b });
  }
  return clips.length ? cp(s, { clips }) : s;
}
/** Brings a cut stretch back where it was in the recording. */
export function restore(s: State, a: number, b: number): State {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.09;
  const clips = s.clips.map((c) => ({ ...c }));
  const p = clips.findIndex((c) => near(c.out, a)), q = clips.findIndex((c) => near(c.in, b));
  if (p >= 0 && q === p + 1 && clips[p]!.zoom === clips[q]!.zoom) { clips[p]!.out = clips[q]!.out; clips.splice(q, 1); }
  else if (p >= 0) clips[p]!.out = b;
  else if (q >= 0) clips[q]!.in = a;
  else {
    let at = 0, best = -1;
    clips.forEach((c, i) => { if (c.out <= a + 0.09 && c.out > best) { best = c.out; at = i + 1; } });
    clips.splice(at, 0, { id: id("c"), in: a, out: b, zoom: 1 });
  }
  return cp(s, { clips });
}
export const cutWords = (s: State, a: number, b: number) => cut(s, border(a), border(b + 1));
export const layer = (s: State, lid: string, p: Partial<Layer>) => cp(s, { layers: s.layers.map((l) => (l.id === lid ? { ...l, ...p } : l)) });
export const addLayer = (s: State, l: Omit<Layer, "id">) => { const x = { ...l, id: id("l") }; return { state: cp(s, { layers: [...s.layers, x] }), id: x.id }; };
export const dropLayer = (s: State, lid: string) => cp(s, { layers: s.layers.filter((l) => l.id !== lid) });

/** Words that play, as numbers of the recording's words, per clip. A word belongs to the clip its middle is in. */
export function wordsOf(c: Clip): [number, number] {
  let a = wordAfter(c.in), b = wordAfter(c.out);
  if (WORDS[a] && (WORDS[a]!.t0 + WORDS[a]!.t1) / 2 < c.in) a++;
  if (b >= WORDS.length || (WORDS[b]!.t0 + WORDS[b]!.t1) / 2 >= c.out) b--;
  return [a, b];
}
/** What was cut right after this clip in the recording: null when nothing was. */
export function gapAfter(s: State, c: Clip | null): { a: number; b: number } | null {
  const a = c ? c.out : 0;
  const b = c ? around(s, c).hi : Math.min(...s.clips.map((x) => x.in));
  return b - a > 0.02 ? { a, b } : null;
}
export const said = (s: State, a: number, b: number) => { const o: string[] = []; for (let i = a; i <= b; i++) o.push(s.fixes[i] ?? WORDS[i]!.text); return o.join(" "); };

/** Pauses longer than half a second and fillers that still play. */
export function slack(s: State): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  for (const c of s.clips) {
    const [a, b] = wordsOf(c);
    if (b < a) continue;
    if (WORDS[a]!.t0 - c.in > 0.6) out.push({ a: c.in, b: WORDS[a]!.t0 - 0.1 });
    for (let k = a; k <= b; k++) {
      if (WORDS[k]!.filler) out.push({ a: border(k), b: border(k + 1) });
      else if (k < b && WORDS[k + 1]!.t0 - WORDS[k]!.t1 > 0.6) out.push({ a: WORDS[k]!.t1 + 0.14, b: WORDS[k + 1]!.t0 - 0.1 });
    }
    if (c.out - WORDS[b]!.t1 > 0.6) out.push({ a: WORDS[b]!.t1 + 0.14, b: c.out });
  }
  // "You know" is one filler, not two.
  const one: { a: number; b: number }[] = [];
  for (const x of out) { const last = one[one.length - 1]; if (last && x.a - last.b < 0.05 && x.a >= last.a) last.b = x.b; else one.push(x); }
  return one;
}

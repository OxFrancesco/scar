// The files the open video is made of, laid one after another on a single line of seconds with a space between them.
// Every moment in the page is a second on that line, so a cut, a word and a layer need one number each, also when the
// video uses many files. Only document.ts turns them into a file's name and its own seconds, and back.
export type Word = { i: number; text: string; t0: number; t1: number; section: number; filler: boolean };
export interface Recording {
  readonly src: string; readonly seconds: number;
  /** What's said in it, in its own seconds. Empty when nobody speaks. */
  readonly words: readonly Omit<Word, "i">[];
  /** How loud it is at a second of its own, 0 to 1. */
  readonly loud: (t: number) => number;
}
const SPACE = 10;
export let FILES: (Recording & { from: number })[] = [];
export let WORDS: Word[] = [];

export function lay(all: readonly Recording[]) {
  let from = 0; FILES = all.map((r) => { const f = { ...r, from }; from += r.seconds + SPACE; return f; });
  WORDS = FILES.flatMap((f) => f.words.map((w) => ({ ...w, t0: w.t0 + f.from, t1: w.t1 + f.from }))).map((w, i) => ({ ...w, i }));
}
export const fileAt = (s: number) => { let f = FILES[0]!; for (const x of FILES) if (x.from <= s + 1e-6) f = x; return f; };
export const loud = (s: number) => { const f = fileAt(s); return f.loud(s - f.from); };
/** Where the file that holds this moment begins and ends. */
export const bounds = (s: number): [number, number] => { const f = fileAt(s); return [f.from, f.from + f.seconds]; };

/** Where to cut between word k-1 and word k: just before k starts, never inside either. */
export function border(k: number): number {
  if (!WORDS.length) return 0;
  if (k >= WORDS.length) { const w = WORDS[WORDS.length - 1]!; return Math.min(bounds(w.t0)[1], w.t1 + 0.18); }
  const b = WORDS[k]!.t0, lo = bounds(b)[0], a = k > 0 && WORDS[k - 1]!.t1 > lo ? WORDS[k - 1]!.t1 : -1;
  return a >= 0 && b - a < 0.2 ? (a + b) / 2 : Math.max(lo, b - 0.1);
}
/** Where a clip that ends with word k stops. */
export function tail(k: number): number { const w = WORDS[k]!, end = bounds(w.t0)[1], next = Math.min(end, WORDS[k + 1]?.t0 ?? end); return Math.min(w.t1 + 0.14, (w.t1 + next) / 2); }
/** First word that ends after this moment. */
export function wordAfter(s: number): number { let lo = 0, hi = WORDS.length; while (lo < hi) { const m = (lo + hi) >> 1; if (WORDS[m]!.t1 > s) hi = m; else lo = m + 1; } return lo; }

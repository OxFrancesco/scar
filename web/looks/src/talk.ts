// The made-up recording: a baker's talk, 41 kept lines with the takes and pauses between them.
// Each line is one clip of the finished edit. [..] was cut, {..} is a filler still inside a kept line.

const SCRIPT: string[][] = [
  [
    "[So, um, hi.]",
    "I've baked bread every night for eleven years.",
    "And for the first three, {um,} the bread was bad.",
    "It wasn't terrible. It was flat, a little sour, and stale by lunch.",
    "[I mean, you could eat it, but, yeah.]",
    "People were kind about it. They bought the croissants.",
    "So one night I stopped changing the recipe and started writing things down.",
    "[The, the, sorry, let me say that again.]",
    "The time, the room, the water. Everything except how I felt.",
  ],
  [
    "After two weeks I had forty pages and one answer.",
    "I was {like} always in a hurry.",
    "Same flour, same oven, same hands. The good loaves were the slow ones.",
    "[Which is annoying, when you think about it.]",
    "Here's what happens on day one.",
    "You mix flour, water and salt, and then you leave it alone.",
    "No kneading for ten minutes. No machine.",
    "[Um, well, there is a machine, but.]",
    "The flour drinks the water, and the dough starts to hold itself together.",
    "You can see it. It goes from gravel to something like skin.",
    "Then you fold it. Four times, {you know,} half an hour apart.",
    "Each fold takes twenty seconds, so that's under two minutes of work.",
  ],
  [
    "And then it goes in the fridge, and you go to bed.",
    "[Okay, next one.]",
    "This is the part nobody believes.",
    "Cold dough keeps working. It just works slowly.",
    "The yeast gets sleepy, but the bacteria don't, and they make the flavour.",
    "[Sorry, some water.]",
    "Twelve hours in the cold tastes better than any flour I can buy.",
    "I tested that on my neighbours, {um,} without telling them.",
    "Nine out of ten picked the slow loaf.",
    "The tenth one is my brother.",
    "[Ha. Sorry, Marco.]",
  ],
  [
    "Day two is mostly waiting for the oven.",
    "Get it hotter than you think, and put a heavy pot inside.",
    "The pot traps the steam, and the steam keeps the crust soft while the loaf grows.",
    "[What was I, right, the lid.]",
    "After twenty minutes you take the lid off.",
    "That's when it goes brown, and that's when {like} the whole street wakes up.",
    "Don't cut it while it's hot. I know. Wait one hour.",
    "The inside is still cooking, and it turns to glue if you rush it.",
  ],
  [
    "So that's the recipe. Two days, and about fifteen minutes of work.",
    "[So, um, to finish.]",
    "People ask me if there's a shortcut.",
    "There is. It's called a supermarket.",
    "But if you have a fridge and some patience, you already have a bakery.",
    "[No, wait. Let me do that again.]",
    "Start tonight. Mix it before you brush your teeth.",
    "Fold it while you watch something.",
    "Tomorrow evening {you know,} you'll open that pot, and you'll get it.",
    "And when it goes wrong, write it down.",
    "The bad loaves taught me more than the good ones ever did.",
    "Thank you.",
  ],
];

export type Word = { i: number; text: string; t0: number; t1: number; section: number; filler: boolean; line: number };
export const WORDS: Word[] = [];
export const LINES: { a: number; b: number; kept: boolean; section: number; from: number; to: number }[] = [];

// A small repeatable random, so every visit shows the same recording.
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

let t = 0.7;
SCRIPT.forEach((lines, section) => {
  for (const raw of lines) {
    const kept = !raw.startsWith("[");
    const body = kept ? raw : raw.slice(1, -1);
    const from = WORDS.length;
    const a = t;
    let filler = false;
    for (let tok of body.split(" ")) {
      if (tok.startsWith("{")) filler = true;
      const ends = tok.includes("}");
      tok = tok.replace(/[{}]/g, "");
      const letters = tok.replace(/[^a-z]/gi, "").length;
      const len = (0.115 + 0.047 * letters + rnd() * 0.05) * 1.1;
      if (filler) t += 0.12;
      WORDS.push({ i: WORDS.length, text: tok, t0: t, t1: t + len, section, filler: filler || /^um,?$/i.test(tok), line: LINES.length });
      t += len + 0.025;
      if (/[.]$/.test(tok)) t += 0.34 + rnd() * 0.12;
      else if (/,$/.test(tok)) t += 0.15 + rnd() * 0.08;
      if (ends) filler = false;
    }
    const last = WORDS[WORDS.length - 1]!;
    LINES.push({ a, b: last.t1, kept, section, from, to: WORDS.length - 1 });
    t = last.t1 + 0.75 + rnd() * 1.1;
  }
  t += 0.8;
});
export const LENGTH = t + 0.4;

/** Where to cut between word k-1 and word k: just before k starts, never inside either. */
export function border(k: number): number {
  if (k <= 0) return Math.max(0, WORDS[0]!.t0 - 0.12);
  if (k >= WORDS.length) return Math.min(LENGTH, WORDS[WORDS.length - 1]!.t1 + 0.18);
  const a = WORDS[k - 1]!.t1, b = WORDS[k]!.t0;
  return b - a < 0.2 ? (a + b) / 2 : b - 0.1;
}
/** Where a clip that ends with word k stops. */
export function tail(k: number): number {
  const next = WORDS[k + 1]?.t0 ?? LENGTH;
  return Math.min(WORDS[k]!.t1 + 0.14, (WORDS[k]!.t1 + next) / 2);
}

/** First word that ends after this moment of the recording. */
export function wordAfter(s: number): number {
  let lo = 0, hi = WORDS.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (WORDS[m]!.t1 > s) hi = m; else lo = m + 1; }
  return lo;
}

/** Loudness of the voice, 0 to 1. */
export function loud(s: number): number {
  const w = WORDS[wordAfter(s)];
  if (!w || s < w.t0) return 0.03 + 0.02 * Math.sin(s * 91);
  const p = (s - w.t0) / (w.t1 - w.t0);
  const syll = Math.abs(Math.sin(p * Math.PI * Math.max(1, Math.round(w.text.length / 3))));
  return Math.min(1, (0.35 + 0.65 * syll) * Math.sin(Math.min(1, p * 5 + 0.15) * Math.PI / 2) * (0.72 + 0.28 * Math.sin(w.i * 2.7)));
}

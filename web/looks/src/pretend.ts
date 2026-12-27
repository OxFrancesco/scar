// Stands in for web/core and web/media: two videos, drawn as they play. Nothing else in the page knows they're made up.
import type { Behind, Video } from "./behind";
import type { Timeline } from "./document";
import { loop } from "./feel";
import { compose, forget, mini, pair, scene, still } from "./picture";
import * as P from "./project";
import { type Recording, lay } from "./recordings";
import * as talk from "./talk";

const TALK: Recording = { src: "talk.mp4", seconds: talk.LENGTH, words: talk.WORDS, loud: talk.loud };
const quiet = (src: string, seconds: number, hum: number): Recording => ({ src, seconds, words: [], loud: (t) => hum * (0.5 + 0.3 * Math.sin(t * 2.6) + 0.2 * Math.sin(t * 17 + Math.sin(t * 5))) });
const LOAF = [quiet("dough.mp4", 14, 0.3), quiet("fold.mp4", 12, 0.16), quiet("oven.mp4", 22, 0.1), quiet("crust.mp4", 11, 0.42), quiet("slice.mp4", 12, 0.5)];

const ms = (x: number) => Math.round(x * 1000) / 1000, kept = talk.LINES.filter((l) => l.kept), end = (k: number) => { const w = talk.WORDS[k]!, next = talk.WORDS[k + 1]?.t0 ?? talk.LENGTH; return Math.min(w.t1 + 0.14, (w.t1 + next) / 2); };
const see = kept.findIndex((l) => talk.WORDS[l.from]!.text === "You" && talk.WORDS[l.from + 1]!.text === "can");
const BAKERY: Timeline = {
  size: [3840, 2160], fps: 30,
  clips: kept.map((l, i) => { const zoom = [1, 1.22, 1, 1.1, 1.32, 1, 1.16][i % 7]!; return { id: `line-${i + 1}`, src: "talk.mp4", in: ms(Math.max(0, l.a - 0.1)), out: ms(end(l.to)), volume: 0.9, sound: "talk.clean.wav", ...(zoom > 1 ? { zoom } : {}) }; }),
  layers: [
    { id: "title", type: "text", text: "Bread takes two days", start: 0.3, end: 3.7, at: "bottom", enter: "rise", exit: "fade" },
    { id: "loaf", type: "image", src: "loaf.jpg", clip: `line-${see + 1}`, start: 0.3, at: "top-right", width: "36%", radius: 24, enter: "rise", exit: "fade" },
    { id: "said", type: "captions", src: "talk.words.json", of: "talk.mp4", at: "bottom", color: "#ffffffd9", active: "#ffffff", shadow: 24, hide: ["title"] },
  ],
  audio: [{ id: "music", src: "music.mp3", volume: 0.3, duck: true, fadeOut: 2 }],
};
const cut = (id: string, src: string, a: number, b: number, zoom?: number) => ({ id, src: `${src}.mp4`, in: a, out: b, volume: 0.6, ...(zoom ? { zoom } : {}) });
const DAY: Timeline = {
  size: [3840, 2160], fps: 30,
  clips: [cut("knead", "dough", 1.2, 5.4), cut("closer", "dough", 7, 9.6, 1.5), cut("fold", "fold", 0.6, 4.2), cut("again", "fold", 6.4, 9.1, 1.3), cut("in", "oven", 0.5, 4), cut("rising", "oven", 8, 14.5), cut("done", "oven", 18, 21, 1.4), cut("crust", "crust", 1, 6.2), cut("slice", "slice", 2.2, 8.4)],
  layers: [{ id: "title", type: "text", text: "Day two", start: 0.5, end: 3.4, at: "bottom", enter: "rise", exit: "fade" }],
  audio: [{ id: "music", src: "music.mp3", volume: 0.7, duck: false, fadeOut: 2 }],
};
/** An hour of it, only for tools/measure.mjs: `?video=hour`. */
const hour = () => {
  const n = Math.ceil(3600 / talk.LENGTH), at = (k: number) => k * talk.LENGTH;
  const all: Recording = { src: "talk.mp4", seconds: at(n), loud: (t) => talk.loud(t % talk.LENGTH), words: Array.from({ length: n }, (_, k) => talk.WORDS.map((w) => ({ ...w, t0: w.t0 + at(k), t1: w.t1 + at(k), section: w.section + k * 5 }))).flat() };
  const doc: Timeline = { ...BAKERY, clips: Array.from({ length: n }, (_, k) => BAKERY.clips.map((c) => ({ ...c, id: `${c.id}-${k}`, in: ms(Number(c.in) + at(k)), out: ms(Number(c.out) + at(k)) }))).flat(), layers: BAKERY.layers!.filter((l) => l.id !== "loaf") };
  return { name: "An hour", doc, recordings: [all] };
};
const long = (d: Timeline) => d.clips.reduce((a, c) => a + Number(c.out) - Number(c.in), 0);
const poster = (all: Recording[], s: number): Video["poster"] => (g, w, h) => { lay(all); scene(g, w, h, s, 1.1); };
const VIDEOS: Record<string, { video: Video; doc: Timeline; all: Recording[] }> = {
  talk: { video: { id: "talk", name: "Bakery talk", when: "Today", length: long(BAKERY), poster: poster([TALK], 6) }, doc: BAKERY, all: [TALK] },
  loaf: { video: { id: "loaf", name: "Loaf in the oven", when: "Tuesday", length: long(DAY), poster: poster([LOAF[2]!], 12) }, doc: DAY, all: LOAF },
};

export const pretend: Behind = {
  videos: () => Object.values(VIDEOS).map((v) => v.video),
  open: (id) => {
    const v = VIDEOS[id]; forget();
    if (id === "hour") return hour();
    if (v) return { name: v.video.name, doc: v.doc, recordings: v.all };
    return {
      name: "talk", doc: { size: [3840, 2160], fps: 30, clips: [{ id: "talk", src: "talk.mp4" }] }, recordings: [TALK],
      listen: (heard) => { let t = 0; const off = loop((dt) => { t += dt; const n = Math.max(0, t - 1.4) * talk.WORDS.length / 3.2; if (n >= talk.WORDS.length) { off(); heard(Infinity); return false; } if (n > 0) heard(n); return true; }, true); return off; },
    };
  },
  small: mini, frame: compose, sides: pair, layer: (g, w, h) => still(g, w, h),
  export: (s, on) => { let p = 0; const off = loop((dt) => { p = Math.min(1, p + dt / 5); on(p, (g, w, h) => void compose(g, w, h, s, p * P.total(s), null)); if (p >= 1) off(); return p < 1; }, true); return off; },
};

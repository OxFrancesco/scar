// The timeline as edit/AGENTS.md has it, and the page's own form of it. What the page has no control for stays in `raw`
// and is written back as it was, so a video that somebody or an agent made by hand loses nothing by being opened here.
import { FILES, fileAt } from "./recordings";
import type { Clip, Place, State } from "./project";
import * as P from "./project";

type Json = Record<string, unknown>;
export interface Timeline { size?: [number, number]; fps?: number; clips: Json[]; layers?: Json[]; audio?: Json[]; [k: string]: unknown }

const ms = (x: number) => Math.round(x * 1000) / 1000;
/** Loudness as a number: 0.5, or decibels such as "-17dB". */
const gain = (v: unknown, other: number) => (typeof v === "number" ? v : typeof v === "string" && /dB$/i.test(v) ? 10 ** (parseFloat(v) / 20) : other);
const PLACES = ["top", "center", "bottom"];
/** The three styles for captions, in the timeline's own settings. */
export const STYLES: Json[] = [{ color: "#ffffffd9", active: "#ffffff", shadow: 24 }, { color: "#ffffff", active: "#ffd84a", outline: 8, weight: 800 }, { color: "#ffffff", active: "#1d1c1a", plate: "#e8654f" }];

export function read(doc: Timeline): State {
  const clips: Clip[] = doc.clips.map((raw, i) => {
    const f = FILES.find((f) => f.src === raw.src) ?? FILES[0]!;
    return { id: String(raw.id ?? `clip-${i + 1}`), in: f.from + Number(raw.in ?? 0), out: f.from + Number(raw.out ?? f.seconds), zoom: typeof raw.zoom === "number" ? raw.zoom : 1, raw };
  });
  const s: State = { clips, layers: [], captions: { on: false, look: 0, place: "bottom" }, music: 0, voice: gain(doc.clips[0]?.volume, 0.9), duck: true, clean: doc.clips.some((c) => c.sound), fixes: {}, raw: doc };
  const starts = P.starts(s), end = P.total(s);
  for (const [i, raw] of (doc.layers ?? []).entries()) {
    const at = PLACES.includes(String(raw.at)) ? raw.at as Place : "bottom";
    if (raw.type === "captions") { s.captions = { on: true, place: at, look: raw.plate ? 2 : raw.outline ? 1 : 0, raw }; continue; }
    const k = clips.findIndex((c) => c.id === raw.clip), a = k < 0 ? 0 : starts[k]!, b = k < 0 ? end : a + P.len(clips[k]!), from = a + Number(raw.start ?? 0), to = raw.end === undefined ? b : a + Number(raw.end);
    s.layers.push({ id: String(raw.id ?? `layer-${i + 1}`), kind: raw.type === "text" ? "title" : raw.type === "image" ? "picture" : "other", text: String(raw.text ?? raw.src ?? raw.type), at: P.toSource(s, from).src, dur: to - from, place: at, raw });
  }
  const music = (doc.audio ?? []).find((a) => !a.voice);
  if (music) { s.music = gain(music.volume, 1); s.duck = !!music.duck; }
  return s;
}

export function write(s: State): Timeline {
  const { layers: _l, audio: _a, clips: _c, ...top } = s.raw, starts = P.starts(s);
  const clips = s.clips.map((c) => {
    const f = fileAt(c.in), { zoom: was, sound: _s, volume: _v, ...raw } = c.raw ?? {};
    return { ...raw, id: c.id, src: f.src, in: ms(c.in - f.from), out: ms(c.out - f.from), ...(c.zoom !== 1 ? { zoom: c.zoom } : typeof was === "object" ? { zoom: was } : {}), ...(s.voice !== 1 ? { volume: ms(s.voice) } : {}), ...(s.clean && f.words.length ? { sound: f.src.replace(/\.\w+$/, ".clean.wav") } : {}) };
  });
  const layers: Json[] = s.layers.map((l) => {
    const t = P.layerStart(s, l), k = s.clips.findIndex((_, i) => t >= starts[i]! - 1e-6 && t + l.dur <= starts[i]! + P.len(s.clips[i]!) + 1e-6), from = k < 0 ? t : t - starts[k]!, { clip: _k, ...raw } = l.raw ?? {};
    // Inside one clip it's held to that clip. Over several it counts from the start of the video, or it would end with the first.
    const when = { ...(k < 0 ? {} : { clip: s.clips[k]!.id }), start: ms(from), end: ms(from + l.dur) };
    if (l.kind === "title") return { enter: "rise", exit: "fade", ...raw, id: l.id, type: "text", text: l.text, at: l.place, ...when };
    if (l.kind === "picture") return { at: "top-right", width: "36%", radius: 24, enter: "rise", exit: "fade", ...raw, id: l.id, type: "image", src: l.text, ...when };
    return { ...raw, id: l.id, ...when };
  });
  if (s.captions.on) {
    const f = FILES.find((f) => f.words.length), over = s.layers.filter((l) => l.kind === "title" && l.place === s.captions.place).map((l) => l.id), { hide: _h, color: _1, active: _2, plate: _3, outline: _4, shadow: _5, weight: _6, ...raw } = s.captions.raw ?? {};
    layers.push({ id: "said", ...raw, type: "captions", src: raw.src ?? f?.src.replace(/\.\w+$/, ".words.json"), of: raw.of ?? f?.src, at: s.captions.place, ...STYLES[s.captions.look], ...(over.length ? { hide: over } : {}) });
  }
  const others = (s.raw.audio ?? []).filter((a) => a.voice), was = (s.raw.audio ?? []).find((a) => !a.voice), audio = [...others, ...(s.music > 0 ? [{ id: "music", src: "music.mp3", fadeOut: 2, ...was, volume: ms(s.music), duck: s.duck }] : [])];
  return { ...top, clips, ...(layers.length ? { layers } : {}), ...(audio.length ? { audio } : {}) };
}

// The timeline as an editor thinks of it: things on tracks, in whole frames. `read` makes it from the view, the functions below cut, move and trim it without
// touching anything else, and `steps` says what to change in the file to get there. Nothing here knows the page.
//
// V1 is the clips, one after the other. A gap between them is a card without a file and without a colour, so it shows the background, and older versions of
// Scar understand it too. What's struck out of a clip leaves pieces, and each piece is a thing of its own here. When they still stand side by side in the end
// they're written as one clip with struck parts again, so editing by the words goes on. The sound of a clip lies on the track `clips` and is written with its
// clip as long as both still match. Otherwise it becomes a sound of its own, linked to the clip.
import { type MixingDesk, type Step, step } from "../../../core/core.ts"
import type { Json, View } from "./view.ts"

export interface Thing {
  /** Its name while the timeline stays as it is: a piece's key, a layer's or a sound's id, and for the sound of a clip the piece's key with ` ~`. */
  readonly key: string
  readonly kind: "clip" | "sound" | "layer" | "audio"
  /** V1, V2 …, `clips` for the sound of the clips, A1, A2 … */
  readonly track: string
  /** Frames of the video. */
  readonly start: number; readonly len: number
  /** Seconds of its file at both ends, and how many of them pass in a second of video. That's 0 for what stands still. */
  readonly src: string; readonly from: number; readonly to: number; readonly rate: number
  /** How many seconds the file has. Endless for what stands still. */
  readonly long: number
  /** A clip and its own sound share this. */
  readonly own: string
  /** What else belongs together, as the file says. */
  readonly link: string
  readonly off: boolean
  /** Pieces of one clip. */
  readonly group: string
  /** Frames before `start` that a transition shows of it over the thing before. */
  readonly lead: number
  /** Seconds on the clock of its settings at `start`: keys and what hangs on a clip count from 0 there. */
  readonly zero: number
  /** It ends with the video, wherever that is. */
  readonly open: boolean
  /** What it's called when it has no file. */
  readonly name?: string | undefined
  readonly json: Json
  /** Its place in its list, or -1 for something new. */
  readonly index: number
  readonly picked?: boolean
}
export interface Cut { readonly fps: number; readonly things: ReadonlyArray<Thing>; readonly view: View }
export interface Track { readonly id: string; readonly name: string; readonly lock: boolean; readonly hide: boolean; readonly mute: boolean; readonly solo: boolean }
export type Side = "in" | "out"
/** An end of a thing. */
export interface Edge { readonly key: string; readonly side: Side }

export const end = (t: Thing) => t.start + t.len
export const heard = (t: Thing) => t.kind === "sound" || t.kind === "audio"
/** 1 for V1 and A1. The sound of the clips is 0, just above A1. */
export const place = (track: string) => track === "clips" ? 0 : Number(track.slice(1)) || 1
const video = (t: { readonly track: string }) => t.track[0] === "V"
const near = (a: number, b: number, by = 1e-6) => Math.abs(a - b) < by
const tidy = (x: number) => Math.round(x * 1e4) / 1e4
const { min, max, floor } = Math

// ---- reading

/** Which tracks things are on that don't all say so, as `lanes` in edit/mixer.blood works it out. */
const spread = (all: ReadonlyArray<{ readonly start: number; readonly len: number; readonly track: string | undefined }>, first: number, stacked: boolean): number[] => {
  const on = all.map((t) => t.track ? place(t.track) : 0), hits = (a: number, b: number) => all[a]!.start < all[b]!.start + all[b]!.len && all[b]!.start < all[a]!.start + all[a]!.len
  all.forEach((_, i) => { if (on[i]) return; let r = first; if (stacked) for (let k = 0; k < i; k++) if (hits(k, i)) r = max(r, on[k]! + 1); while (all.some((_, k) => k !== i && on[k] === r && hits(k, i))) r++; on[i] = r }); return on
}
const text = (v: unknown) => typeof v === "string" ? v : "", numb = (v: unknown, other: number) => typeof v === "number" ? v : other

export const read = (v: View, facts: (src: string) => { readonly seconds?: number | undefined; readonly sound?: { readonly seconds: number } | null | undefined } | undefined, /** `core.desk()`, which knows the track of everything. */ desk: Pick<MixingDesk, "layers" | "audio">): Cut => {
  const fps = v.fps, F = (s: number) => floor(s * fps + 0.5), things: Thing[] = [], total = F(v.seconds); let last = 0
  for (const p of v.pieces) {
    const j = p.clip.json, f = facts(p.clip.src), a = F(p.start), b = F(p.end), lead = p.head ? max(0, last - a) : 0, still = !p.clip.src || j.duration !== undefined, rate = still ? 0 : numb(j.speed, 1), start = a + lead; last = b
    // A gap is nothing at all.
    if (!p.clip.src && !j.color) continue
    const from = j.freeze ? p.from : still ? 0 : p.from + lead / fps * rate, base = { track: "V1", start, len: b - start, src: p.clip.src, from, to: still ? from : p.to, rate, long: still ? Infinity : f?.seconds ?? Infinity, own: p.key, link: text(j.link), off: !!j.off, group: p.clip.id, lead, zero: (still ? 0 : (p.from - p.clip.in) / rate) + lead / fps, open: false, json: j, index: p.clip.index }
    things.push({ ...base, key: p.key, kind: "clip" })
    if (!still && j.volume !== 0 && (j.sound || f?.sound)) things.push({ ...base, key: `${p.key} ~`, kind: "sound", track: "clips", long: (j.sound ? facts(text(j.sound))?.sound?.seconds : f?.sound?.seconds) ?? base.long })
  }
  v.layers.forEach((l, i) => {
    const j = l.json, moves = j.type === "video" && !j.freeze, rate = moves ? numb(j.speed, 1) : 0, start = F(l.start), len = max(0, F(l.end) - start), from = j.type === "html" ? 0 : numb(j.in, 0), long = moves ? facts(text(j.src))?.seconds ?? Infinity : Infinity
    if (len > 0) things.push({ key: l.id, kind: "layer", track: desk.layers[i] || "V2", start, len, src: text(j.src), from, to: from + len / fps * rate, rate, long, own: l.id, link: text(j.link), off: !!j.off, group: l.id, lead: 0, zero: 0, open: j.end === undefined && !j.clip && start + len >= total, name: l.text, json: j, index: i })
  })
  const sounds = v.sounds.map((l, i) => ({ start: F(l.start), end: F(l.end), track: desk.audio[i]?.on || "A1" })), rows = new Map<string, typeof sounds>(); for (const s of sounds) rows.set(s.track, [...rows.get(s.track) ?? [], s])
  // Where one sound begins under the end of another on its track, they cross. That's like a transition: the one that comes in counts from where the other is out.
  const under = (s: (typeof sounds)[number]) => rows.get(s.track)!.reduce((n, x) => x !== s && x.start < s.start && x.end > s.start && x.end < s.end ? max(n, x.end - s.start) : n, 0)
  v.sounds.forEach((l, i) => {
    const j = l.json, rate = numb(j.speed, 1), s = sounds[i]!, lead = s.end > s.start ? under(s) : 0, start = s.start + lead, len = max(0, s.end - start), from = numb(j.in, 0) + lead / fps * rate
    if (len > 0) things.push({ key: l.id, kind: "audio", track: s.track, start, len, src: text(j.src), from, to: from + len / fps * rate, rate, long: j.loop ? Infinity : facts(text(j.src))?.sound?.seconds ?? Infinity, own: l.id, link: text(j.link), off: !!j.off, group: l.id, lead, zero: lead / fps, open: j.end === undefined && !j.clip && start + len >= total, json: j, index: i })
  })
  return { fps, things, view: v }
}
/** The tracks from the top down: the highest layers first, then V1, the sound of the clips, and the audio. */
export const tracksOf = (c: Cut): ReadonlyArray<Track> => {
  const said = new Map((c.view.doc.tracks ?? []).map((t) => [text(t.id), t])); let v = 1, a = 1
  for (const id of [...said.keys(), ...c.things.map((t) => t.track)]) if (/^V\d+$/.test(id)) v = max(v, place(id)); else if (/^A\d+$/.test(id)) a = max(a, place(id))
  const one = (id: string): Track => { const t = said.get(id); return { id, name: text(t?.name), lock: !!t?.lock, hide: !!t?.hide, mute: !!t?.mute, solo: !!t?.solo } }
  return [...Array.from({ length: v }, (_, i) => one(`V${v - i}`)), one("clips"), ...Array.from({ length: a }, (_, i) => one(`A${i + 1}`))]
}

// ---- small changes to one thing

/** The same thing with its start moved by `d` frames, showing more or less of its file. */
const head = (t: Thing, d: number, fps: number): Thing => ({ ...t, start: t.start + d, len: t.len - d, from: t.rate ? t.from + d / fps * t.rate : t.from, zero: t.zero + d / fps })
const tail = (t: Thing, d: number, fps: number): Thing => ({ ...t, len: t.len + d, to: t.rate ? t.to + d / fps * t.rate : t.to, open: t.open && !d })
/** Only what lies of it between two frames. */
export const between = (t: Thing, a: number, b: number, fps: number): Thing => { const x = a > t.start ? head(t, a - t.start, fps) : t; return b < end(x) ? tail(x, b - end(x), fps) : x }
/** How far an edge can go, back and on: to what the file has, and a frame has to stay. */
export const room = (t: Thing, side: Side, fps: number): readonly [number, number] => {
  if (side === "in") return [t.rate ? -floor((t.from - t.lead / fps * t.rate) / t.rate * fps + 1e-3) : -Infinity, t.len - 1]
  return [1 - t.len, t.rate ? floor((t.long - t.to) / t.rate * fps + 1e-3) : Infinity]
}
let fresh = 0
/** Settings that only the first or only the last part of something keeps, taken off once for all pieces that share them. */
const halves = () => { const known = new Map<Json, readonly [Json, Json]>(); return (j: Json) => { let h = known.get(j); if (!h) { const { fadeOut: _o, fadeOutCurve: _p, exit: _x, ...left } = j, { transition: _t, fadeIn: _i, fadeInCurve: _j, enter: _e, ...right } = j; known.set(j, h = [left, right]) } return h } }
/** Cuts what lies across frame `at` in two. Whatever comes later of the same clip goes with the second half. */
const across = (all: ReadonlyArray<Thing>, at: number, fps: number, which: (t: Thing) => boolean): Thing[] => {
  const hit = new Set(all.filter((t) => which(t) && at > t.start && at < end(t)).map((t) => `${t.kind} ${t.group}`)); if (!hit.size) return [...all]
  // Named after the frame, so that a picture and its sound still belong together when they're cut one after the other.
  const n = `@${at}`, of = halves(), second = (t: Thing, x: Partial<Thing> = {}): Thing => ({ ...t, ...x, group: `${t.group}/${n}`, link: t.link && `${t.link}/${n}`, json: of(t.json)[1] })
  // The animations of a page go on in its second half where the first one stopped.
  const goesOn = (t: Thing, n: Thing): Thing => t.json.type === "html" ? { ...n, zero: 0, json: { ...keyed(n.json, (k) => tidy(k - t.zero - (at - t.start) / fps)), in: tidy(numb(t.json.in, 0) + t.zero + (at - t.start) / fps) } } : n
  return all.flatMap((t) => {
    if (!hit.has(`${t.kind} ${t.group}`) || !which(t)) return [t]
    if (end(t) <= at) return [{ ...t, json: of(t.json)[0] }]; if (t.start >= at) return [second(t)]
    return [{ ...tail(t, at - end(t), fps), json: of(t.json)[0], open: false }, goesOn(t, second(head(t, at - t.start, fps), { key: `${t.key}/${n}`, own: `${t.own}/${n}`, lead: 0 }))]
  })
}
/** Takes everything on a track out from frame `a` to `b`, and leaves a gap. */
const clear = (all: ReadonlyArray<Thing>, track: string, a: number, b: number, fps: number): Thing[] => {
  if (b <= a) return [...all]; const on = (t: Thing) => t.track === track
  return across(across(all, a, fps, on), b, fps, on).filter((t) => !on(t) || end(t) <= a || t.start >= b)
}
/** Lays things down over whatever was there. */
const lay = (all: ReadonlyArray<Thing>, news: ReadonlyArray<Thing>, fps: number): Thing[] => { let o = [...all]; for (const n of news) o = clear(o, n.track, n.start, end(n), fps); return [...o, ...news] }

type Keys = ReadonlySet<string>
/** Which tracks follow when something before them gets longer or shorter. */
export type Follows = (track: string) => boolean
/** Moves everything from a frame on, on the tracks in `own` and on those that follow. When the clips have no room for it, those that follow stay with them. */
const push = (all: ReadonlyArray<Thing>, from: number, by: number, own: ReadonlySet<string>, follows: Follows, not: Keys = new Set()): Thing[] => {
  if (!by) return [...all]; const goes = (t: Thing) => t.start >= from && !not.has(t.key)
  const fits = (track: string) => { if (by > 0) return true; const on = all.filter((t) => t.track === track), first = min(...on.filter(goes).map((t) => t.start)); return first + by >= 0 && !on.some((t) => !goes(t) && t.start < first && end(t) > first + by) }
  const main = own.has("V1") || fits("V1"), clips = own.has("clips") || main && follows("clips") && fits("clips")
  return all.map((t) => goes(t) && t.start + by >= 0 && (own.has(t.track) || (t.track === "clips" ? clips : main && follows(t.track))) ? { ...t, start: t.start + by } : t)
}
/** Settings with a zoom that goes from the first moment to the last, `was`, going from the first to the last again, which is `now`. Nothing when there's no such zoom. */
export const spanned = (j: Json, was: readonly [number, number], now: readonly [number, number]): Json | undefined => {
  const z = j.zoom as ReadonlyArray<Json> | undefined; if (!Array.isArray(z) || z.length !== 2) return undefined; const [a, b] = z as [Json, Json]
  return Math.abs(numb(a.t, 1e9) - was[0]) < 0.05 && Math.abs(numb(b.t, 1e9) - was[1]) < 0.05 && was[1] - was[0] > 0.1 && (Math.abs(was[0] - now[0]) > 1e-6 || Math.abs(was[1] - now[1]) > 1e-6) ? { ...j, zoom: [{ ...a, t: tidy(now[0]) }, { ...b, t: tidy(now[1]) }] } : undefined
}
/** Keys stay on their pictures when ends are trimmed. Only a zoom over the whole of something still goes over the whole of it, as in Resolve. */
const spanning = (before: ReadonlyArray<Thing>, after: Thing[], keys: Keys, fps: number): Thing[] => {
  const ends = (all: ReadonlyArray<Thing>, of: Thing): readonly [number, number] | undefined => { const on = all.filter((t) => t.kind === of.kind && t.group === of.group).sort((a, b) => a.start - b.start), a = on[0], z = on[on.length - 1]; return a && z && [a.zero - a.lead / fps, z.zero + z.len / fps] }, done = new Set<string>(), news = new Map<Json, Json>()
  for (const t of before) { if (!keys.has(t.key) || !video(t) || !Array.isArray(t.json.zoom) || done.has(t.group)) continue; done.add(t.group); const was = ends(before, t), now = ends(after, t), j = was && now && spanned(t.json, was, now); if (j) news.set(t.json, j) }
  return news.size ? after.map((t) => { const j = news.get(t.json); return j ? { ...t, json: j } : t }) : after
}
/** Whether V1 has nothing between two frames, so what follows can move up. */
const empty = (all: ReadonlyArray<Thing>, track: string, a: number, b: number) => !all.some((t) => t.track === track && t.start < b && end(t) > a)

// ---- what an editor does. Each takes the timeline and gives another one. `picked` marks what's chosen afterwards.

const unpicked = (all: ReadonlyArray<Thing>) => all.map((t) => t.picked ? { ...t, picked: false } : t)
export const blade = (c: Cut, at: number, which: (t: Thing) => boolean) => across(c.things, at, c.fps, which)

/** Closes the stretch from `a` to `b`, on the tracks in `own` as far as they're empty there. */
const closing = (all: ReadonlyArray<Thing>, a: number, b: number, own: ReadonlySet<string>, follows: Follows) => push(all, b, a - b, new Set([...own].filter((t) => empty(all, t, a, b))), follows)
export const remove = (c: Cut, keys: Keys, ripple: Follows | undefined): Thing[] => {
  const gone = c.things.filter((t) => keys.has(t.key)); let all = c.things.filter((t) => !keys.has(t.key)); if (!ripple) return all
  const spans: Array<{ a: number; b: number; own: Set<string> }> = []
  for (const t of [...gone].sort((x, y) => x.start - y.start)) { const s = spans[spans.length - 1]; if (s && t.start < s.b) { s.b = max(s.b, end(t)); s.own.add(t.track) } else spans.push({ a: t.start, b: end(t), own: new Set([t.track]) }) }
  for (const s of spans.reverse()) all = closing(all, s.a, s.b, s.own, ripple)
  return all
}
/** Takes out a stretch of time on the tracks that follow. */
export const extract = (c: Cut, a: number, b: number, on: Follows, ripple: boolean): Thing[] => {
  a = max(0, a);   let all: Thing[] = [...c.things]; for (const track of new Set(all.map((t) => t.track))) if (on(track)) all = clear(all, track, a, b, c.fps)
  return ripple ? push(all, b, a - b, new Set(), on) : all
}

/** What goes from one kind of track to the other changes its settings with it. Nothing when it can't go there. */
const onto = (t: Thing, track: string): Thing | undefined => {
  if (t.track === track) return t
  if (video(t) !== (track[0] === "V")) return undefined
  if (heard(t)) return track === "clips" ? t.kind === "sound" ? { ...t, track } : undefined : t.kind === "audio" ? { ...t, track } : { ...t, track, ...loose(t) }
  if (track === "V1" && t.kind === "layer") {
    if (t.json.type !== "video" && t.json.type !== "image") return undefined
    const { type: _, track: _t, clip: _c, start: _s, end: _e, enter, exit, opacity: _o, at: _a, width: _w, volume, fadeIn: _i, fadeOut: _u, blend: _b, ...rest } = t.json, secs = (m: unknown) => m && m !== "none" ? numb((m as Json).duration, 0.3) : undefined
    return { ...t, kind: "clip", track, open: false, index: -1, json: { ...rest, ...(secs(enter) ? { fadeIn: secs(enter) } : {}), ...(secs(exit) ? { fadeOut: secs(exit) } : {}), volume: volume ?? 0 } }
  }
  if (track !== "V1" && t.kind === "clip") {
    if (!t.src) return undefined
    const { transition: _t, fadeIn, fadeOut, out: _o, duration: _d, struck: _s, sound: _q, color: _c, box, ...all } = t.json, rest = Object.fromEntries(Object.entries(all).filter(([k]) => !HEARD.includes(k))), fade = (s: unknown) => typeof s === "number" && s > 0 ? { type: "fade", duration: min(10, s) } : undefined
    return { ...t, kind: "layer", track, lead: 0, index: -1, json: { type: t.rate || t.json.freeze ? "video" : "image", ...rest, box: box ?? "full", ...(fade(fadeIn) ? { enter: fade(fadeIn) } : {}), ...(fade(fadeOut) ? { exit: fade(fadeOut) } : {}) } }
  }
  return { ...t, track }
}
/** The sound of a clip as a sound of its own. */
export const loose = (t: Thing): Partial<Thing> => ({ kind: "audio", index: -1, lead: 0, json: { src: text(t.json.sound) || t.src, ...Object.fromEntries(HEARD.flatMap((k) => t.json[k] === undefined ? [] : [[k, t.json[k]]])), voice: true }, src: text(t.json.sound) || t.src })
/** Settings that are about the sound of something. */
const HEARD: ReadonlyArray<string> = ["volume", "pan", "levels", "pitch", "denoise", "fadeIn", "fadeOut", "fadeInCurve", "fadeOutCurve"]

/** Copies of things, or the things themselves, `by` frames later. Pictures go `up` tracks higher, and sounds as many further down. Nothing when one can't lie there. */
export const carried = (mine: ReadonlyArray<Thing>, by: number, up: number, o: { readonly copy?: boolean; /** Sounds don't change tracks along with pictures, or the other way round. */ readonly only?: "video" | "audio" | undefined } = {}): Thing[] | undefined => {
  const n = ++fresh, pictures = new Set(mine.filter(video).map((t) => t.own)), news: Thing[] = []
  for (const t of mine) {
    const p = place(t.track), rises = o.only === undefined || (o.only === "video") === video(t) ? up : 0; let track = video(t) ? `V${p + rises}` : p + rises <= 0 && (t.kind === "sound" && pictures.has(t.own) || t.track === "clips") ? "clips" : `A${max(1, p + rises)}`
    if (video(t) && p + rises < 1) return undefined
    // The sound of a clip that goes elsewhere needs a track of its own.
    if (track === "clips" && (!pictures.has(t.own) && by || !mine.some((x) => x.own === t.own && video(x) && place(x.track) + (o.only === "audio" ? 0 : up) === 1))) track = "A1"
    const x = onto({ ...t, start: t.start + by, picked: true, ...(o.copy ? { key: `${t.key}/${n}`, own: `${t.own}/${n}`, group: `${t.group}/${n}`, index: -1, link: t.link && `${t.link}/${n}`, ...(t.kind === "clip" && !mine.some((y) => y.kind === "sound" && y.own === t.own) ? { json: { ...t.json, volume: 0 } } : {}) } : {}) }, track); if (!x) return undefined
    const lead = t.lead && x.kind === t.kind && mine.some((q) => q.track === t.track && q.kind === t.kind && end(q) === t.start) ? t.lead : 0
    if (x.kind !== t.kind && !x.link && mine.some((y) => y.own === t.own && y.key !== t.key)) { news.push({ ...x, link: `${word(t.src)}/${n}${t.own}`, lead: 0, open: false }); continue }
    news.push(!by && !o.copy && x.track === t.track ? x : { ...x, lead, open: false })
  }
  // A clip that comes down to the main track takes its sound with it, when nothing else was done to that.
  for (const [i, p] of news.entries()) {
    if (p.kind !== "clip" || !p.link || mine[i]!.kind === "clip") continue; const twins = news.filter((x) => x.link === p.link), k = news.findIndex((x) => x.link === p.link && x.kind === "audio" && x.src === p.src && x.start === p.start && x.len === p.len && x.rate === p.rate && near(x.from, p.from, 1e-3) && x.off === p.off && plain(x.json, p.json))
    if (k < 0 || twins.length !== 2) continue; const s = news[k]!, { volume: _v, link: _l, ...json } = p.json; news[i] = { ...p, link: "", json }; news[k] = { ...s, kind: "sound", track: "clips", own: p.own, group: p.group, link: "", index: p.index, json: s.json.volume === undefined ? json : { ...json, volume: s.json.volume } }
  }
  return news
}
/** Whether a sound was only ever the sound of a clip with these settings. */
const plain = (j: Json, clip: Json) => Object.keys(j).every((k) => PLAIN.has(k) || HEARD.includes(k) && k !== "levels" && j[k] === clip[k])
const PLAIN = new Set(["id", "src", "volume", "track", "link", "in", "start", "end", "clip", "voice", "speed", "off"])
/** Moves things over time and between tracks, and covers what's there. */
export const move = (c: Cut, keys: Keys, by: number, up: number, o: { readonly copy?: boolean; readonly only?: "video" | "audio" | undefined; /** Swaps places instead of covering what's there. */ readonly shuffle?: Follows | undefined; /** Then only between two others, and never into the middle of one. */ readonly whole?: boolean | undefined } = {}): Thing[] | undefined => {
  const mine = c.things.filter((t) => keys.has(t.key)); if (!mine.length) return undefined; const d = max(by, -min(...mine.map((t) => t.start))), news = carried(mine, d, up, o); if (!news) return undefined
  const rest = unpicked(o.copy ? c.things : c.things.filter((t) => !keys.has(t.key)))
  if (!o.shuffle) return lay(rest, news, c.fps)
  // Out of the row first, then in between again.
  const a = min(...mine.map((t) => t.start)), b = max(...mine.map(end)), to = a + d, closed = closing(rest, a, b, new Set(mine.map((t) => t.track)), o.shuffle), row = new Set(mine.map((t) => t.track)), ends = [0, ...closed.filter((t) => row.has(t.track)).flatMap((t) => [t.start, end(t)])], at = o.whole ? ends.reduce((p, q) => Math.abs(q - to) < Math.abs(p - to) ? q : p) : to > a ? min(to, max(a, ...closed.map(end))) : to
  return insert({ ...c, things: closed }, news.map((t) => ({ ...t, start: t.start - to + at })), at, o.shuffle)
}

/** Puts things in at a frame. What stands there is cut, and everything after it makes room. Things on other tracks that began before stay. */
export const insert = (c: Cut, news: ReadonlyArray<Thing>, at: number, follows: Follows): Thing[] => {
  if (!news.length) return [...c.things]; const on = new Set(news.map((t) => t.track)); if (on.has("V1")) on.add("clips"); const long = max(...news.map(end)) - at
  return [...push(across(unpicked(c.things), at, c.fps, (t) => on.has(t.track)), at, long, on, follows), ...news]
}
export const overwrite = (c: Cut, news: ReadonlyArray<Thing>): Thing[] => lay(unpicked(c.things), news, c.fps)
/** Takes a stretch out and puts something of another length there. */
export const exchange = (c: Cut, news: ReadonlyArray<Thing>, a: number, b: number, follows: Follows): Thing[] => {
  const on = new Set(news.map((t) => t.track)); if (on.has("V1")) on.add("clips"); let all: Thing[] = unpicked(c.things); for (const t of on) all = clear(all, t, a, b, c.fps)
  return [...push(all, b, max(...news.map(end)) - b, on, follows), ...news]
}

/** Things that begin where another one on the same track ends. */
export const after = (c: Cut, t: Thing) => c.things.find((x) => x.track === t.track && x.start === end(t))
export const before = (c: Cut, t: Thing) => c.things.find((x) => x.track === t.track && end(x) === t.start)

export type How = "resize" | "ripple"
/** Moves ends of things by `d` frames, as far as all of them can go. Both sides of one cut roll. Otherwise `resize` leaves gaps or covers the neighbour, and
 *  `ripple` moves everything after it along. Gives the frames it went, too. */
export const trim = (c: Cut, edges: ReadonlyArray<Edge>, d: number, how: How, follows: Follows): { readonly things: Thing[]; readonly by: number } => {
  const by = new Map(c.things.map((t) => [t.key, t])), all = edges.flatMap((e) => { const t = by.get(e.key); return t ? [{ t, side: e.side }] : [] }); if (!all.length) return { things: [...c.things], by: 0 }
  const at = (e: { t: Thing; side: Side }) => e.side === "in" ? e.t.start : end(e.t), has = new Set(all.map((e) => `${e.t.track} ${at(e)} ${e.side}`)), rolls = (e: { t: Thing; side: Side }) => has.has(`${e.t.track} ${at(e)} ${e.side === "in" ? "out" : "in"}`)
  let lo = -Infinity, hi = Infinity
  for (const e of all) {
    // An edge that ripples from the start of a thing gets shorter when it goes on, like one that's pulled.
    const [a, b] = room(e.t, e.side, c.fps); lo = max(lo, a); hi = min(hi, b); if (e.side === "in" && (how === "resize" || rolls(e))) lo = max(lo, -e.t.start)
  }
  const by_ = max(lo, min(hi, d)) + 0; if (!by_) return { things: [...c.things], by: 0 }
  const rolling = all.filter(rolls), single = all.filter((e) => !rolls(e)); let things: Thing[] = [...c.things]
  const swap = (x: Thing) => { things = things.map((t) => t.key === x.key ? x : t) }
  for (const e of rolling) { const t = things.find((x) => x.key === e.t.key)!; swap(e.side === "in" ? head(t, by_, c.fps) : tail(t, by_, c.fps)) }
  if (how === "resize") for (const e of single) { const t = things.find((x) => x.key === e.t.key)!, x = e.side === "in" ? head(t, by_, c.fps) : tail(t, by_, c.fps), rest = things.filter((q) => q.key !== t.key); things = [...(e.side === "in" ? clear(rest, t.track, x.start, t.start, c.fps) : clear(rest, t.track, end(t), end(x), c.fps)), x] }
  else if (single.length) {
    // The lowest track with an edge says how far the rest moves. Later cuts first, so frames before them stay true.
    const points = [...new Set(single.map(at))].sort((a, b) => b - a)
    for (const p of points) {
      const here = single.filter((e) => at(e) === p), own = new Set(here.map((e) => e.t.track)), long = here[0]!.side === "in" ? -by_ : by_
      for (const e of here) { const t = things.find((x) => x.key === e.t.key)!; swap(e.side === "in" ? { ...head(t, by_, c.fps), start: t.start } : tail(t, by_, c.fps)) }
      const keys = new Set(here.filter((e) => e.side === "in").map((e) => e.t.key)), from = here[0]!.side === "in" ? p + 1 : p
      things = push(things, from, long, own, follows, keys)
    }
  }
  return { things: spanning(c.things, things, new Set(all.map((e) => e.t.key)), c.fps), by: by_ }
}
/** Shows another part of the file in the same place. Keys go along with the pictures they were set on. */
export const slip = (c: Cut, keys: Keys, d: number): { readonly things: Thing[]; readonly by: number } => {
  let lo = -Infinity, hi = Infinity; const mine = c.things.filter((t) => keys.has(t.key) && t.rate); if (!mine.length) return { things: [...c.things], by: 0 }
  for (const t of mine) { lo = max(lo, -floor((t.from - t.lead / c.fps * t.rate) / t.rate * c.fps + 1e-3)); hi = min(hi, floor((t.long - t.to) / t.rate * c.fps + 1e-3)) }
  const by = max(lo, min(hi, d)) + 0, set = new Set(mine.map((t) => t.key)); return { by, things: spanning(c.things, c.things.map((t) => set.has(t.key) ? { ...t, from: t.from + by / c.fps * t.rate, to: t.to + by / c.fps * t.rate, zero: t.zero + by / c.fps } : t), set, c.fps) }
}
/** Moves things along while their neighbours give way on one side and fill in on the other. */
export const slide = (c: Cut, keys: Keys, d: number): { readonly things: Thing[]; readonly by: number } => {
  const mine = c.things.filter((t) => keys.has(t.key)); if (!mine.length) return { things: [...c.things], by: 0 }
  const outs = new Set<string>(), ins = new Set<string>(); let lo = -min(...mine.map((t) => t.start)), hi = Infinity
  for (const t of mine) {
    const a = before(c, t), b = after(c, t), [prev, next] = [c.things.filter((x) => x.track === t.track && end(x) <= t.start && !keys.has(x.key)).map(end), c.things.filter((x) => x.track === t.track && x.start >= end(t) && !keys.has(x.key)).map((x) => x.start)]
    if (a && !keys.has(a.key)) { outs.add(a.key); const [x, y] = room(a, "out", c.fps); lo = max(lo, x); hi = min(hi, y) } else if (!a) lo = max(lo, max(0, ...prev) - t.start)
    if (b && !keys.has(b.key)) { ins.add(b.key); const [x, y] = room(b, "in", c.fps); lo = max(lo, x); hi = min(hi, y) } else if (!b && next.length) hi = min(hi, min(...next) - end(t))
  }
  const by = max(lo, min(hi, d)) + 0
  return { by, things: by ? spanning(c.things, c.things.map((t) => keys.has(t.key) ? { ...t, start: t.start + by } : ((x) => ins.has(t.key) ? head(x, by, c.fps) : x)(outs.has(t.key) ? tail(t, by, c.fps) : t)), new Set([...outs, ...ins]), c.fps) : [...c.things] }
}
/** Another speed, or another length, for whole things. Those side by side stay so. Without `follows` a longer one covers what's after it, and a shorter one leaves a gap. */
const resized = (c: Cut, news: ReadonlyMap<string, Thing>, follows: Follows | undefined): Thing[] => {
  const chains: Array<{ from: number; old: number; now: number; track: string; things: Thing[] }> = []
  for (const t of c.things.filter((t) => news.has(t.key)).sort((a, b) => a.start - b.start)) {
    const n = news.get(t.key)!; let k = chains.find((x) => x.track === t.track && x.old === t.start); if (!k) chains.push(k = { from: t.start, old: t.start, now: t.start, track: t.track, things: [] })
    k.things.push({ ...n, start: k.now }); k.now += n.len; k.old = end(t)
  }
  const rest = c.things.filter((t) => !news.has(t.key)); if (!follows) return lay(rest, chains.flatMap((k) => k.things), c.fps)
  // The picture says how far the rest moves. A sound that goes along with it, also when it ends a little earlier or later, doesn't move the rest again.
  const ends: Array<{ from: number; at: number; by: number; tracks: Set<string>; mine: Set<string> }> = []
  for (const k of [...chains].sort((a, b) => Number(b.track[0] === "V") - Number(a.track[0] === "V"))) { let e = ends.find((x) => x.from < k.old && k.from < x.at); if (!e) ends.push(e = { from: k.from, at: k.old, by: k.now - k.old, tracks: new Set<string>(), mine: new Set<string>() }); e.tracks.add(k.track); for (const t of k.things) e.mine.add(t.key) }
  let all = [...rest, ...chains.flatMap((k) => k.things)]
  for (const e of ends.sort((a, b) => b.at - a.at)) all = push(all, e.at, e.by, e.tracks, follows, e.mine)
  return all
}
const frames = (t: Pick<Thing, "from" | "to" | "rate">, fps: number) => max(1, floor((t.to - t.from) / t.rate * fps + 0.5))
export const speed = (c: Cut, keys: Keys, rate: number, follows: Follows | undefined): Thing[] => {
  // Keys keep to the pictures they were set on.
  const known = new Map<Json, Json>(), spun = (t: Thing) => { let j = known.get(t.json); if (!j) known.set(t.json, j = keyed(t.json, (x) => tidy(x * t.rate / rate))); return j }
  return resized(c, new Map(c.things.filter((t) => keys.has(t.key) && t.rate).map((t) => { const x = { ...t, rate, lead: min(t.lead, max(0, floor(t.from / rate * c.fps + 1e-3))), zero: t.zero * t.rate / rate, json: spun(t) }; return [t.key, { ...x, len: frames(x, c.fps), open: false }] })), follows)
}
export const lasting = (c: Cut, keys: Keys, len: number, follows: Follows | undefined): Thing[] => spanning(c.things, resized(c, new Map(c.things.filter((t) => keys.has(t.key)).map((t) => { const d = max(1 - t.len, min(room(t, "out", c.fps)[1], len - t.len)); return [t.key, tail(t, d, c.fps)] })), follows), keys, c.fps)
/** The picture at a frame, for as long as the thing was. Its sound goes. */
export const freeze = (c: Cut, keys: Keys, at: number): Thing[] => {
  const mine = c.things.filter((t) => keys.has(t.key) && video(t) && t.rate), own = new Set(mine.map((t) => t.own)), set = new Set(mine.map((t) => t.key))
  return c.things.filter((t) => t.kind !== "sound" || !own.has(t.own)).map((t) => { if (!set.has(t.key)) return t; const from = t.from + max(0, min(t.len - 1, at - t.start)) / c.fps * t.rate, { speed: _s, out: _o, struck: _k, volume: _v, sound: _w, ...rest } = t.json; return { ...t, from, to: from, rate: 0, long: Infinity, group: `${t.group}/${++fresh}`, json: { ...rest, freeze: true, ...(t.kind === "clip" ? { duration: 1 } : {}) } } })
}
const alike = (j: Json) => { const { id: _i, start: _s, end: _e, clip: _c, track: _t, enter: _n, exit: _x, in: _f, link: _l, duration: _d, transition: _r, fadeIn: _a, fadeOut: _b, fadeInCurve: _g, fadeOutCurve: _h, ...rest } = j; return JSON.stringify(keyed(rest, () => 0)) }
/** Whether two things are one that was cut: the file goes on from one to the next. */
export const through = (a: Thing, b: Thing, fps: number) => a.track === b.track && end(a) === b.start && a.kind === b.kind && a.src === b.src && a.rate === b.rate && a.off === b.off && !b.lead && (a.rate ? near(a.to, b.from, 0.4 / fps) : near(a.from, b.from) && (a.json.type === "html" ? near(numb(b.json.in, 0), numb(a.json.in, 0) + a.zero + a.len / fps, 0.4 / fps) : true) && alike(a.json) === alike(a.json.type === "html" ? keyed(b.json, (k) => tidy(k + a.zero + a.len / fps)) : b.json))
export const join = (c: Cut, pairs: ReadonlyArray<readonly [string, string]>): Thing[] => {
  let all: Thing[] = [...c.things]
  for (const [p, q] of pairs) { const a = all.find((t) => t.key === p), b = all.find((t) => t.key === q); if (a && b && through(a, b, c.fps)) { const { fadeOut, fadeOutCurve, exit } = b.json, x = { ...a, len: a.len + b.len, to: b.to, open: b.open, json: { ...a.json, ...(fadeOut ? { fadeOut } : {}), ...(fadeOutCurve ? { fadeOutCurve } : {}), ...(exit ? { exit } : {}) } }; all = all.filter((t) => t.key !== q).map((t) => t.key === p ? x : t.group === b.group ? { ...t, group: a.group } : t) } }
  return all
}
export const changed = (c: Cut, keys: Keys, f: (t: Thing) => Partial<Thing>): Thing[] => c.things.map((t) => keys.has(t.key) ? { ...t, ...f(t) } : t)
/** Everything that belongs to these, by a link or as a clip's own sound. */
export const linked = (c: Cut, keys: Iterable<string>): Set<string> => {
  const o = new Set(keys), own = new Set<string>(), link = new Set<string>(); for (const t of c.things) if (o.has(t.key)) { own.add(t.own); if (t.link) link.add(t.link) }
  for (const t of c.things) if (own.has(t.own) || t.link && link.has(t.link)) o.add(t.key); return o
}

// ---- writing it back

/** The locked track that something would change on, if there is one. */
export const onLocked = (c: Cut, now: ReadonlyArray<Thing>, locked: (track: string) => boolean): string | undefined => {
  const by = new Map(now.map((t) => [t.key, t])), was = new Map(c.things.map((t) => [t.key, t])); for (const t of c.things) if (locked(t.track) && !same(t, by.get(t.key))) return t.track
  return now.find((t) => locked(t.track) && was.get(t.key)?.track !== t.track)?.track
}
/** Changes the times of all keys in some settings, wherever they are. */
export const keyed = (j: Json, f: (t: number) => number): Json => {
  const go = (x: unknown): unknown => Array.isArray(x) ? x.length && x.every((k) => typeof k === "object" && k !== null && typeof (k as Json).t === "number") ? x.map((k) => ({ ...(k as Json), t: f((k as Json).t as number) })) : x : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y)])) : x
  return Object.fromEntries(Object.entries(j).map(([k, y]) => [k, k === "struck" ? y : go(y)]))
}
const put = (j: Json, more: Record<string, unknown>): Json => { const o: Record<string, unknown> = { ...j }; for (const [k, v] of Object.entries(more)) if (v === undefined) delete o[k]; else o[k] = v; return o }
const word = (s: string) => s.replace(/^.*[\\/]/, "").replace(/\.\w+$/, "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").replace(/[^a-z0-9_-]/g, (x) => x.codePointAt(0)! >= 128 ? x : "") || "clip"

/** A clip as it will be written. */
interface Written { json: Json; readonly start: number; readonly lead: number; readonly end: number; readonly things: ReadonlyArray<Thing> }
const same = (a: Thing, b: Thing | undefined) => !!b && a.kind === b.kind && a.start === b.start && a.len === b.len && near(a.from, b.from) && near(a.to, b.to) && a.rate === b.rate && a.lead === b.lead && a.track === b.track && a.off === b.off && a.link === b.link && a.json === b.json && a.group === b.group && a.open === b.open

/** Sounds cross only where one still ends as the other begins. Where they no longer do, the fades that made them cross go too. */
const crossing = (c: Cut, now: ReadonlyArray<Thing>): ReadonlyArray<Thing> => {
  const old = c.things.filter((t) => t.kind === "audio" && t.lead), ends = new Map<string, Thing>(); if (!old.length && !now.some((t) => t.lead)) return now
  for (const t of now) ends.set(`${t.track} ${end(t)}`, t); const ends_ = (t: Thing) => ends.get(`${t.track} ${t.start}`), of = (k: string, was: string) => k === was || k.startsWith(`${was}/`), less = (t: Thing, lead: number, side: "fadeIn" | "fadeOut"): Thing => near(numb(t.json[side], 0), lead / c.fps, 1.5 / c.fps) ? { ...t, json: put(t.json, { [side]: undefined, [`${side}Curve`]: undefined }) } : t
  let all = now.map((t) => { const p = t.lead ? ends_(t) : undefined, lead = p ? min(t.lead, p.len + p.lead - 1) : 0; return lead === t.lead ? t : { ...t, lead } })
  for (const q of old) { const p = before(c, q), n = all.find((t) => t.key === q.key); if (n?.lead) continue; all = all.map((t) => t.key === q.key ? less(t, q.lead, "fadeIn") : p && of(t.key, p.key) && t.track === p.track ? less(t, q.lead, "fadeOut") : t) }
  return all
}

/** Two things that ran into each other on a track, such as when a cut closed up before one of them, don't stay there: the later one in the list goes to the next
 *  track with room. Those that lay over each other before are left alone. `total` is where things end that end with the video. */
const beside = (c: Cut, now: ReadonlyArray<Thing>, total: number): ReadonlyArray<Thing> => {
  const was = new Map(c.things.map((t) => [t.key, t])), rows = new Map<string, Thing[]>(), stop = (t: Thing) => t.open ? max(total, end(t)) : end(t), meet = (a: Thing, b: Thing) => a.start < stop(b) && b.start < stop(a)
  const before_ = (a: Thing, b: Thing) => { const p = was.get(a.key), q = was.get(b.key); return !!p && !!q && p.track === q.track && meet(p, q) }, order = [...now].sort((a, b) => (a.index < 0 ? 1e9 : a.index) - (b.index < 0 ? 1e9 : b.index) || a.start - b.start), to = new Map<Thing, string>()
  for (const t of order) { if (!t.track) continue; const p = t.lead ? now.find((x) => x.track === t.track && end(x) === t.start) : undefined; let k = place((p && to.get(p)) ?? t.track); const l = t.track[0]!; while (rows.get(`${l}${k}`)?.some((x) => meet(x, t) && !before_(x, t))) k++; const row = rows.get(`${l}${k}`); if (row) row.push(t); else rows.set(`${l}${k}`, [t]); if (`${l}${k}` !== t.track) to.set(t, `${l}${k}`) }
  return to.size ? now.map((t) => to.has(t) ? { ...t, track: to.get(t)! } : t) : now
}

/** What has to be done to the file to make `now` out of `c`. `all` writes every list, for a change that takes the place of another. */
export const steps = (c: Cut, now: ReadonlyArray<Thing>, all: ReadonlySet<string> = new Set()): ReadonlyArray<Step> => {
  const fps = c.fps, was = new Map(c.things.map((t) => [t.key, t])), doc = c.view.doc, ids = new Set([...doc.clips, ...doc.layers ?? [], ...doc.audio ?? []].map((j) => text(j.id)).filter(Boolean)), used = new Set<string>()
  const name = (wish: string) => { let n = wish, i = 2; while (ids.has(n) || used.has(n)) n = `${wish}-${i++}`; used.add(n); return n }
  const keep = (id: string, wish: string) => { if (id && !used.has(id)) { used.add(id); return id } return name(id || wish) }
  const S = (f: number) => tidy(f / fps), links = new Map<string, string>()
  /** Links that were made for a copy get a name that a file can have. */
  const taken = new Set(c.things.map((t) => t.link)), linkOf = (s: string) => { if (!s) return undefined; if (!s.includes("/")) return s; let n = links.get(s); if (!n) { let i = 2; const a = s.split("/")[0]!; n = a; while (taken.has(n)) n = `${a}-${i++}`; taken.add(n); links.set(s, n) } return n }

  // Sounds first: which go with their clip, and which are on their own.
  const clips = now.filter((t) => t.kind === "clip").sort((a, b) => a.start - b.start), pictures = new Map(clips.map((t) => [t.own, t])), with_ = new Map<string, Thing>(), alone: Thing[] = [], tie = new Map<string, string>()
  const fits = (p: Thing, s: Thing) => p.start === s.start && p.len === s.len && near(p.from, s.from, 1e-4) && p.rate === s.rate && p.off === s.off
  for (const t of now) {
    if (!heard(t)) continue; const p = pictures.get(t.own)
    if (t.kind === "sound") { if (p && fits(p, t)) { with_.set(p.own, t); continue } let link = t.link; const pic = p ?? now.find((x) => x.own === t.own && video(x)); if (pic && !link) { link = pic.link || `${word(pic.json.id ? text(pic.json.id) : pic.src)}/${pic.key}`; tie.set(pic.key, link) } alone.push({ ...t, ...loose(t), track: t.track === "clips" ? "" : t.track, link: link || "" }); continue }
    // A sound that came back to its clip, and nothing else was done to it.
    const back = t.link && !same(t, was.get(t.key)) || t.link && clips.some((x) => x.link === t.link && !was.has(x.key)) ? clips.find((x) => x.link === t.link && x.src === t.src && x.json.volume === 0 && fits(x, t) && !with_.has(x.own)) : undefined
    if (back && plain(t.json, back.json) && now.filter((x) => x.link === t.link).length === 2) { with_.set(back.own, { ...t, kind: "sound" }); tie.set(back.key, "") } else alone.push(t)
  }

  // The clips in a row.
  const row: Written[] = [], groups = new Set<string>(); let at = 0, last = 0, part: Thing[] = []
  const byIndex = new Map<number, Thing[]>(), rings = new Set(c.things.filter((t) => t.kind === "sound").map((t) => t.index)), later = new Map(clips.map((t) => [t.group, t.start])); for (const t of c.things) if (t.kind === "clip") byIndex.set(t.index, [...byIndex.get(t.index) ?? [], t])
  const flush = () => {
    const a = part[0], z = part[part.length - 1]; if (!a || !z) return; const orig = byIndex.get(a.index) ?? [], sound = with_.get(a.own), tied = tie.get(a.key), again = groups.has(a.group); groups.add(a.group)
    const quiet = a.rate > 0 && a.json.volume !== 0 && !sound && rings.has(a.index), own = a.zero - a.lead / fps
  const plain = a.index >= 0 && part.length === orig.length && part.every((t) => { const o = was.get(t.key); return !!o && same({ ...t, start: o.start }, o) }) && !quiet && tied === undefined && (!sound || sound.json === a.json)
    if (plain && !used.has(text(a.json.id))) { if (a.json.id) used.add(text(a.json.id)); row.push({ json: a.json, start: a.start - a.lead, lead: a.lead, end: end(z), things: part }); part = []; return }
    const first = orig[0], final = orig[orig.length - 1], j = a.json, more: Record<string, unknown> = { id: keep(a.key.includes("/") && a.index < 0 && !j.id ? "" : text(j.id), word(a.src || "card")), off: a.off || undefined, link: linkOf(tied ?? a.link) }
    if (a.rate) {
      more.in = first && a.key === first.key && near(a.from, first.from) && a.lead === first.lead && (!a.lead || a.rate === first.rate) ? j.in : tidy(max(0, a.from - a.lead / fps * a.rate)); more.out = final && z.key === final.key && near(z.to, final.to) ? j.out : tidy(min(z.to, z.long)); more.speed = a.rate === 1 ? undefined : tidy(a.rate)
      // Every piece has to come out as many frames long as it's meant to be, also where rounding could go either way.
      const ends = part.map((t, i) => { const from = i ? tidy(t.from) : numb(more.in, 0), n = t.len + (i ? 0 : a.lead), to = i === part.length - 1 ? numb(more.out, t.to) : tidy(t.to); return floor((to - from) / t.rate * fps + 0.5) === n ? to : tidy(min(t.long, from + n * t.rate / fps)) }), last = ends[ends.length - 1]!
      if (last !== numb(more.out, z.to)) more.out = last
      const struck: Array<readonly [number, number]> = []; for (let i = 1; i < part.length; i++) if (part[i]!.from > part[i - 1]!.to + 1e-6) struck.push([ends[i - 1]!, tidy(part[i]!.from)]); more.struck = struck.length ? struck : undefined; more.duration = undefined; more.freeze = undefined
    } else { more.duration = S(a.len + a.lead); if (j.freeze) more.in = tidy(a.from) }
    if (a.lead && !again) { const t = j.transition; if (!first || a.lead !== first.lead) more.transition = typeof t === "object" && t ? { ...t, duration: S(a.lead) } : { type: t ?? "fade", duration: S(a.lead) } } else more.transition = undefined
    if (again) more.fadeIn = undefined; if (later.get(a.group)! > z.start) more.fadeOut = undefined
    if (sound && sound.json !== a.json) more.volume = sound.json.volume; else if (quiet) more.volume = 0
    let done = near(own, 0) ? put(j, more) : keyed(put(j, more), (t) => tidy(t - own)); const long = min((part.reduce((n, t) => n + t.len, 0) + a.lead) / fps, a.rate ? (z.to - a.from) / a.rate + a.lead / fps : Infinity) - 1e-3, [x, y] = [numb(done.fadeIn, 0), numb(done.fadeOut, 0)]
    if (x + y > long) done = put(done, { fadeIn: x ? tidy(x / (x + y) * long) : undefined, fadeOut: y ? tidy(y / (x + y) * long) : undefined })
    row.push({ json: done, start: a.start - a.lead, lead: a.lead, end: end(z), things: part }); part = []
  }
  const gap = (n: number) => { row.push({ json: { duration: S(n) }, start: at, lead: 0, end: at + n, things: [] }) }
  for (const t of clips) {
    const p = part[part.length - 1]
    if (p && (t.start !== end(p) || t.group !== p.group || t.lead || t.rate !== p.rate || !t.rate || t.from < p.to - 1e-6 || t.json !== p.json || t.off !== p.off || t.link !== p.link || with_.has(t.own) !== with_.has(p.own) || with_.get(t.own)?.json !== with_.get(p.own)?.json || tie.get(t.key) !== tie.get(p.key))) flush()
    // Two things can't stand in one place on the main track. Whoever calls this lays them side by side.
    const lead = t.start > at ? 0 : min(t.lead, last); if (t.start > at) { flush(); gap(t.start - at) }
    part.push(lead === t.lead ? t : { ...t, lead }); at = end(t); last = t.len
  }
  flush()
  const total = max(1, at, ...now.filter((t) => t.kind !== "clip").map((t) => t.open ? t.start + 1 : end(t))); if (total > at) gap(total - at); at = total

  // Where a frame is on the clock of a clip, and the other way round, as the core counts it.
  const from = (w: Written, p: Thing) => { const a = w.things[0]!; return w.things.length > 1 ? (p.from - a.from) / a.rate + a.lead / fps : p.lead / fps }
  const clock = (w: Written, f: number) => { let z = w.things[w.things.length - 1]!; for (const p of w.things) if (f < end(p)) { z = p; break } return from(w, z) + (f - z.start) / fps }
  const byId = new Map(row.flatMap((w) => w.json.id && w.things.length ? [[text(w.json.id), w] as const] : []))
  const whereIs = (j: Json, k: "start" | "end"): number | undefined => {
    const s = j[k]; if (typeof s !== "number") return k === "start" ? j.clip ? byId.get(text(j.clip))?.start : 0 : undefined; if (!j.clip) return floor(s * fps + 0.5)
    const w = byId.get(text(j.clip)); if (!w) return undefined; const n = w.things.length; if (n < 2 || s <= 0) return floor((w.start / fps + s) * fps + 0.5)
    for (const p of w.things) { const a = from(w, p) - p.lead / fps; if (s < a) return p.start; if (s < a + (p.len + p.lead) / fps) return floor(p.start - p.lead + (s - a) * fps + 0.5) }
    const z = w.things[n - 1]!; return floor(end(z) + max(0, s - from(w, z) - z.len / fps) * fps + 0.5)
  }
  const under = (f: number) => row.find((w) => w.json.id && w.things.length && f >= w.start + w.lead && f < w.end)

  const list = (kind: "layer" | "audio", mine: ReadonlyArray<Thing>, old: ReadonlyArray<Json>): ReadonlyArray<Json> => {
    // What was taken off its length by the video's end, or isn't on at all, stays as it's written.
    const there = new Set(c.things.filter((t) => t.kind === kind).map((t) => t.index)), items: Array<{ json: Json; t: Thing | undefined; index: number }> = []
    old.forEach((json, index) => { if (!there.has(index)) items.push({ json, t: undefined, index }) }); for (const x of items) if (x.json.id) used.add(text(x.json.id))
    for (const t of [...mine].sort((a, b) => (a.index < 0 ? 1e9 : a.index) - (b.index < 0 ? 1e9 : b.index) || a.start - b.start)) {
      const o = was.get(t.key), j = t.json, tied = tie.get(t.key), st = t.start - t.lead, moved = !o || !same({ ...t, start: o.start, track: o.track }, o) || tied !== undefined, lasts = t.long === Infinity || !t.rate ? Infinity : t.start + floor((t.long - t.from) / t.rate * fps + 0.5), s = whereIs(j, "start"), e = whereIs(j, "end") ?? (t.open ? end(t) : min(lasts, j.clip ? byId.get(text(j.clip))?.end ?? -1 : at))
      if (!moved && o && t.index >= 0 && !used.has(text(j.id)) && s === st && min(e, at) === min(end(t), at)) { if (j.id) used.add(text(j.id)); items.push({ json: j, t, index: t.index }); continue }
      const w = t.open || kind === "layer" && j.type === "captions" ? undefined : under(st), more: Record<string, unknown> = { id: j.id || t.index < 0 ? keep(text(j.id), word(t.src || text(j.type) || "sound")) : undefined, off: t.off || undefined, link: linkOf(tied ?? t.link), clip: w ? w.json.id : undefined }
      const a = w ? tidy(clock(w, st)) : S(st), z = w ? tidy(clock(w, end(t) - 1) + 1 / fps) : S(end(t)); more.start = a || w || j.start !== undefined ? a : undefined
      more.end = t.open || j.end === undefined && !w && lasts === end(t) ? undefined : z
      if (t.long !== Infinity || t.rate || j.freeze) { more.in = o && o.kind === t.kind && near(o.from, t.from) && o.lead === t.lead && (!t.lead || o.rate === t.rate) ? j.in : tidy(max(0, t.from - t.lead / fps * t.rate)) || undefined; more.speed = t.rate && t.rate !== 1 ? tidy(t.rate) : undefined }
      // A page that began later in its time already goes on doing so when its start is moved. Others play from their start, wherever that is.
      if (j.type === "html" && j.in !== undefined) more.in = tidy(max(0, numb(j.in, 0) + t.zero)) || undefined
      if (kind === "audio" && !t.track) more.track = undefined
      const own = t.zero - t.lead / fps, done = put(j, more), x = near(own, 0) ? done : keyed(done, (k) => tidy(k - own)), [fi, fo] = kind === "audio" ? [numb(x.fadeIn, 0), numb(x.fadeOut, 0)] : [0, 0], long = (t.len + t.lead) / fps
      items.push({ json: fi + fo > long ? put(x, { fadeIn: tidy(fi / (fi + fo) * long), fadeOut: tidy(fo / (fi + fo) * long) }) : x, t, index: t.index })
    }
    // Later ones lie on top, so the order follows the tracks wherever two of them meet.
    if (kind === "layer") {
      const meets = (a: Thing, b: Thing) => a.start < end(b) && b.start < end(a), wrong = () => { for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) { const [a, b] = [items[i]!.t, items[k]!.t]; if (a && b && meets(a, b) && place(a.track) > place(b.track)) return true } return false }
      items.sort((a, b) => (a.index < 0 ? 1e9 : a.index) - (b.index < 0 ? 1e9 : b.index)); if (wrong()) items.sort((a, b) => (a.t ? place(a.t.track) : 0) - (b.t ? place(b.t.track) : 0))
    }
    // Tracks are written where the place in the list doesn't say it already.
    const first = kind === "layer" ? 2 : 1, letter = kind === "layer" ? "V" : "A"
    for (let turn = 0; turn < 3; turn++) {
      const seen = items.filter((x) => x.t), on = spread(seen.map((x) => ({ start: x.t!.start - x.t!.lead, len: x.t!.len + x.t!.lead, track: text(x.json.track) || undefined })), first, kind === "layer"); let good = true
      seen.forEach((x, i) => { const want = x.t!.track; if (want && (turn > 1 || `${letter}${on[i]}` !== want)) { good = false; x.json = put(x.json, { track: want }) } }); if (good) break
    }
    return items.map((x) => x.json)
  }
  const layers = list("layer", beside(c, now.filter((t) => t.kind === "layer"), at), doc.layers ?? []), audio = list("audio", crossing(c, beside(c, alone, at)), doc.audio ?? []), o: Step[] = []
  const differs = (a: ReadonlyArray<Json>, b: ReadonlyArray<Json>) => a.length !== b.length || a.some((x, i) => x !== b[i] && JSON.stringify(x) !== JSON.stringify(b[i]))
  if (differs(row.map((w) => w.json), doc.clips) || all.has("clips")) o.push(step.set("clips", row.map((w) => w.json)))
  if (differs(layers, doc.layers ?? []) || all.has("layers")) o.push(step.set("layers", layers.length || doc.layers ? layers : null)); if (differs(audio, doc.audio ?? []) || all.has("audio")) o.push(step.set("audio", audio.length || doc.audio ? audio : null))
  return o
}

/** Something new from a file, for a track. `len` in frames. */
export const made = (o: { readonly src: string; readonly track: string; readonly start: number; readonly len: number; readonly from: number; readonly rate: number; readonly long: number; readonly own: string; readonly link?: string; readonly json?: Json }, fps: number): Thing => {
  const kind = o.track === "V1" ? "clip" : o.track === "clips" ? "sound" : o.track[0] === "V" ? "layer" : "audio", still = o.rate === 0, base: Json = kind === "layer" ? { type: still ? "image" : "video", src: o.src, box: "full" } : { src: o.src }
  return { key: `${o.own}${kind === "sound" || kind === "audio" ? " ~" : ""}`, kind, track: o.track, start: o.start, len: o.len, src: o.src, from: o.from, to: o.from + o.len / fps * o.rate, rate: o.rate, long: o.long, own: o.own, link: o.link ?? "", off: false, group: o.own, lead: 0, zero: 0, open: false, json: { ...base, ...o.json }, index: -1, picked: true }
}
export const another = () => `new/${++fresh}`

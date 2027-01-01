// The cutting room of an open video: which tool is in the hand, what's picked, In and Out, the tracks, what was copied, and everything that's done with them.
// It does what DaVinci Resolve does, down to where a gap stays. How things are cut is in cut.ts, and what's on the screen in tracks.ts.
import { type Step, step } from "../../../core/core.ts"
import * as C from "./cut.ts"
import type { Cut, Edge, Side, Thing, Track } from "./cut.ts"
import type { Desk, Sel } from "./desk.ts"
import { clamp, loop } from "./feel.ts"
import { crossfade, itemsOf, tableOf } from "./sounding.ts"
import { about, binsOf, usedIn } from "../services/Pool.ts"
import type { Json, View } from "./view.ts"

export type Tool = "select" | "trim" | "blade" | "range"
/** A file on its way into the timeline. `in` and `out` are seconds of the file. Without them it's all of it, and with only an `out` it's laid down backwards from there. */
export interface Bring {
  readonly src: string
  /** Where picture and sound begin and end when they don't together. The edges of both are `in` and `out`, and one that's left out stays away. */
  readonly parts?: Halves | undefined
  readonly in?: number | undefined; readonly out?: number | undefined
  /** Seconds of the file that may be shown at all, as with a subclip. All of it when left out. */
  readonly within?: readonly [number, number] | undefined
  /** The second that the source viewer shows, which `replace` puts under the playhead. */
  readonly at?: number | undefined
  /** How long a picture stays, in seconds. 5 when left out. */
  readonly seconds?: number | undefined
  /** Only its picture, or only its sound. Both when left out. */
  readonly only?: "video" | "audio" | undefined
  /** Settings it comes with. */
  readonly json?: Json | undefined
}
/** The seven ways Resolve edits something into a timeline. */
export type Way = "insert" | "overwrite" | "replace" | "top" | "ripple" | "fill" | "append"
export interface Where { /** Seconds of the video. In, Out and the playhead decide when left out. */ readonly at?: number | undefined; /** Such as V2 and A1. The tracks that are chosen in the track heads when left out. */ readonly video?: string | undefined; readonly audio?: string | undefined; /** Steps of the same change, such as `step.footage` for a new file. */ readonly also?: ReadonlyArray<Step> | undefined; /** Chooses what came in. */ readonly pick?: boolean | undefined }
/** Picture and sound by themselves: where each begins and ends. */
export interface Halves { readonly video?: readonly [number, number] | undefined; readonly audio?: readonly [number, number] | undefined }
export type Half = "video" | "audio"
interface Marked { readonly in?: number | undefined; readonly out?: number | undefined }
const set = (m: Marked) => m.in !== undefined || m.out !== undefined
export interface Marker { readonly t: number; readonly duration?: number; readonly color?: string; readonly name?: string; readonly note?: string }
/** What a small panel at the timeline asks for. */
export type Ask = { readonly what: "speed" | "duration" | "time" | "settings" } | { readonly what: "marker"; readonly index: number } | { readonly what: "flags"; readonly srcs: ReadonlyArray<string> }
export const COLOURS = ["blue", "cyan", "green", "yellow", "red", "pink", "purple", "fuchsia", "rose", "lavender", "sky", "mint", "lemon", "sand", "cocoa", "cream"] as const
/** Speeds that J and L go through. */
const SPEEDS = [1, 2, 4, 8, 16, 32]
const ROLL = 2, none: ReadonlySet<string> = new Set()

/** When the keys of some settings are, in seconds on their clock, wherever they stand in them. */
const keysIn = (x: unknown): ReadonlyArray<number> => Array.isArray(x) ? x.every((k) => typeof (k as Json | null)?.t === "number") ? x.map((k) => (k as { t: number }).t) : x.flatMap(keysIn) : x && typeof x === "object" ? Object.values(x).flatMap(keysIn) : []

export class Cutter {
  /** The timeline with tracks is on the screen. */
  on = false
  tool: Tool = "select"
  /** The Trim tool moves whole clips along between their neighbours, or shows another part of them. */
  slides = true
  snap = true; linking = true; looping = false
  /** J, K and L trim what's picked while it plays. */
  dynamic = false
  picked: ReadonlySet<string> = none
  edges: ReadonlyArray<Edge> = []
  /** An empty stretch that's chosen. */
  gap: { readonly track: string; readonly start: number; readonly end: number } | undefined
  /** A stretch of some sound tracks, taken with the Range tool of the Sound page. */
  range: { readonly tracks: ReadonlyArray<string>; readonly a: number; readonly b: number } | undefined
  /** Frames of the video that are marked, for the picture and for the sound. Mostly both are the same. Out is the last one that counts. */
  private marked: Readonly<Record<Half, Marked>> = { video: {}, audio: {} }
  /** Tracks that the keyboard and rippling leave alone. */
  readonly rests = new Set<string>()
  /** Where files go that are brought in. */
  dest: { video: string; audio: string } = { video: "V1", audio: "clips" }
  ask: Ask | undefined
  /** What's being dragged here from somewhere else on the page. Set it when a drag starts and take it away when it ends. */
  carried: ReadonlyArray<Bring> | undefined
  /** How the timeline looks while something is held. */
  held: ReadonlyArray<Thing> | undefined
  private board: { readonly things: ReadonlyArray<Thing>; readonly long: number } | undefined
  private made: { readonly view: View; readonly files: number; readonly cut: Cut; readonly tracks: ReadonlyArray<Track> } | undefined
  private base: Cut | undefined; private readonly touched = new Set<string>(); private wanted: { things: ReadonlyArray<Thing> } | undefined; /** How long the last change took while something was held, in ms. */
  cost = 0; private took = 0; private timer = 0
  private mine: Sel = null; private files = 0; private readonly offs: Array<() => void> = []

  constructor(private readonly d: Desk) {
    d.backs.add(this.back); this.offs.push(() => void d.backs.delete(this.back)); this.offs.push(d.on((k) => {
      if (k === "files" || k === "open") this.files++
      if (k === "open") { this.held = undefined; this.base = undefined }
      // Something else on the page chose a clip or a layer.
      const name = (s: Sel) => s && "id" in s ? s.id : "", same = d.sel && this.mine && d.sel.kind === this.mine.kind && name(d.sel) === name(this.mine) && this.picked.size > 0
      if (same) this.mine = d.sel
      else if (d.sel !== this.mine) { this.mine = d.sel; const s = d.sel; this.edges = []; this.gap = undefined; this.picked = !s || s.kind === "words" || s.kind === "cut" ? none : new Set(this.cut.things.filter((t) => s.kind === "clip" ? t.index === d.clip(s.id)?.index && (t.kind === "clip" || t.kind === "sound") : s.kind === "music" ? t.kind === "audio" && d.view.sounds[t.index]?.address === (s.id ?? d.view.music?.address) : "id" in s && t.key === s.id).map((t) => t.key)) }
      if (k === "edit" && !this.base) this.check()
    }))
  }
  close() { this.trimming?.off(); for (const f of this.offs) f(); clearTimeout(this.timer) }
  /** Puts back what's held here, also a trim that goes on by itself. */
  private readonly back = () => { const t = this.trimming, any = !!t || !!this.base; this.trimming = undefined; t?.off(); clearTimeout(this.timer); this.base = undefined; this.held = undefined; this.wanted = undefined; return any }
  /** Why steps can't be made that name something on a locked track. Grades can: those belong to the Colour page. Whole lists come from here, and are looked at before. */
  barred(steps: ReadonlyArray<Step>): string | undefined {
    if (!this.tracks.some((t) => t.lock)) return undefined; const v = this.d.view, table = tableOf(this.d), on = (list: string, i: number) => list === "clips" ? "V1" : list === "layers" ? table.layers[i] : table.audio[i]?.on
    const where = (a: string): string | undefined => {
      const m = /^(clips|layers|audio)(?:\[(\d+)\])?(.*)$/.exec(a); if (m) return m[2] === undefined || m[3]!.startsWith(".grade") ? undefined : on(m[1]!, +m[2])
      const id = /^[^.[]+/.exec(a)?.[0] ?? "", rest = a.slice(id.length); if (rest.startsWith(".grade")) return undefined
      for (const [list, all] of [["clips", v.clips], ["layers", v.layers], ["audio", v.sounds]] as const) { const i = all.findIndex((x) => x.json.id === id); if (i >= 0) return on(list, i) } return undefined
    }
    for (const s of steps) {
      const names = s[0] === "set" ? [s[1]!] : s[0] === "rm" ? s.slice(1) : [], t = s[0] === "add" ? (s[1] === "clips" ? "V1" : (JSON.parse(s[2]!) as Json).track as string | undefined) : ["split", "strike", "restore", "move", "trim", "drop", "carry"].includes(s[0]!) ? "V1" : names.map(where).find((t) => t && this.isLocked(t))
      if (t && this.isLocked(t)) return this.shutSays(t)
    } return undefined
  }
  private shutSays(track: string) { return `${track === "clips" ? "V1" : track} is locked` }
  /** Whether what lies there is on a locked track. */
  isShut(list: "clips" | "layers" | "audio", i: number) { const table = tableOf(this.d), t = list === "clips" ? "V1" : list === "layers" ? table.layers[i] : table.audio[i]?.on; return !!t && this.isLocked(t) }
  private refuses(things: ReadonlyArray<Thing>) { const t = this.tracks.some((x) => x.lock) ? C.onLocked(this.cut, things, this.isLocked) : undefined; if (!t) return false; this.d.refused = this.shutSays(t); this.changed(); return true }

  // ---- what there is
  get cut(): Cut { return this.now().cut }
  get tracks() { return this.now().tracks }
  private now() { const v = this.d.view; let m = this.made; if (!m || m.view !== v || m.files !== this.files) { const cut = C.read(v, (s) => this.d.facts.get(s), tableOf(this.d)); this.made = m = { view: v, files: this.files, cut, tracks: C.tracksOf(cut) } } return m }
  /** What to draw: the timeline, or how it will be when what's held is let go. */
  get things(): ReadonlyArray<Thing> { return this.held ?? this.cut.things }
  get fps() { return this.d.view.fps }
  /** The frame under the playhead, and the length of the video. */
  get frame() { return Math.min(Math.floor(this.d.time * this.fps + 1e-3), this.total) }
  get total() { return Math.round(this.d.view.seconds * this.fps) }
  thing(key: string) { return this.cut.things.find((t) => t.key === key) }
  track(id: string): Track | undefined { return this.tracks.find((t) => t.id === id) }
  isLocked = (track: string) => !!this.track(track)?.lock || track === "clips" && !!this.track("V1")?.lock
  /** Whether a track takes part in what the keyboard does and moves along when something before it changes. */
  readonly follows = (track: string) => !this.rests.has(track) && !this.isLocked(track)
  private get chosen() { return this.cut.things.filter((t) => this.picked.has(t.key) && !this.isLocked(t.track)) }
  private keys() { return new Set(this.chosen.map((t) => t.key)) }
  get canPaste() { return !!this.board }

  // ---- choosing
  private together(keys: Iterable<string>, alone = false): Set<string> { return this.linking && !alone ? C.linked(this.cut, keys) : new Set(keys) }
  /** Chooses things. `more` adds them or takes them away again, and `alone` leaves out what's linked to them. */
  pick(keys: Iterable<string>, o: { readonly more?: boolean; readonly alone?: boolean } = {}) {
    const all = this.together(keys, o.alone); let next = all
    if (o.more) { next = new Set(this.picked); const on = [...all].every((k) => next.has(k)); for (const k of all) if (on) next.delete(k); else next.add(k) }
    this.edges = []; this.gap = undefined; this.set(next)
  }
  private set(next: ReadonlySet<string>) {
    this.picked = next; const all = this.cut.things.filter((t) => next.has(t.key)), t = all.find((t) => !C.heard(t)) ?? all[0], v = this.d.view
    // Panels beside the timeline show one thing. With several of a kind that aren't one clip, they show the first.
    const sel: Sel = !t ? null : t.kind === "clip" || t.kind === "sound" ? { kind: "clip", id: v.clips[t.index]!.id } : t.kind === "layer" ? { kind: "layer", id: t.key } : v.sounds[t.index]?.address === v.music?.address ? { kind: "music" } : { kind: "music", id: v.sounds[t.index]!.address }
    this.mine = sel; this.d.select(sel)
  }
  pickEdges(edges: ReadonlyArray<Edge>, o: { readonly more?: boolean; readonly alone?: boolean } = {}) {
    const all = this.linking && !o.alone ? this.withTwins(edges) : [...edges], name = (e: Edge) => `${e.side} ${e.key}`; let next: Edge[] = all
    if (o.more) { const on = new Set(this.edges.map(name)); next = all.every((e) => on.has(name(e))) ? this.edges.filter((e) => !all.some((x) => name(x) === name(e))) : [...this.edges, ...all.filter((e) => !on.has(name(e)))] }
    this.edges = next; this.gap = undefined; this.picked = none; this.mine = null; this.d.select(null)
  }
  /** The same ends of what's linked, where they lie on the same frame. */
  private withTwins(edges: ReadonlyArray<Edge>): Edge[] {
    const at = (t: Thing, s: Side) => s === "in" ? t.start : C.end(t), o = new Map<string, Edge>()
    for (const e of edges) { const t = this.thing(e.key); if (!t) continue; for (const k of C.linked(this.cut, [e.key])) { const x = this.thing(k)!; if (at(x, e.side) === at(t, e.side) && !this.isLocked(x.track)) o.set(`${e.side} ${k}`, { key: k, side: e.side }) } }
    return [...o.values()]
  }
  pickGap(gap: Cutter["gap"]) { this.gap = gap; this.edges = []; this.picked = none; this.mine = null; this.d.select(null) }
  clear() { if (this.trimming) this.d.putBack(); this.edges = []; this.gap = undefined; this.range = undefined; this.set(none) }
  private check() { const has = new Set(this.cut.things.map((t) => t.key)); if ([...this.picked].some((k) => !has.has(k))) this.picked = new Set([...this.picked].filter((k) => has.has(k))); this.edges = this.edges.filter((e) => has.has(e.key)); const g = this.gap; if (g && this.cut.things.some((t) => t.track === g.track && t.start < g.end && C.end(t) > g.start)) this.gap = undefined }
  private changed() { this.d.tell("sel") }
  use(tool: Tool) { this.tool = tool; if (tool !== "range") this.range = undefined; this.changed() }
  pickRange(r: Cutter["range"]) { if (this.picked.size || this.edges.length) this.clear(); this.range = r && r.b > r.a ? r : undefined; this.changed() }
  private readonly ranged = (track: string) => !!this.range?.tracks.includes(track) && !this.isLocked(track)
  /** Everything the range touches loses what's outside of it. */
  trimToRange(): boolean {
    const r = this.range; if (!r) return false; const mine = this.cut.things.filter((t) => this.ranged(t.track) && t.start < r.b && C.end(t) > r.a); let c = this.cut
    for (const t of mine) { if (t.start < r.a) c = { ...c, things: C.trim(c, [{ key: t.key, side: "in" }], r.a - t.start, "resize", this.follows).things }; if (C.end(t) > r.b) c = { ...c, things: C.trim(c, [{ key: t.key, side: "out" }], r.b - C.end(t), "resize", this.follows).things } }
    return mine.length > 0 && this.apply(c.things)
  }
  set_(o: Partial<Pick<Cutter, "snap" | "linking" | "looping" | "slides" | "dynamic" | "ask">>) { Object.assign(this, o); this.changed() }

  // ---- making it so
  /** Names of things change when the timeline does. This finds the ones an edit speaks of again. */
  private again(things: ReadonlyArray<Thing>) { const name = (t: Thing) => `${C.heard(t)} ${t.start} ${t.len} ${t.kind === "sound" && t.json.sound || t.src}`, now = new Map<string, Thing[]>(); for (const t of this.cut.things) { const k = name(t), l = now.get(k); if (l) l.push(t); else now.set(k, [t]) } const o = new Map<string, string>(); for (const t of things) { const l = now.get(name(t)); if (l) o.set(t.key, (l.find((x) => x.track === t.track) ?? l[0]!).key) } return o }
  /** Makes the timeline what `things` say, as one change. What was chosen stays chosen, or `picked` things are. */
  apply(things: ReadonlyArray<Thing> | undefined, o: { readonly at?: number | undefined; readonly also?: ReadonlyArray<Step> | undefined; readonly pick?: boolean | undefined; readonly drop?: boolean | undefined; /** Also what's locked, for a track that goes elsewhere as a whole. */ readonly all?: boolean | undefined } = {}): boolean {
    if (!things || !o.all && this.refuses(things)) return false; const all = [...(o.also ?? []), ...C.steps(this.cut, things)], was = this.picked, edges = this.edges; if (!all.length) return true
    if (!this.d.edit(all, { at: o.at !== undefined ? o.at / this.fps : this.d.time })) return false
    this.after(things, o.pick ? new Set(things.filter((t) => t.picked).map((t) => t.key)) : o.drop ? none : was, o.pick || o.drop ? [] : edges); return true
  }
  private after(things: ReadonlyArray<Thing>, picked: ReadonlySet<string>, edges: ReadonlyArray<Edge>) {
    const names = this.again(things); this.gap = undefined; this.set(new Set([...picked].flatMap((k) => names.get(k) ?? [])))
    this.edges = edges.flatMap((e) => { const key = names.get(e.key); return key ? [{ key, side: e.side }] : [] }); this.changed()
  }
  /** Something is held from here on. `show` says how it looks now, as often as the hand moves, and `drop` lets go. All of it is one change. */
  hold() { this.base = this.cut; this.touched.clear(); this.d.begin(); return this.base }
  show(things: ReadonlyArray<Thing>) {
    if (!this.base || this.tracks.some((t) => t.lock) && C.onLocked(this.base, things, this.isLocked)) return; this.held = things; this.wanted = { things }
    // The film follows with every movement while that's quick. In a long one it waits until the hand rests, because what's drawn here doesn't need it.
    clearTimeout(this.timer); if (this.took < 4 && this.cut.things.length < 400) this.live(); else this.timer = window.setTimeout(() => this.live(), 140)
    this.changed()
  }
  private live() {
    const b = this.base, w = this.wanted; if (!b || !w) return true; this.wanted = undefined; const t0 = performance.now(), all = C.steps(b, w.things, this.touched)
    for (const s of all) this.touched.add(s[1]!); const good = !all.length || this.d.live(all); this.took = performance.now() - t0; this.cost = Math.max(this.cost, this.took); return good
  }
  drop(o: { readonly pick?: boolean; readonly keep?: boolean } = {}) {
    clearTimeout(this.timer); const things = this.held, was = this.picked, edges = this.edges; if (!this.base) return
    this.live(); this.base = undefined; this.held = undefined; this.wanted = undefined; this.d.commit()
    if (things) this.after(things, o.pick ? new Set(things.filter((t) => t.picked).map((t) => t.key)) : was, edges)
  }
  /** Lets go and leaves everything as it was. */
  cancel() { if (!this.base) return; clearTimeout(this.timer); this.base = undefined; this.held = undefined; this.wanted = undefined; this.d.cancel(); this.changed() }

  // ---- bringing files in
  /** Puts files into the timeline, one after the other, the way Resolve does with these seven edits. False when it can't, and `desk.refused` says why. */
  place(files: Bring | ReadonlyArray<Bring>, way: Way = "insert", w: Where = {}): boolean {
    // Picture or sound alone comes in when only one of them is marked, in the file or in the video.
    const one = (b: Bring): Bring => { const only = b.only ?? (b.parts && !b.parts.video || marked_ && !this.stretch("video") ? "audio" : b.parts && !b.parts.audio || marked_ && !this.stretch("audio") ? "video" : undefined); return only === b.only ? b : { ...b, only } }, marked_ = w.at === undefined && way !== "append"
    const all = (Array.isArray(files) ? files as ReadonlyArray<Bring> : [files as Bring]).map(one), fps = this.fps, c = this.cut, refuse = (why: string) => { this.d.refused = why; this.d.tell("sel"); return false }; if (!all.length) return false
    const head = w.at !== undefined ? Math.max(0, Math.round(w.at * fps)) : this.frame, marked = w.at === undefined, [i, o] = marked ? [this.in, this.out] : [undefined, undefined], split = marked && this.parted && way !== "append"
    let video = w.video ?? this.dest.video, audio = w.audio ?? this.dest.audio; const under = (track: string) => c.things.find((t) => t.track === track && head >= t.start && head < C.end(t))
    const known = all.map((b) => ({ b, f: this.d.facts.get(b.src) })), lost = known.find((x) => !x.f); if (lost) return refuse(`${lost.b.src} isn't open yet`)
    const pictures = known.some(({ b, f }) => f!.kind !== "sound" && b.only !== "audio"), sounds = known.some(({ b, f }) => (f!.kind === "sound" || !!f!.sound) && b.only !== "video")
    // The stretch of the timeline that's meant: from In to Out, or what the playhead is on.
    let a = i ?? head, b = o !== undefined ? o + 1 : undefined; const whole = i !== undefined && b !== undefined
    if ((way === "fill" || way === "ripple" || way === "replace") && !whole) {
      const main = pictures ? video : audio === "clips" ? "A1" : audio, t = under(main); if (t) { a = t.start; b = C.end(t) } else {
        const on = c.things.filter((x) => x.track === main), from = Math.max(0, ...on.map(C.end).filter((x) => x <= head)), to = Math.min(this.total, ...on.map((x) => x.start).filter((x) => x > head)); if (to > from && to > head) { a = from; b = to } else if (way !== "replace") return refuse("The playhead isn't on anything there. Put it on a clip or a gap, or set In and Out") }
    }
    const news: Thing[] = []; let t = a, cant = ""
    known.forEach(({ b: x, f }, n) => {
      const still = f!.kind === "picture", long = still ? Infinity : f!.kind === "sound" ? f!.sound?.seconds ?? f!.seconds ?? 0 : f!.seconds ?? 0, low = still ? 0 : x.within?.[0] ?? 0, high = still ? long : Math.min(long, x.within?.[1] ?? long), from0 = Math.max(low, x.in ?? low), to0 = Math.min(x.out ?? high, high); let rate = still ? 0 : 1, from = still ? 0 : from0, len = still ? Math.round((x.seconds ?? 5) * fps) : Math.max(1, Math.floor((to0 - from0) * fps + 0.5))
      if (way === "fill" && b !== undefined && !n) { len = b - a; if (!still) { rate = (to0 - from0) / (len / fps); if (rate < 0.05 || rate > 20) { cant = rate < 1 ? "That's too short to fill the place, even at a twentieth of its speed" : "That's too long to fit there, even 20 times as fast"; return } } }
      else if (way === "replace" && !n) {
        // The frame in the source viewer lies under the playhead, and what the file doesn't have stays away.
        const at = x.at ?? from0; if (b !== undefined) { from = still ? 0 : at - (head - a) / fps; len = b - a } else { a = t = head - Math.round((at - from0) * fps) } if (from < low) { const miss = Math.ceil((low - from) * fps - 1e-6); from += miss / fps; t += miss; len -= miss } if (!still) len = Math.min(len, Math.floor((high - from) * fps + 1e-3))
      } else if ((way === "insert" || way === "overwrite" || way === "top") && !n && all.length === 1) {
        if (whole) { const most = b! - a; if (x.in === undefined && x.out !== undefined && !still) from = Math.max(low, to0 - most / fps); len = still ? most : Math.min(most, Math.floor((Math.max(to0, x.out === undefined ? high : to0) - from) * fps + 0.5)) } else if (b !== undefined && i === undefined) { t = Math.max(0, b - len); a = t }
      }
      // What's split doesn't begin or end on the same frame for picture and sound, and stays as far apart as it was.
      const near = (h: Half): readonly [number, number] => { const p = still ? undefined : x.parts?.[h], m = split ? this.marked[h] : {}, at = (s: number) => t + Math.round((s - from) / rate * fps); return [Math.max(t, p ? at(p[0]) : t, m.in ?? 0), Math.min(t + len, p ? at(p[1]) : Infinity, m.out !== undefined ? m.out + 1 : Infinity)] }
      if (len < 1) return; const own = C.another(), here = news.length, apart = !x.only && near("video").join() !== near("audio").join(), shows = f!.kind !== "sound" && x.only !== "audio", rings = !still && (f!.kind === "sound" || !!f!.sound) && x.only !== "video"
      if (shows) news.push(C.made({ src: x.src, track: video, start: t, len, from, rate, long, own, json: { ...x.json, ...(video === "V1" && !still && f!.sound && !rings ? { volume: 0 } : {}) } }, fps))
      if (rings) { const track = audio === "clips" && (!shows || video !== "V1" || apart) ? "A?" : audio, link = shows && track !== "clips" ? `${x.src.replace(/^.*\//, "").replace(/\.\w+$/, "")}/${own}` : ""; news.push(C.made({ src: x.src, track, start: t, len, from, rate, long: f!.sound?.seconds ?? long, own, link, json: track === "clips" ? {} : shows ? { voice: true } : { ...x.json } }, fps)); if (link) { const p = news.findIndex((k) => k.own === own && !C.heard(k)); if (p >= 0) news[p] = { ...news[p]!, link, json: video === "V1" ? { ...news[p]!.json, volume: 0 } : news[p]!.json } } }
      for (const n of news.splice(here)) { const [a, b] = near(C.heard(n) ? "audio" : "video"); if (b > a) news.push(C.between(n, a, b, fps)) }
      t += len
    })
    if (cant) return refuse(cant); if (!news.length) return refuse("There's nothing in it to bring in"); const start = Math.min(...news.map((n) => n.start)), stop = Math.max(...news.map(C.end))
    const free = (letter: "V" | "A", least: number) => { let k = least; for (const x of c.things) if (x.track[0] === letter && x.start < stop && C.end(x) > start) k = Math.max(k, C.place(x.track) + 1); return `${letter}${k}` }
    const roomy = (letter: "V" | "A", least: number) => { let k = least; while (this.isLocked(`${letter}${k}`) || c.things.some((x) => x.track === `${letter}${k}` && x.start < stop && C.end(x) > start)) k++; return `${letter}${k}` }
    let put = news.map((n) => n.track === "A?" ? { ...n, track: roomy("A", 1) } : n)
    if (way === "top") { if (pictures) video = free("V", 2); if (sounds) audio = roomy("A", 1); put = put.map((n) => { const x = C.heard(n) ? audio : video; return { ...n, track: x, kind: C.heard(n) ? "audio" as const : "layer" as const, link: pictures && sounds ? n.link || `${n.src.replace(/^.*\//, "").replace(/\.\w+$/, "")}/${n.own}` : "", json: C.heard(n) ? { src: n.src, ...(pictures ? { voice: true } : {}) } : { type: n.rate ? "video" : "image", src: n.src, box: "full" } } }) }
    if (way === "append") { const on = new Set(put.map((n) => n.track)), last = Math.max(0, ...c.things.filter((x) => on.has(x.track) && !x.open).map(C.end)), by = last - start; put = put.map((n) => ({ ...n, start: n.start + by })) }
    const shut = put.find((n) => this.isLocked(n.track)); if (shut) return refuse(`${shut.track === "clips" ? "V1" : shut.track} is locked`)
    const next = way === "insert" ? C.insert(c, put, start, this.follows) : way === "ripple" ? C.exchange(c, put, a, b!, this.follows) : C.overwrite(c, put)
    return this.apply(next, { at: Math.max(...put.map(C.end)), also: w.also, pick: w.pick, drop: !w.pick })
  }

  // ---- deleting, copying
  /** Without `ripple` it leaves a gap. */
  remove(ripple: boolean): boolean {
    const g = this.gap, on = this.follows, r = this.range
    if (r && !this.picked.size) { const good = this.apply(C.extract(this.cut, r.a, r.b, this.ranged, ripple)); this.pickRange(undefined); return good }
    if (this.picked.size) return this.apply(C.remove(this.cut, this.keys(), ripple ? on : undefined), { drop: true })
    // A gap can only go by closing it.
    if (g) return this.apply(C.extract(this.cut, g.start, g.end, (t) => t === g.track || g.track === "V1" && t === "clips", true).length ? this.closeGap(g) : undefined, { drop: true })
    if (this.edges.length) return this.join()
    if (!this.marks) return false; if (!this.parted) return this.apply(C.extract(this.cut, ...this.span(), on, ripple), { at: ripple ? this.span()[0] : undefined })
    // Picture and sound each lose their own stretch. What both lose closes, so that they stay together, and where only one loses something a gap stays.
    const own = (["video", "audio"] as const).flatMap((h) => { const r = this.stretch(h); return r ? [{ r, on: (t: string) => on(t) && (t[0] === "V") === (h === "video") }] : [] }); let c = this.cut; for (const { r, on } of own) c = { ...c, things: C.extract(c, ...r, on, false) }
    const a = Math.max(...own.map((x) => x.r[0])), b = Math.min(...own.map((x) => x.r[1])); if (ripple && own.length > 1 && b > a) c = { ...c, things: C.extract(c, a, b, on, true) }
    return this.apply(c.things, { at: ripple && own.length > 1 && b > a ? a : undefined })
  }
  private closeGap(g: NonNullable<Cutter["gap"]>) { const c = this.cut, ghost = C.made({ src: "", track: g.track, start: g.start, len: g.end - g.start, from: 0, rate: 0, long: Infinity, own: C.another() }, c.fps); return C.remove({ ...c, things: [...c.things, ghost] }, new Set([ghost.key]), this.follows) }
  /** From In to Out in frames, or to an end of the video where one is missing. When picture and sound are marked apart, it's from the first to the last of them. */
  span(): [number, number] { return [this.in ?? 0, this.out !== undefined ? this.out + 1 : this.total] }
  /** The marked frames of the picture or of the sound. All of it without marks, and nothing when only the other one is marked. */
  stretch(h: Half): readonly [number, number] | undefined { const m = this.marked[h]; return set(m) || !this.marks ? [m.in ?? 0, m.out !== undefined ? m.out + 1 : this.total] : undefined }
  markOf(h: Half) { return this.marked[h] }
  get marks() { return set(this.marked.video) || set(this.marked.audio) }
  /** Picture and sound are marked apart. */
  get parted() { const { video: v, audio: a } = this.marked; return v.in !== a.in || v.out !== a.out }
  /** The first In and the last Out. One that's missing where something is marked reaches to the end. */
  get in() { const all = [this.marked.video, this.marked.audio].filter(set); return all.length && all.every((m) => m.in !== undefined) ? Math.min(...all.map((m) => m.in!)) : undefined }
  get out() { const all = [this.marked.video, this.marked.audio].filter(set); return all.length && all.every((m) => m.out !== undefined) ? Math.max(...all.map((m) => m.out!)) : undefined }
  copy(cut?: "gap" | "ripple"): boolean {
    let mine: ReadonlyArray<Thing> = this.cut.things.filter((t) => this.picked.has(t.key))
    if (!mine.length && (this.range || this.marks)) {
      const r = this.range, take = ([a, b]: readonly [number, number], on: (t: Thing) => boolean) => C.blade({ ...this.cut, things: C.blade(this.cut, a, on) }, b, on).filter((t) => on(t) && t.start >= a && C.end(t) <= b)
      mine = r ? take([r.a, r.b], (t) => this.ranged(t.track)) : !this.parted ? take(this.span(), (t) => this.follows(t.track)) : (["video", "audio"] as const).flatMap((h) => { const s = this.stretch(h); return s ? take(s, (t) => this.follows(t.track) && C.heard(t) === (h === "audio")) : [] })
    }
    if (!mine.length) return false; const a = Math.min(...mine.map((t) => t.start)); this.board = { things: mine.map((t) => ({ ...t, start: t.start - a })), long: Math.max(...mine.map(C.end)) - a }
    return cut ? this.remove(cut === "ripple") : true
  }
  paste(insert = false): boolean {
    const b = this.board; if (!b) return false; const c = this.cut, at = this.frame, pictures = b.things.filter((t) => !C.heard(t)), some = this.tracks.some((t) => !this.follows(t.id))
    // Back on the tracks they came from, or on the lowest one that takes part when some don't.
    const least = (all: ReadonlyArray<string>) => Math.min(...all.map(C.place)), free = this.tracks.filter((t) => this.follows(t.id)).map((t) => t.id), goal = (letter: "V" | "A") => least(free.filter((t) => letter === "V" ? t[0] === "V" : t === "clips" || t[0] === "A"))
    let up = 0; if (some) { const v = pictures.length > 0, g = goal(v ? "V" : "A"); if (!Number.isFinite(g)) return false; up = g - least((v ? pictures : b.things).map((t) => t.track)) }
    const news = C.carried(b.things, at, up, { copy: true }); if (!news) { this.d.refused = "Titles and cards can't lie there"; this.changed(); return false }
    const shut = news.find((t) => this.isLocked(t.track)); if (shut) { this.d.refused = `${shut.track} is locked`; this.changed(); return false }
    return this.apply(insert ? C.insert(c, news, at, this.follows) : C.overwrite(c, news), { at: at + b.long, pick: true })
  }
  /** Settings that a paste can bring along, without where and when. */
  static readonly PLACING = new Set(["id", "src", "in", "out", "struck", "duration", "start", "end", "clip", "track", "link", "type", "text", "html", "of", "words", "freeze", "transition", "sound", "voice", "loop"])
  get settings(): ReadonlyArray<string> { const o = new Set<string>(); for (const t of this.board?.things ?? []) for (const k of Object.keys(t.json)) if (!Cutter.PLACING.has(k)) o.add(k); return [...o] }
  pasteSettings(names: ReadonlyArray<string>) {
    const from = (t: Thing) => this.board?.things.find((x) => C.heard(x) === C.heard(t)) ?? this.board?.things[0], v = this.d.view, done = new Set<string>(), all: Step[] = []
    for (const t of this.chosen) { const f = from(t), list = t.kind === "clip" || t.kind === "sound" ? "clips" : t.kind === "layer" ? "layers" : "audio", at = `${list}[${t.index}]`; if (!f || done.has(at)) continue; done.add(at); const old = (list === "clips" ? v.clips : list === "layers" ? v.layers : v.sounds)[t.index]!.json, next: Record<string, unknown> = { ...old }; for (const k of names) if (f.json[k] === undefined) delete next[k]; else next[k] = f.json[k]; all.push(step.set(at, next)) }
    return all.length > 0 && this.d.edit(all, { at: this.d.time })
  }

  // ---- cutting
  split(at = this.frame, only?: string) {
    // The blade cuts what's under it and what's linked to that. The key cuts every track that takes part.
    const keys = only ? this.together([only]) : undefined; return this.apply(C.blade(this.cut, at, (t) => !this.isLocked(t.track) && (keys ? keys.has(t.key) : this.follows(t.track) && (!this.picked.size || this.picked.has(t.key)))))
  }
  join(): boolean {
    const c = this.cut, at = new Set(this.edges.map((e) => { const t = this.thing(e.key)!; return `${t.track} ${e.side === "in" ? t.start : C.end(t)}` })), pairs = c.things.flatMap((t) => { const n = C.after(c, t); return n && !this.isLocked(t.track) && (at.size ? at.has(`${t.track} ${n.start}`) : this.picked.has(t.key) && this.picked.has(n.key)) && C.through(t, n, c.fps) ? [[t.key, n.key] as const] : [] })
    return pairs.length > 0 && this.apply(C.join(c, pairs.reverse()), { drop: true })
  }
  /** Turns each of them off, or on again. */
  enable() { const keys = this.keys(); if (!keys.size) { for (const t of this.at()) keys.add(t.key) } return keys.size > 0 && this.apply(C.changed(this.cut, keys, (t) => ({ off: !t.off }))) }
  link() {
    const mine = this.chosen; if (!mine.length) return false; const tied = mine.some((t) => t.kind === "sound" || t.link)
    if (!tied) { if (mine.length < 2) return false; const name = `${(mine.find((t) => t.src)?.src ?? "link").replace(/^.*\//, "").replace(/\.\w+$/, "")}/${C.another()}`; return this.apply(C.changed(this.cut, this.keys(), () => ({ link: name }))) }
    // The sound of a clip becomes one of its own.
    const keys = C.linked(this.cut, mine.map((t) => t.key)), track = (t: Thing) => { let k = 1; while (this.isLocked(`A${k}`) || this.cut.things.some((x) => x.track === `A${k}` && x.start < C.end(t) && C.end(x) > t.start)) k++; return `A${k}` }
    const out = C.changed(this.cut, keys, (t) => t.kind === "sound" ? { ...C.loose(t), track: track(t), own: `${t.own} alone`, link: "" } : { link: "" })
    return this.apply(out)
  }
  freeze() { const keys = this.keys(); if (!keys.size) for (const t of this.at().slice(0, 1)) for (const k of C.linked(this.cut, [t.key])) keys.add(k); return keys.size > 0 && this.apply(C.freeze(this.cut, keys, this.frame)) }
  /** 1 is as it was filmed. The Trim tool moves the rest along, and the other one leaves a gap or covers what's next. */
  speed(rate: number, ripple = this.tool === "trim") { return this.apply(C.speed(this.cut, this.keys(), clamp(rate, 0.05, 20), ripple ? this.follows : undefined)) }
  duration(frames: number, ripple = this.tool === "trim") { return this.apply(C.lasting(this.cut, this.keys(), Math.max(1, frames), ripple ? this.follows : undefined)) }
  /** The clip `key` comes in over the one before it with the transition `how`, `n` frames long. The cut stays where it is, as in Resolve, and so does everything on
   *  other tracks: the transition shows what was filmed before the cut. Where there's less of that, the clip gives its own beginning, and the rest closes up. */
  crossed(c: Cut, key: string, how: Json, n: number): ReadonlyArray<Thing> | undefined {
    const next = c.things.find((x) => x.key === key), prev = next && C.before(c, next); if (!next || next.kind !== "clip" || !prev || prev.kind !== "clip") return undefined
    const far = C.after(c, next), most = Math.min(prev.len, next.len + next.lead - (far?.lead ?? 0) - 1), want = Math.min(n, most); if (want < 2) return undefined
    const spare = -C.room({ ...next, lead: 0 }, "in", c.fps)[0], short = Math.max(0, want - spare), own = c.things.find((x) => x.kind === "sound" && x.own === next.own && x.start === next.start)
    const flat = c.things.map((x) => x.key === key || x === own ? { ...x, lead: 0 } : x), things = short ? C.trim({ ...c, things: flat }, [{ key, side: "in" }, ...(own ? [{ key: own.key, side: "in" as const }] : [])], short, "ripple", this.follows).things : flat, { transition: _t, ...rest } = next.json, json = { ...rest, transition: how }
    // All pieces of a clip have the same settings, and only the first one shows the transition.
    return things.map((x) => x.key === key ? { ...x, lead: want, json } : own && x.key === own.key ? { ...x, lead: want } : x.kind === "clip" && x.group === next.group && x.json === next.json ? { ...x, json } : x)
  }
  /** Puts a transition on a cut, by the piece that comes in. `seconds` is a second when left out. */
  cross(key: string, how: Json, seconds = 1): boolean { if (this.isLocked("V1")) { this.d.refused = "V1 is locked"; this.changed(); return false } const r = this.crossed(this.cut, key, how, Math.round(seconds * this.fps)); return !!r && this.apply(r) }
  /** Lets one thing go over into the next, or in and out where it stands alone. A second long, or as much as there's room for. */
  transition(only?: "video" | "audio", how: Json = { type: "fade" }): boolean {
    const c = this.cut, fps = c.fps, long = Math.round(fps), at = this.edges.length ? this.edges : this.picked.size ? this.chosen.flatMap((t) => [{ key: t.key, side: "in" as const }, { key: t.key, side: "out" as const }]) : this.nearest()?.edges ?? []; let things: ReadonlyArray<Thing> = c.things, any = false
    // Two sounds cross as they do on the Sound page: each goes on under the other as far as its file has more.
    const heard = at.flatMap((e) => { const t = this.thing(e.key); return t?.kind === "audio" && !this.isLocked(t.track) ? [{ t, f: e.side === "in" ? t.start - t.lead : C.end(t) }] : [] })
    if (heard.length && only !== "video" && at.every((e) => this.thing(e.key)?.kind === "audio")) { const done = new Set<string>(), items = itemsOf(this.d), all = heard.flatMap(({ t, f }) => { const at = `${t.track} ${f}`; if (done.has(at)) return []; done.add(at); return crossfade(this.d, f / fps, items.find((i) => i.kind === "audio" && i.index === t.index)) }); return all.length > 0 && this.d.edit(all, { at: this.d.time }) }
    const seen = new Set<string>(), fade = { type: "fade", duration: 1 }
    for (const e of at) {
      const t = things.find((x) => x.key === e.key); if (!t || this.isLocked(t.track) || only && (only === "video") === C.heard(t)) continue; const here = { ...c, things }, next = e.side === "in" ? t : C.after(here, t), prev = e.side === "in" ? C.before(here, t) : t
      if (t.kind === "clip" && next && prev) { if (seen.has(next.key)) continue; seen.add(next.key); const r = this.crossed(here, next.key, how, long); if (r) { things = r; any = true } }
      else if (t.kind !== "sound") { const k = t.kind === "layer" ? e.side === "in" ? "enter" : "exit" : e.side === "in" ? "fadeIn" : "fadeOut", v = t.kind === "layer" ? { ...fade, duration: Math.min(1, t.len / fps / 2) } : Math.min(1, t.len / fps / 2); things = things.map((x) => x.key === t.key ? { ...x, json: { ...x.json, [k]: v } } : x); any = true }
    }
    return any && this.apply(things)
  }
  /** Ties a control to a change that's worked out from how things were when it was taken in hand. One drag is one change. */
  hand<A>(f: (base: Cut, v: A) => ReadonlyArray<Thing> | undefined): { readonly live: (v: A) => void; readonly done: () => void } {
    return { live: (v) => { const r = f(this.base ?? this.hold(), v); if (r) this.show(r) }, done: () => { if (this.base) this.drop() } }
  }

  // ---- things that aren't files: titles and adjustment clips
  /** The track where something new has room from one frame to another: the one that's wished for when it's free, or else the lowest one above everything there. Never
   *  a locked track, and never a hidden one, where nobody would see it. */
  roomFor(a: number, b: number, wish?: string): string {
    const on = (track: string) => this.cut.things.filter((t) => t.track === track && t.start < b && C.end(t) > a), good = (track: string) => { const t = this.track(track); return !t?.lock && !t?.hide && !on(track).length }; if (wish && C.place(wish) > 1 && good(wish)) return wish
    let k = Math.max(2, wish ? C.place(wish) + 1 : 2); for (const t of this.cut.things) if (!wish && t.kind === "layer" && t.start < b && C.end(t) > a) k = Math.max(k, C.place(t.track) + 1); while (!good(`V${k}`)) k++; return `V${k}`
  }
  /** The `track` for a new layer or sound that's made with `step.add`, such as by `Studio.add`, between two seconds of the video: the lowest one that's free and not
   *  locked. Nothing while no track is locked, because then the file doesn't have to say, and everything finds its place by itself. */
  freeTrack(list: "layers" | "audio", start: number, end = this.d.view.seconds): string | undefined {
    if (!this.tracks.some((t) => t.lock)) return undefined; const a = Math.floor(start * this.fps + 1e-3), b = Math.max(a + 1, Math.ceil(end * this.fps - 1e-3)); if (list === "layers") return this.roomFor(a, b)
    for (let n = 1; ; n++) if (!this.isLocked(`A${n}`) && !this.cut.things.some((t) => t.track === `A${n}` && t.start < b && C.end(t) > a)) return `A${n}`
  }
  /** Puts a layer into the timeline and chooses it. `track` is where it was dropped. False when it can't be, and `desk.refused` says why. */
  put(json: Json, at: number, seconds: number, track?: string): boolean {
    const total = this.total, start = Math.min(Math.max(0, Math.floor(at * this.fps + 1e-3)), Math.max(0, total - Math.ceil(this.fps / 2))), len = Math.max(1, Math.min(total - start, Math.round(seconds * this.fps))), to = this.roomFor(start, start + len, track), thing = C.made({ src: "", track: to, start, len, from: 0, rate: 0, long: Infinity, own: C.another(), json }, this.fps)
    return this.apply([...this.cut.things.map((t) => t.picked ? { ...t, picked: false } : t), { ...thing, json }], { pick: true })
  }

  // ---- trimming with the keys
  /** Moves the ends that are chosen, or whole things, by some frames. */
  nudge(d: number): boolean { const r = this.nudged(this.cut, d); return !!r && this.apply(r) }
  nudged(c: Cut, d: number): ReadonlyArray<Thing> | undefined {
    if (this.edges.length) return C.trim(c, this.edges.filter((e) => !this.isLocked(this.thing(e.key)?.track ?? "")), d, this.tool === "trim" ? "ripple" : "resize", this.follows).things
    const keys = this.keys(); if (!keys.size) return undefined
    return this.tool === "trim" ? (this.slides ? C.slide(c, keys, d) : C.slip(c, keys, d)).things : this.dynamic && !this.slides ? C.slip(c, keys, d).things : C.move(c, keys, d, 0)
  }
  slipSound(d: number) { const keys = new Set(this.chosen.filter(C.heard).map((t) => t.key)); return keys.size > 0 && this.apply(C.slip(this.cut, keys, d).things) }
  /** Moves chosen ends to the playhead. A chosen clip shows the frame under the playhead first. */
  extend(): boolean {
    const at = this.frame, c = this.cut
    if (this.edges.length) { let things: ReadonlyArray<Thing> = c.things; const by = new Map<number, Edge[]>(); for (const e of this.edges) { const t = this.thing(e.key)!; if (this.isLocked(t.track)) continue; const f = e.side === "in" ? t.start : C.end(t), l = by.get(f); if (l) l.push(e); else by.set(f, [e]) } for (const [f, l] of by) things = C.trim({ ...c, things }, l, at - f, this.tool === "trim" ? "ripple" : "resize", this.follows).things; return this.apply(things) }
    const t = this.chosen.find((t) => at >= t.start && at < C.end(t)); return !!t && this.apply(C.slip(c, this.keys(), at - t.start).things)
  }
  /** Trims everything under the playhead up to it. */
  trimHere(side: Side, how: C.How = this.tool === "trim" ? "ripple" : "resize"): boolean {
    const at = this.frame, mine = this.cut.things.filter((t) => this.follows(t.track) && at > t.start && at < C.end(t) && (!t.open || t.kind !== "layer")); if (!mine.length) return false; let c = this.cut
    if (how === "resize") { for (const t of mine) c = { ...c, things: C.trim(c, [{ key: t.key, side }], side === "in" ? at - t.start : at - C.end(t), how, this.follows).things }; return this.apply(c.things) }
    // The lowest picture says how far the rest moves. The others only get shorter.
    const main = [...mine].sort((a, b) => Number(C.heard(a)) - Number(C.heard(b)) || C.place(a.track) - C.place(b.track))[0]!, twins = this.withTwins([{ key: main.key, side }]).filter((e) => mine.some((t) => t.key === e.key)), has = new Set(twins.map((e) => e.key))
    for (const t of mine) if (!has.has(t.key)) c = { ...c, things: C.trim(c, [{ key: t.key, side }], side === "in" ? at - t.start : at - C.end(t), "resize", this.follows).things }
    return this.apply(C.trim(c, twins, side === "in" ? at - main.start : at - C.end(main), "ripple", this.follows).things, { at: side === "in" ? main.start : at })
  }

  // ---- finding things from the keys
  /** What's under the playhead, the lowest video track first, on tracks that take part. */
  at(f = this.frame) { return this.cut.things.filter((t) => this.follows(t.track) && f >= t.start && f < C.end(t)).sort((a, b) => Number(C.heard(a)) - Number(C.heard(b)) || C.place(a.track) - C.place(b.track)) }
  /** All frames where something begins or ends, in order. */
  private cuts() { const o = new Set<number>([0, this.total]); for (const t of this.cut.things) if (this.follows(t.track)) { o.add(t.start); o.add(C.end(t)) } return [...o].sort((a, b) => a - b) }
  private edgesAt(f: number, kind?: "video" | "audio"): Edge[] {
    const all = this.cut.things.filter((t) => this.follows(t.track) && (t.start === f || C.end(t) === f) && (!kind || (kind === "audio") === C.heard(t))).sort((a, b) => Number(C.heard(a)) - Number(C.heard(b)) || C.place(a.track) - C.place(b.track)), track = all[0]?.track
    return all.filter((t) => t.track === track).flatMap((t) => [...(C.end(t) === f ? [{ key: t.key, side: "out" as const }] : []), ...(t.start === f ? [{ key: t.key, side: "in" as const }] : [])])
  }
  private nearest(kind?: "video" | "audio") { const at = this.frame, f = this.cuts().filter((x) => this.edgesAt(x, kind).length).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0]; return f === undefined ? undefined : { f, edges: this.edgesAt(f, kind) } }
  go(f: number) { this.d.seek(f / this.fps) }
  pickEdit(kind?: "video" | "audio") { const n = this.nearest(kind); if (!n) return false; this.go(n.f); this.pickEdges(n.edges, { alone: !!kind }); return true }
  /** One edit back or on. What's chosen goes along. */
  step(to: -1 | 1) {
    const at = this.frame, all = this.cuts(), f = to < 0 ? all.filter((x) => x < at).pop() : all.find((x) => x > at); if (f === undefined) return false; const clip = this.picked.size > 0; this.go(f)
    if (clip) { const t = this.at(f)[0]; if (t) this.pick([t.key]) } else { const e = this.edgesAt(f); if (e.length) this.pickEdges(e) }
    return true
  }
  /** The end before the cut, the start after it, or both. */
  side() {
    const all = this.edges; if (!all.length) return false; const both = new Map<string, Edge[]>()
    for (const e of all) { const t = this.thing(e.key); if (!t) continue; const f = e.side === "in" ? t.start : C.end(t); both.set(`${t.track} ${f}`, this.cut.things.filter((x) => x.track === t.track).flatMap((x) => [...(C.end(x) === f ? [{ key: x.key, side: "out" as const }] : []), ...(x.start === f ? [{ key: x.key, side: "in" as const }] : [])])) }
    const full = [...both.values()].flat(), outs = full.filter((e) => e.side === "out"), ins = full.filter((e) => e.side === "in"), has = (s: Side) => all.some((e) => e.side === s)
    this.edges = has("in") && has("out") ? outs.length ? outs : ins : has("out") && ins.length ? ins : full; this.changed(); return true
  }
  /** Picture and sound, only the picture, or only the sound. */
  kind() {
    const keys = this.edges.length ? this.edges.map((e) => e.key) : [...this.picked]; if (!keys.length) return false; const all = [...C.linked(this.cut, keys)].map((k) => this.thing(k)!), now = keys.map((k) => this.thing(k)!), v = now.some((t) => !C.heard(t)), a = now.some(C.heard), want = v && a ? (t: Thing) => !C.heard(t) : v ? C.heard : () => true, next = all.filter(want); if (!next.length) return true
    if (this.edges.length) { const side = new Set(this.edges.map((e) => `${e.side} ${e.side === "in" ? this.thing(e.key)!.start : C.end(this.thing(e.key)!)}`)); this.edges = next.flatMap((t) => (["in", "out"] as const).flatMap((s) => side.has(`${s} ${s === "in" ? t.start : C.end(t)}`) ? [{ key: t.key, side: s }] : [])); this.changed() } else this.set(new Set(next.map((t) => t.key)))
    return true
  }
  pickHere(all = false) { const t = this.at(); if (!t.length) return false; this.pick(all ? t.map((x) => x.key) : [t[0]!.key]); return true }
  /** Everything from the playhead on, or up to it. */
  pickFrom(to: -1 | 1, all: boolean) { const at = this.frame, main = this.chosen[0]?.track ?? this.at()[0]?.track ?? "V1", mine = this.cut.things.filter((t) => this.follows(t.track) && (all || t.track === main) && (to > 0 ? C.end(t) > at : t.start <= at)); if (!mine.length) return false; this.pick(mine.map((t) => t.key)); return true }
  pickAll() { this.pick(this.cut.things.filter((t) => !this.isLocked(t.track)).map((t) => t.key), { alone: true }); return true }
  /** Goes from one chosen thing to the one beside, above or below it. */
  walk(to: "left" | "right" | "up" | "down") {
    const t = this.chosen.find((t) => !C.heard(t)) ?? this.chosen[0]; if (!t) return this.pickHere(); const all = this.cut.things, mid = t.start + t.len / 2, rows = this.tracks.map((x) => x.id)
    if (to === "left" || to === "right") { const on = all.filter((x) => x.track === t.track).sort((a, b) => a.start - b.start), n = on[on.indexOf(t) + (to === "left" ? -1 : 1)]; if (n) this.pick([n.key]); return true }
    for (let i = rows.indexOf(t.track) + (to === "up" ? -1 : 1); i >= 0 && i < rows.length; i += to === "up" ? -1 : 1) { const n = all.filter((x) => x.track === rows[i] && x.own !== t.own && x.start < C.end(t) && C.end(x) > t.start).sort((a, b) => Math.abs(a.start + a.len / 2 - mid) - Math.abs(b.start + b.len / 2 - mid))[0]; if (n) { this.pick([n.key]); break } }
    return true
  }
  /** A track higher or lower. Nothing changes when something can't lie there. */
  lift(up: 1 | -1) { const keys = this.keys(); if (!keys.size) return false; const things = this.cut.things.filter((t) => keys.has(t.key)), only = things.every(C.heard) ? "audio" as const : undefined; return this.apply(C.move(this.cut, keys, 0, only ? -up : up), { pick: true }) }
  gapFrom(to: -1 | 1) {
    const at = this.frame, gaps: number[] = []
    for (const id of new Set(this.cut.things.map((t) => t.track))) { if (!this.follows(id)) continue; const on = this.cut.things.filter((t) => t.track === id).sort((a, b) => a.start - b.start); let e = 0; for (const t of on) { if (t.start > e) gaps.push(e); e = Math.max(e, C.end(t)) } if (id === "V1" && e < this.total) gaps.push(e) }
    const f = to < 0 ? Math.max(...gaps.filter((x) => x < at)) : Math.min(...gaps.filter((x) => x > at)); if (Number.isFinite(f)) this.go(f); return true
  }

  /** To the next key of what's chosen, or of everything on the tracks that take part, whatever it's for: volume, place, zoom, an effect. */
  goKey(to: -1 | 1) {
    const at = this.frame, mine = this.chosen, all = new Set<number>()
    for (const t of mine.length ? mine : this.cut.things.filter((t) => this.follows(t.track))) for (const s of keysIn(t.json)) { const f = Math.round(t.start + (s - t.zero) * this.fps); if (f >= t.start && f <= C.end(t)) all.add(Math.min(f, Math.max(0, this.total - 1))) }
    const f = to < 0 ? Math.max(...[...all].filter((x) => x < at)) : Math.min(...[...all].filter((x) => x > at)); if (Number.isFinite(f)) this.go(f); return true
  }

  // ---- In, Out and markers
  /** Takes In or Out away, or both, for the picture and the sound or for one of them. */
  unmark(side: Side | "both", only?: Half) { return this.set2(side, undefined, only) }
  /** At the playhead, at another frame, or nowhere with null. */
  mark(side: Side, f: number | null = this.frame, only?: Half) { return this.set2(side, f ?? undefined, only) }
  private set2(side: Side | "both", f: number | undefined, only?: Half) {
    const to = f === undefined ? undefined : Math.min(f, Math.max(0, this.total - 1)), next = (m: Marked): Marked => { const o = { in: side === "out" ? m.in : to, out: side === "in" ? m.out : to }; return to === undefined || o.in === undefined || o.out === undefined || o.in <= o.out ? o : side === "in" ? { in: to } : { out: to } }
    this.marked = { video: only === "audio" ? this.marked.video : next(this.marked.video), audio: only === "video" ? this.marked.audio : next(this.marked.audio) }; this.changed(); return true
  }
  markAround(all: ReadonlyArray<Thing>) { if (!all.length) return false; const m = { in: Math.min(...all.map((t) => t.start)), out: Math.max(...all.map(C.end)) - 1 }; this.marked = { video: m, audio: m }; this.changed(); return true }
  /** The colour that G flags with. It's the one that was used last. */
  private colour = "blue"; private flagged: { readonly view: View; readonly all: ReadonlyMap<string, ReadonlyArray<string>> } | undefined
  /** Colours of the flags that a file has. Everything that shows it has the same. */
  flagsOf(src: string): ReadonlyArray<string> { const v = this.d.view; if (this.flagged?.view !== v) this.flagged = { view: v, all: new Map(binsOf(v.doc).flatMap((b) => Object.entries(b.files ?? {}).flatMap(([n, f]) => f.flags?.length ? [[n, f.flags] as const] : []))) }; return this.flagged.all.get(src) ?? [] }
  setFlags(srcs: ReadonlyArray<string>, next: (was: ReadonlyArray<string>) => ReadonlyArray<string>, together?: string) { let bins = binsOf(this.d.view.doc); for (const s of srcs) { const f = next(this.flagsOf(s)); bins = about(bins, s, { flags: f.length ? f : undefined }) } return this.d.edit([step.set("bins", bins)], { at: this.d.time, ...(together ? { together } : {}) }) }
  /** Flags the files of what's chosen, or of what the playhead is on. Once they have it, other colours can be chosen, and it can be taken away. */
  flag(srcs = [...new Set((this.picked.size ? this.cut.things.filter((t) => this.picked.has(t.key)) : this.at().filter((t) => !C.heard(t)).slice(0, 1)).map((t) => t.src).filter(Boolean))]): boolean {
    // The file of a page isn't footage, and has no place in the pool.
    const used = usedIn(this.d.view.doc), pool = binsOf(this.d.view.doc); srcs = srcs.filter((s) => used.has(s) || pool.some((b) => b.files?.[s]))
    if (!srcs.length) return false; if (srcs.every((s) => this.flagsOf(s).includes(this.colour))) { this.set_({ ask: { what: "flags", srcs } }); return true }
    return this.setFlags(srcs, (was) => was.includes(this.colour) ? was : [...was, this.colour])
  }
  flip(srcs: ReadonlyArray<string>, colour: string, together?: string) { const off = srcs.every((s) => this.flagsOf(s).includes(colour)); if (!off) this.colour = colour; return this.setFlags(srcs, (was) => off ? was.filter((c) => c !== colour) : was.includes(colour) ? was : [...was, colour], together) }
  get markers(): ReadonlyArray<Marker> { return (this.d.view.doc.markers ?? []) as unknown as ReadonlyArray<Marker> }
  private markerAt(f = this.frame) { return this.markers.findIndex((m) => { const a = Math.round(m.t * this.fps); return f >= a && f <= a + Math.max(0, Math.round((m.duration ?? 0) * this.fps) - 1) }) }
  private setMarkers(all: ReadonlyArray<Marker>, together?: string) { return this.d.edit([step.set("markers", all.length ? all : null)], { at: this.d.time, ...(together ? { together } : {}) }) }
  /** A second press on the same frame opens it. */
  addMarker(open = false) {
    let i = this.markerAt(); const had = i >= 0, was = this.d.player.on
    // Playing goes on, unless there's something to write.
    if (!had) { const t = this.frame / this.fps, run = this.d.running, all = [...this.markers, { t: Math.round(t * 1e4) / 1e4, color: "blue" }].sort((a, b) => a.t - b.t); if (!this.setMarkers(all)) return false; i = this.markers.findIndex((m) => Math.abs(m.t - t) < 0.5 / this.fps); if (was && run && !open) this.d.roll({ ...run, from: this.d.time }) }
    if (had || open) { if (this.d.player.on) this.d.halt(); this.set_({ ask: { what: "marker", index: i } }) } return true
  }
  editMarker(i = this.markerAt()) { if (i < 0) return false; this.d.halt(); this.set_({ ask: { what: "marker", index: i } }); return true }
  changeMarker(i: number, m: { readonly [K in keyof Marker]?: Marker[K] | undefined }, together?: string) { return this.setMarkers(this.markers.map((x, k) => k === i ? Object.fromEntries(Object.entries({ ...x, ...m }).filter(([, v]) => v !== undefined && v !== "")) as unknown as Marker : x), together) }
  /** Carries a marker along with a hand, which holds the change. */
  carryMarker(i: number, t: number) { if (!this.d.busy) this.d.begin(); this.d.live([step.set("markers", this.markers.map((x, k) => k === i ? { ...x, t } : x))]) }
  removeMarker(i = this.markerAt()) { if (i < 0) return false; this.ask = undefined; return this.setMarkers(this.markers.filter((_, k) => k !== i)) }
  goMarker(to: -1 | 1) { const at = this.frame, all = this.markers.map((m) => Math.round(m.t * this.fps)).sort((a, b) => a - b), f = to < 0 ? all.filter((x) => x < at).pop() : all.find((x) => x > at); if (f !== undefined) this.go(f); return true }

  // ---- playing
  /** J and L: the other direction first plays at normal speed, and the same one goes faster. */
  shuttle(way: -1 | 1, rate?: number) {
    const r = this.d.running, now = r && Math.sign(r.rate) === way ? Math.abs(r.rate) : 0, next = rate ?? (now ? SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(now) + 1)] ?? 1 : 1)
    if (this.dynamic && (this.edges.length || this.picked.size)) return this.live_(way * next)
    this.d.roll({ from: this.d.time >= this.d.view.seconds - 0.02 && way > 0 ? 0 : this.d.time, to: way > 0 ? this.d.view.seconds : 0, rate: way * next, loop: false }); return true
  }
  private trimming: { off: () => void; rate: number } | undefined
  /** Trims while time passes: what's chosen moves as fast as the video would play. */
  live_(rate: number) {
    if (!this.edges.length && !this.picked.size) return false; if (this.trimming) { this.trimming.rate = Math.sign(rate) === Math.sign(this.trimming.rate) ? rate * (Math.abs(this.trimming.rate) >= Math.abs(rate) ? Math.min(32, Math.abs(this.trimming.rate) * 2) / Math.abs(rate) : 1) : rate; return true }
    const base = this.hold(); let gone = 0, shown = 0, last = performance.now(); const t = { rate, off: () => {} }; this.trimming = t
    t.off = loop(() => { const now = performance.now(); gone += (now - last) / 1000 * this.fps * t.rate; last = now; const n = Math.trunc(gone); if (n !== shown) { shown = n; const r = this.nudged(base, n); if (r) { this.show(r); this.sidesOf(r) } } return true }); return true
  }
  /** Stops playing, or trimming while playing. */
  halt() { const t = this.trimming; if (t) { this.trimming = undefined; t.off(); this.drop(); return true } if (!this.d.player.on) return false; this.d.halt(); this.d.let(0); this.changed(); return true }
  around(a: number, b: number, loop = this.looping) { this.d.roll({ from: a / this.fps - ROLL, to: b / this.fps + ROLL, rate: 1, loop }); return true }
  aroundChosen() { const at = this.edges.length ? this.edges.map((e) => { const t = this.thing(e.key)!; return e.side === "in" ? t.start : C.end(t) }) : this.picked.size ? this.cut.things.filter((t) => this.picked.has(t.key)).flatMap((t) => [t.start, C.end(t)]) : [this.frame]; return this.around(Math.min(...at), Math.max(...at)) }
  /** Plays, and starts over from In or from where it began while looping is on. */
  play() { if (this.trimming) return this.halt(); if (this.dynamic && (this.edges.length || this.picked.size) && !this.d.player.on) return this.aroundChosen(); if (this.d.player.on || !this.looping) this.d.play(); else { const [a, b] = this.span(), at = this.frame; this.d.roll({ from: (at >= b - 1 || at < a ? a : at) / this.fps, to: b / this.fps, rate: 1, loop: false }); this.loops(a, b) } return true }
  private loops(a: number, b: number) { const off = this.d.on(() => { if (this.d.player.on) return; off(); if (this.looping && this.d.time >= b / this.fps - 0.03) { this.d.roll({ from: a / this.fps, to: b / this.fps, rate: 1, loop: true }) } }) }

  /** Both sides of what's being trimmed, for the picture. */
  sidesOf(things: ReadonlyArray<Thing>, keys: Iterable<string> = this.edges.length ? this.edges.map((e) => e.key) : this.picked) {
    const by = new Map(things.map((t) => [t.key, t])), mine = [...keys].flatMap((k) => { const t = by.get(k); return t && !C.heard(t) ? [t] : [] }), fps = this.fps; const last = (t: Thing | undefined) => t?.src ? { src: t.src, t: t.rate ? t.to - 0.5 * t.rate / fps : t.from } : null, first = (t: Thing | undefined) => t?.src ? { src: t.src, t: t.from } : null, c = { ...this.cut, things }
    if (!mine.length) return; const e = this.edges.find((e) => by.get(e.key) && !C.heard(by.get(e.key)!))
    if (e) { const t = by.get(e.key)!, other = e.side === "in" ? C.before(c, t) : C.after(c, t); this.d.sides(e.side === "in" ? last(other) : last(t), e.side === "in" ? first(t) : first(other), e.side === "in" ? 1 : 0); return }
    this.d.sides(first(mine[0]), last(mine[mine.length - 1]), 0)
  }

  // ---- tracks
  private setTracks(all: ReadonlyArray<Json>, more: ReadonlyArray<Step> = []) { return this.d.edit([...more, step.set("tracks", all.length ? all : null)], { at: this.d.time }) }
  /** Changes how a whole track is set: its name, `lock`, `hide`, `mute`, `solo`, and what the mixer has. */
  setTrack(ids: string | ReadonlyArray<string>, o: Json, together?: string) {
    const list = [...(this.d.view.doc.tracks ?? [])], own = typeof ids === "string" ? [ids] : ids
    for (const id of own) {
      const i = list.findIndex((t) => t.id === id), next: Record<string, unknown> = { ...(list[i] ?? { id }), ...o }; for (const [k, v] of Object.entries(next)) if (v === undefined || v === false || v === "") delete next[k]
      if (Object.keys(next).length > 1 || this.needs(id)) { if (i < 0) list.push(next); else list[i] = next } else if (i >= 0) list.splice(i, 1)
    }
    return this.d.edit([step.set("tracks", list.length ? list : null)], { at: this.d.time, ...(together ? { together } : {}) })
  }
  /** Whether an empty track is only there because the file names it. */
  private needs(id: string) { const n = C.place(id), l = id[0]!; return id !== "clips" && id !== "V1" && id !== "A1" && !this.cut.things.some((t) => t.track[0] === l && C.place(t.track) >= n) }
  addTrack(letter: "V" | "A") { const n = Math.max(1, ...this.tracks.filter((t) => t.id !== "clips" && t.id[0] === letter).map((t) => C.place(t.id))) + 1; return this.setTracks([...(this.d.view.doc.tracks ?? []), { id: `${letter}${n}` }]) }
  /** Gives the tracks of one kind another order. `order` has their numbers as they are now, the first one becomes the lowest. Those left out go, with all that's on them. */
  private reorder(letter: "V" | "A", order: ReadonlyArray<number>) {
    const first = letter === "V" ? 2 : 1, now = new Map(order.map((n, i) => [`${letter}${n}`, `${letter}${i + first}`])), mine = (id: string) => id !== "clips" && id[0] === letter && C.place(id) >= first
    const things = this.cut.things.filter((t) => !mine(t.track) || now.has(t.track)).map((t) => mine(t.track) ? { ...t, track: now.get(t.track)! } : t), list = (this.d.view.doc.tracks ?? []).filter((t) => !mine(String(t.id)) || now.has(String(t.id))).map((t) => ({ ...t, id: now.get(String(t.id)) ?? t.id }))
    // The highest one keeps its place even when nothing lies on it.
    const top = `${letter}${order.length + first - 1}`; if (order.length && !things.some((t) => t.track === top) && !list.some((t) => t.id === top) && C.place(top) > 1) list.push({ id: top })
    return this.apply(things, { also: [step.set("tracks", list.length ? list : null)], all: true })
  }
  private numbers(letter: "V" | "A") { return this.tracks.filter((t) => t.id !== "clips" && t.id !== "V1" && t.id[0] === letter).map((t) => C.place(t.id)).sort((a, b) => a - b) }
  removeTrack(id: string) { if (id === "V1" || id === "clips") return false; const l = id[0] as "V" | "A"; return this.reorder(l, this.numbers(l).filter((n) => n !== C.place(id))) }
  /** Puts a track in the place of another one. */
  moveTrack(id: string, to: string) { const l = id[0] as "V" | "A"; if (id === to || id === "V1" || to === "V1" || id === "clips" || to === "clips" || to[0] !== l) return false; const all = this.numbers(l), n = C.place(id), i = all.indexOf(C.place(to)); const rest = all.filter((x) => x !== n); rest.splice(i, 0, n); return this.reorder(l, rest) }
  /** Whether a track takes part. `alone` rests all others of its kind. */
  auto(id: string, how: "flip" | "alone" | "all" = "flip") {
    const kin = this.tracks.map((t) => t.id).filter((t) => (t[0] === "V") === (id[0] === "V")), r = this.rests
    if (how === "alone") { const only = kin.every((k) => k === id ? !r.has(k) : r.has(k)); for (const k of kin) if (only || k === id) r.delete(k); else r.add(k) } else if (how === "all") { const any = kin.some((k) => !r.has(k)); for (const k of kin) if (any) r.add(k); else r.delete(k) } else if (r.has(id)) r.delete(id); else r.add(id)
    if (id === "V1" && how === "flip") if (r.has("V1")) r.add("clips"); else r.delete("clips"); this.changed(); return true
  }
  lock(id: string, all = false) { const kin = all ? this.tracks.map((t) => t.id).filter((t) => t !== "clips" && (t[0] === "V") === (id[0] === "V")) : [id === "clips" ? "V1" : id], on = !kin.every((k) => this.isLocked(k)); return this.setTrack(kin, { lock: on || undefined }) }
  aim(id: string) { if (id[0] === "V") this.dest = { ...this.dest, video: id }; else this.dest = { ...this.dest, audio: id }; this.changed(); return true }
}

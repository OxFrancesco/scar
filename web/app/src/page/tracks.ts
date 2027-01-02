// The timeline of the Edit page on wide screens: tracks one above the other, as in DaVinci Resolve. This draws them and turns what the mouse does into cuts.
// What a cut does is in cutter.ts. Things lie on one canvas, and what moves over them, such as the playhead, on another, so playing doesn't draw it all again.
import { isEmpty } from "./view.ts"
import { button, el, icon } from "../pages/kit.ts"
import { type CommandId, KEYS, run, written } from "../pages/commands.ts"
import { ask } from "./asks.ts"
import type { Bring, Cutter } from "./cutter.ts"
import * as C from "./cut.ts"
import type { Edge, Thing, Track } from "./cut.ts"
import type { Desk } from "./desk.ts"
import { buzz, clamp, loop, wake } from "./feel.ts"
import { seen } from "./looking.ts"
import { type Smalls, loud } from "./smalls.ts"
import { type Item, addKey, dbAt, drawLine, drawWave, dropKey, itemsOf, levelAt, lineY, moveKey, onlyOf, pull, tableOf, volume } from "./sounding.ts"
import { box, fitCanvas, ink } from "./timeline.ts"
import { STRIP } from "../../../core/mixer.ts"
import { step } from "../../../core/core.ts"

/** Names of colours for markers, as Resolve has them. They mark what a person means by them, so they're the same in the light and in the dark. */
export const DOTS: Record<string, string> = { blue: "#2f7de1", cyan: "#1fb3c8", green: "#2fa84f", yellow: "#d9b310", red: "#dc3c3c", pink: "#ec7ab8", purple: "#8d54d6", fuchsia: "#c5369e", rose: "#e58fa0", lavender: "#a597e0", sky: "#83bdea", mint: "#6cc9a1", lemon: "#dfd860", sand: "#bfa071", cocoa: "#7d5a44", cream: "#e3d9b8" }
export const HEADS = 208, RULER = 30
const SMALL = 24, TALL = 160, NAME = 16, REACH = 9, FONT = '"Inter Variable", sans-serif', MONO = '"IBM Plex Mono", monospace', usual = (id: string) => id === "V1" ? 62 : id[0] === "V" ? 44 : 42
interface Row { readonly track: Track; readonly y: number; readonly h: number }
type Hit = { readonly k: "ruler" } | { readonly k: "marker"; readonly i: number } | { readonly k: "edge"; readonly edges: ReadonlyArray<Edge>; readonly f: number; readonly t: Thing } | { readonly k: "thing"; readonly t: Thing; readonly low: boolean } | { readonly k: "line"; readonly t: Thing; readonly item: Item; /** Which key, or none for the line between them. */ readonly n: number | undefined } | { readonly k: "gap"; readonly track: string; readonly start: number; readonly end: number } | { readonly k: "none"; readonly track: string | undefined }
const kept = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem("scar heights") ?? "{}") as Record<string, number> } catch { return {} } }

/** Minutes, seconds and frames, as short as they can be. */
export const timecode = (f: number, fps: number, frames = true) => { const s = Math.floor(f / fps), two = (n: number) => String(n).padStart(2, "0"), h = Math.floor(s / 3600); return `${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}${frames ? `:${two(Math.round(f - s * fps))}` : ""}` }
const nameOf = (t: Thing) => { const j = t.json, own = j.type === "captions" ? "Captions" : t.kind === "layer" && !t.src ? (t.name ?? "Title").replace(/\s+/g, " ") : t.src ? t.src.replace(/^.*\//, "").replace(/\.\w+$/, "") : "Colour"; return j.freeze ? `${own}  frozen` : t.rate && t.rate !== 1 ? `${own}  ${Math.round(t.rate * 100)}%` : own }

export class Tracks {
  readonly node = el("div", "cutting"); private readonly heads = el("div", "heads"); private readonly list = el("div", "head-list"); private readonly view = el("div", "lanes"); private readonly base = el("canvas", "timeline"); private readonly over = el("canvas", "timeline over"); private readonly tip = el("div", "tip num")
  private readonly k: Cutter; private pps = 0; private left = 0; private top = 0; private W = 1; private H = 1; private before: { pps: number; left: number } | undefined; private bare = false
  private rows: ReadonlyArray<Row> = []; private tall = 0; private heights = kept(); private dirty = true; private look = ""; private line: number | undefined; private rubber: { x: number; y: number; w: number; h: number } | undefined; private ghost: { track: string; start: number; len: number; insert: boolean } | undefined; private aim: Hit | undefined; private at = { x: -1, y: -1 }
  private readonly offs: Array<() => void> = []; private menu: (() => void) | undefined; private askOff: (() => void) | undefined; private asked = ""; private anchor = ""; private smallTurn = -1; private byTrack = new Map<string, Thing[]>(); private from: ReadonlyArray<Thing> | undefined; private headsKey = ""; private seenAt = -1
  /** How long the last full drawing took, for the tests. */
  spent = 0

  constructor(private readonly d: Desk, private readonly smalls: Smalls, host: HTMLElement) {
    this.k = d.cutter; this.k.on = true; this.bare = isEmpty(d.view); seen.tracks = this; this.base.ariaLabel = "Timeline"; this.view.append(this.base, this.over, this.tip); this.heads.append(this.tools(), this.list); this.node.append(this.heads, this.view, this.higher()); host.append(this.node)
    const size = new ResizeObserver(() => { this.dirty = true; wake() }); size.observe(this.view); this.offs.push(() => size.disconnect())
    this.offs.push(d.on((n) => { this.dirty = true; if (n === "open" || this.bare && !isEmpty(d.view)) { this.pps = 0; this.before = undefined } this.bare = isEmpty(d.view); if (n === "sel" || n === "edit" || n === "open") this.panel(); if (n === "time" || n === "edit" || n === "sel" && !d.player.on) this.reveal() }))
    const held = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") this.ctrl = e.type === "keydown" }; addEventListener("keydown", held, true); addEventListener("keyup", held, true); const lost = () => { this.ctrl = false }; addEventListener("blur", lost); this.offs.push(() => { removeEventListener("keydown", held, true); removeEventListener("keyup", held, true); removeEventListener("blur", lost) })
    this.mouse(); this.offs.push(loop(() => { this.draw(); return false })); this.drawHeads(); this.panel()
  }
  private ctrl = false
  close() { this.d.putBack(); this.dragging = false; this.menu?.(); this.askOff?.(); for (const f of this.offs) f(); this.k.on = false; this.node.remove(); if (seen.tracks === this) delete seen.tracks }

  // ---- where things are
  get fps() { return this.d.view.fps }
  pos(f: number) { return (f / this.fps - this.left) * this.pps }
  private frameAt(x: number) { return (x / this.pps + this.left) * this.fps }
  range(): readonly [number, number] { return [this.left, this.left + this.W / Math.max(0.001, this.pps)] }
  /** What lies under a place on the screen, for something that's dropped there: the moment, the layer or the piece of a clip, and boxes on the screen. What's on a
   *  locked track isn't there for it. `track` is where something new would lie, and `lane` its box there. */
  under(cx: number, cy: number, seconds = 5) {
    const b = this.view.getBoundingClientRect(), x = cx - b.left, y = cy - b.top; if (x < 0 || y < 0 || x > b.width || y > b.height || !this.rows.length) return undefined
    const f = Math.max(0, Math.floor(this.frameAt(x))), t = Math.min(f / this.fps, this.d.view.seconds), row = this.rowAt(y), id = row?.track.id, open = id !== undefined && !this.k.isLocked(id), hit = open ? this.onTrack(id).find((q) => f >= q.start && f < C.end(q)) : undefined, V1 = this.row("V1")
    const at = (from: number, to: number, r: Row | undefined) => { const top = r ? r.y + RULER - this.top : 0, y0 = clamp(top, RULER, b.height), y1 = clamp(top + (r?.h ?? usual("V2")), RULER, b.height), x0 = clamp(this.pos(from * this.fps), 0, b.width), x1 = clamp(this.pos(to * this.fps), 0, b.width); return new DOMRect(b.left + x0, b.top + y0, x1 - x0, y1 - y0) }
    // The sound of a clip stands for the clip.
    const clip = hit && (hit.kind === "clip" || hit.kind === "sound") && !this.k.isLocked("V1") ? this.d.view.pieces.find((p) => hit.key === p.key || hit.key === `${p.key} ~`) : undefined
    const wish = id && id[0] === "V" && id !== "V1" ? id : undefined, track = this.k.roomFor(f, Math.min(this.k.total, f + Math.round(seconds * this.fps)), wish)
    return { t, layer: hit?.kind === "layer" ? { id: hit.key, box: at(hit.start / this.fps, C.end(hit) / this.fps, row) } : undefined, piece: clip, box: (from: number, to: number) => at(from, to, V1), track, lane: (from: number, to: number) => { const r = this.row(track); if (r) return at(from, to, r); const top = this.rows[0]!, y = clamp(top.y + RULER - this.top, RULER, b.height), a = at(from, to, top); return new DOMRect(a.left, b.top + y, a.width, 4) } }
  }
  private row(id: string) { return this.rows.find((r) => r.track.id === id) }
  private rowAt(y: number) { const at = y - RULER + this.top; return this.rows.find((r) => at >= r.y && at < r.y + r.h + 2) }
  /** The track that something held at `y` goes to, also one that isn't there yet above and below all others. A new one that's shown on top moves the rest down, but
   *  only for as long as the hand is at the top. */
  private goal(y: number): string {
    const all = this.k.tracks, first = this.rows[0], extra = first && !all.some((t) => t.id === first.track.id) ? first : undefined, at = y - RULER + this.top, next = (l: "V" | "A") => `${l}${Math.max(1, ...all.filter((t) => t.id !== "clips" && t.id[0] === l).map((t) => C.place(t.id))) + 1}`
    if (at < (extra ? extra.h * 0.4 : 8)) return next("V"); const on = at + (extra ? extra.h + 2 : 0), rows = this.rows.filter((r) => all.some((t) => t.id === r.track.id)), last = rows[rows.length - 1]
    return !last || on >= last.y + last.h + 2 ? next("A") : rows.filter((r) => on >= r.y).pop()?.track.id ?? next("V")
  }
  /** For the tests: where a track lies on the page. */
  places() { const r = this.view.getBoundingClientRect(); return { x: r.left, y: r.top, w: this.W, h: this.H, left: this.left, pps: this.pps, rows: this.rows.map((q) => ({ id: q.track.id, y: r.top + RULER + q.y - this.top, h: q.h })), spent: this.spent, cost: this.k.cost } }
  private lay() {
    let y = 0; const rows: Row[] = [], drawn = this.k.tracks, top = this.ghost ?? this.lifted(); if (top && top.track[0] === "V" && !drawn.some((t) => t.id === top.track)) { rows.push({ track: { id: top.track, name: "", lock: false, hide: false, mute: false, solo: false }, y, h: usual("V2") }); y += usual("V2") + 2 }
    for (const t of drawn) { if (t.id === "clips") y += 6; const h = clamp(this.heights[t.id] ?? usual(t.id), SMALL, TALL); rows.push({ track: t, y, h }); y += h + 2 }
    if (top && top.track[0] === "A" && !drawn.some((t) => t.id === top.track)) { rows.push({ track: { id: top.track, name: "", lock: false, hide: false, mute: false, solo: false }, y, h: usual("A1") }); y += usual("A1") + 2 }
    this.rows = rows; this.tall = y + 8; this.top = clamp(this.top, 0, Math.max(0, this.tall - (this.H - RULER)))
  }
  /** Something held on a track that isn't there yet. */
  private lifted() { return this.k.held?.find((t) => t.picked && !this.k.tracks.some((x) => x.id === t.track)) }
  private limit() { const long = this.d.view.seconds, wide = this.W / this.pps; this.left = clamp(this.left, 0, Math.max(0, long - wide * 0.4)) }
  private fit() { return Math.max(0.5, (this.W - 48) / Math.max(1, this.d.view.seconds)) }
  zoom(by: number, x?: number) { const at = x ?? clamp(this.pos(this.d.time * this.fps), 0, this.W), t = at / this.pps + this.left; this.pps = clamp(this.pps * by, Math.min(0.5, this.fit()), this.fps * 24); this.left = t - (x === undefined && (this.pos(this.d.time * this.fps) < 0 || this.pos(this.d.time * this.fps) > this.W) ? this.W / 2 : at) / this.pps; this.before = undefined; this.limit(); this.dirty = true; wake(); return true }
  /** The whole timeline, and with the next press back to how close it was, at the playhead. */
  whole() { const b = this.before; if (b) { this.before = undefined; this.pps = b.pps; this.left = this.d.time - this.W / 2 / this.pps } else { this.before = { pps: this.pps, left: this.left }; this.pps = this.fit(); this.left = 0 } this.limit(); this.dirty = true; wake(); return true }
  /** Keeps the playhead on the screen. While it plays, the view goes on by a page. */
  private reveal() { const t = this.d.time; if (t === this.seenAt || this.dragging || !this.pps) return; this.seenAt = t; const x = this.pos(t * this.fps); if (x < 0 || x > this.W) { this.left = t - (this.d.player.on ? this.d.player.rate < 0 ? this.W * 0.96 : this.W * 0.04 : this.W / 2) / this.pps; this.limit(); this.dirty = true } }

  // ---- the mouse
  private dragging = false
  private hit(x: number, y: number): Hit {
    if (y < RULER) { const m = this.k.markers, i = m.findIndex((q) => { const a = this.pos(q.t * this.fps); return x >= a - 6 && x <= Math.max(a + 6, this.pos((q.t + (q.duration ?? 0)) * this.fps)) }); return y > 12 && i >= 0 ? { k: "marker", i } : { k: "ruler" } }
    const r = this.rowAt(y); if (!r) return { k: "none", track: undefined }; const id = r.track.id, f = this.frameAt(x), on = this.onTrack(id); let t: Thing | undefined, prev: Thing | undefined, next: Thing | undefined
    for (const q of on) { if (f >= q.start && f < C.end(q)) t = q; else if (C.end(q) <= f) { if (!prev || C.end(q) > C.end(prev)) prev = q } else if (q.start > f && (!next || q.start < next.start)) next = q }
    if (this.k.tool !== "blade") {
      // Around a cut: the end before it, both sides, or the start after it. Beside nothing it's only the one end.
      const near = (q: Thing | undefined, side: "in" | "out") => { if (!q) return Infinity; const e = this.pos(side === "in" ? q.start : C.end(q)); return Math.abs(x - e) }, wide = (q: Thing) => Math.min(REACH, q.len / this.fps * this.pps / 4)
      const a = t && near(t, "in") <= wide(t) ? { q: t, side: "in" as const } : t && near(t, "out") <= wide(t) ? { q: t, side: "out" as const } : near(prev, "out") <= 4 ? { q: prev!, side: "out" as const } : near(next, "in") <= 4 ? { q: next!, side: "in" as const } : undefined
      if (a) { const e = a.side === "in" ? a.q.start : C.end(a.q), mate = on.find((q) => q !== a.q && (a.side === "in" ? C.end(q) === e : q.start === e)), mine: Edge = { key: a.q.key, side: a.side }; return { k: "edge", f: e, t: a.q, edges: mate && Math.abs(x - this.pos(e)) <= 3 ? a.side === "in" ? [{ key: mate.key, side: "out" }, mine] : [mine, { key: mate.key, side: "in" }] : [mine] } }
    }
    // The volume line, with its keys first.
    if (t && this.k.tool === "select" && !this.k.isLocked(id)) {
      const i = this.lineOf(t), top = r.y + RULER - this.top, tall = r.h - NAME, tx = (s: number) => this.pos(s * this.fps)
      if (i && this.lined(r.h)) { for (let n = 0; n < i.levels.length; n++) { const s = i.levels[n]!.t + i.zero; if (s >= i.start - 1e-3 && s <= i.end + 1e-3 && Math.hypot(x - tx(s), y - lineY(i, s, top, tall)) <= 7) return { k: "line", t, item: i, n } } if (Math.abs(y - lineY(i, f / this.fps, top, tall)) <= 3.5) return { k: "line", t, item: i, n: undefined } }
    }
    if (t) return { k: "thing", t, low: y - RULER + this.top > r.y + r.h - NAME - 2 }
    return next ? { k: "gap", track: id, start: prev ? C.end(prev) : 0, end: next.start } : { k: "none", track: id }
  }
  // ---- how loud things are
  private known: { readonly items: ReadonlyArray<Item>; readonly by: ReadonlyMap<string, Item> } | undefined
  /** Whether a track is tall enough for volume lines. */
  private lined(h: number) { return h >= 36 }
  /** The sound of a thing, as the Sound page has it. While something is held it goes where that goes. */
  private lineOf(t: Thing): Item | undefined {
    if (!C.heard(t)) return undefined; const held = this.k.held !== undefined
    if (!held || !this.known) { const items = itemsOf(this.d); if (items !== this.known?.items) { const v = this.d.view; this.known = { items, by: new Map(items.map((i) => [i.kind === "clip" ? `${i.key} ~` : i.kind === "layer" ? v.layers[i.index]!.id : v.sounds[i.index]!.id, i])) } } }
    let key = t.key, i = this.known.by.get(key); while (!i && key.includes("/")) { key = key.slice(0, key.lastIndexOf("/")); i = this.known.by.get(key) } if (!i || !held) return i
    const fps = this.fps; return { ...i, start: (t.start - t.lead) / fps, end: C.end(t) / fps, from: t.from - t.lead / fps * t.rate, rate: t.rate, zero: t.start / fps - t.zero, long: (t.len + t.lead) / fps }
  }
  /** Whether anything on a track is heard, as the mixing desk says it. */
  private rings(id: string) { const table = tableOf(this.d), i = table.strips.indexOf(id); return i < 0 || table.numbers[i * STRIP + 2] !== 0 }
  /** What a hand on the volume line does. The film plays on meanwhile, and one pull is one change. */
  private bend(h: Extract<Hit, { k: "line" }>, dx: number, dy: number, tall: number, fine: boolean, t0: number) {
    const i = h.item, by = -dy * (fine ? 0.2 : 1) * (dbAt(1) - dbAt(0.1)) / 0.9 / tall, all = h.n === undefined ? pull(i, t0, by) : moveKey(i, h.n, i.levels[h.n]!.t + i.zero + dx / this.pps, i.levels[h.n]!.db + by)
    if (!this.d.busy) this.d.begin("sound", onlyOf(i)); this.d.live(all); const now = this.lineOf(this.k.thing(h.t.key) ?? h.t) ?? i, k = h.n === undefined ? undefined : now.levels[h.n], db = k ? k.db : now.levels.length ? levelAt(now, t0) + now.db : now.db
    return db <= -60 ? "Silent" : `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`
  }
  /** Draws a frame to what's close by, and says where, so a line can show it. */
  private snap(points: ReadonlyArray<number>, not: ReadonlySet<string>, head = true): { by: number; at: number } | undefined {
    if (!this.k.snap) return undefined; const reach = 8 / this.pps * this.fps; let best: { by: number; at: number } | undefined, off = reach; const lo = this.left * this.fps - reach, hi = (this.left + this.W / this.pps) * this.fps + reach
    const to = (at: number) => { if (at < lo || at > hi) return; for (const p of points) { const o = Math.abs(at - p); if (o < off) { off = o; best = { by: at - p, at } } } }
    to(0); if (head) to(this.k.frame); if (this.k.marks) for (const h of ["video", "audio"] as const) for (const f of this.k.stretch(h) ?? []) to(f); for (const m of this.k.markers) to(Math.round(m.t * this.fps))
    for (const t of this.k.cut.things) if (!not.has(t.key)) { to(t.start); to(C.end(t)) } return best
  }
  private mouse() {
    const v = this.view, d = this.d, k = this.k; type Mode = "" | "wait" | "seek" | "move" | "trim" | "slip" | "slide" | "box" | "pan" | "marker" | "line"; let mode: Mode = "", hit: Hit = { k: "ruler" }, sx = 0, sy = 0, f0 = 0, left0 = 0, top0 = 0, base: C.Cut | undefined, edges: ReadonlyArray<Edge> = [], picked: ReadonlySet<string> = new Set(), snapped: number | undefined, last: string | undefined, row0 = "", later: (() => void) | undefined, timer = 0, e0: PointerEvent | undefined, was: number | undefined
    const at = (e: MouseEvent) => { const r = v.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }, more = (e: MouseEvent) => e.ctrlKey || e.metaKey
    const say = (x: number, y: number, words: string) => { this.tip.textContent = words; this.tip.style.display = words ? "block" : "none"; if (words) this.tip.style.transform = `translate(${clamp(x + 12, 4, this.W - this.tip.offsetWidth - 4)}px, ${clamp(y - 34, RULER + 2, this.H - 28)}px)` }
    const frames = (n: number) => `${n < 0 ? "−" : "+"}${timecode(Math.abs(n), this.fps)}`
    const seek = (x: number) => { let f = clamp(Math.floor(this.frameAt(x) + 0.5), 0, k.total); const s = this.snap([f], new Set(), false); if (s) f += s.by; if (s && s.at !== was) buzz(3); was = s?.at; this.line = s?.at; d.now = f / this.fps; d.tell("time"); wake() }
    const goOn = (e: PointerEvent) => {
      const p = at(e), dx = p.x - sx + (this.left - left0) * this.pps, dy = p.y - sy; let n = Math.round(dx / this.pps * this.fps)
      if (mode === "seek") return seek(p.x)
      if (mode === "pan") { this.left = left0 - (p.x - sx) / this.pps; this.top = top0 - dy; this.limit(); this.dirty = true; return wake() }
      if (mode === "box") {
        const x = Math.min(sx - (this.left - left0) * this.pps, p.x), y = Math.min(sy, p.y), w = Math.abs(p.x - sx + (this.left - left0) * this.pps), h = Math.abs(p.y - sy); this.rubber = { x, y, w, h }; const a = this.frameAt(x), b = this.frameAt(x + w), rows = new Set(this.rows.filter((r) => { const t = r.y + RULER - this.top; return t < y + h && t + r.h > y }).map((r) => r.track.id)), mine = k.cut.things.filter((t) => rows.has(t.track) && !k.isLocked(t.track))
        if (k.tool === "trim") { const e = mine.flatMap((t): Edge[] => [...(t.start >= a && t.start <= b ? [{ key: t.key, side: "in" as const }] : []), ...(C.end(t) >= a && C.end(t) <= b ? [{ key: t.key, side: "out" as const }] : [])]); k.pickEdges(e) } else k.pick([...(more(e) ? picked : []), ...mine.filter((t) => t.start < b && C.end(t) > a).map((t) => t.key)], { alone: !k.linking })
        this.dirty = true; return wake()
      }
      if (mode === "marker" && hit.k === "marker") { const m = k.markers[hit.i]!, to = clamp(Math.round(m.t * this.fps) + Math.round((p.x - sx) / this.pps * this.fps), 0, k.total - 1), s = this.snap([to], new Set()); this.line = s?.at; const t = Math.round((to + (s?.by ?? 0)) / this.fps * 1e4) / 1e4; if (t !== m.t) { k.carryMarker(hit.i, t); sx = p.x } return }
      if (mode === "line" && hit.k === "line") { const r = this.row(hit.t.track); if (r) say(p.x, p.y, this.bend(hit, p.x - sx, dy, r.h - NAME, e.shiftKey, this.frameAt(sx) / this.fps)); this.dirty = true; return wake() }
      if (!base) return; const mine = base.things.filter((t) => k.picked.has(t.key) && !k.isLocked(t.track)), keys = new Set(mine.map((t) => t.key))
      if (mode === "trim" && hit.k === "edge") {
        const s = this.snap([hit.f + n], new Set(edges.map((q) => q.key))); if (s) n += s.by; const r = C.trim(base, edges, n, k.tool === "trim" ? "ripple" : "resize", k.follows); this.line = s && r.by === n ? s.at : undefined; if (this.line !== snapped && this.line !== undefined) buzz(4); snapped = this.line; k.show(r.things); say(p.x, p.y, frames(r.by)); if (!e.shiftKey) k.sidesOf(r.things, edges.map((q) => q.key)); return
      }
      if (mode === "slip" || mode === "slide") { if (mode === "slide") { const s = this.snap(mine.flatMap((t) => [t.start + n, C.end(t) + n]), keys); if (s) n += s.by; this.line = s?.at } const r = mode === "slip" ? C.slip(base, keys, -n) : C.slide(base, keys, n); k.show(r.things); say(p.x, p.y, frames(mode === "slip" ? -r.by : r.by)); if (!e.shiftKey) k.sidesOf(r.things, keys); return }
      if (mode === "move" && hit.k === "thing") {
        const swap = more(e) && e.shiftKey, here = this.goal(p.y)
        const sound = C.heard(hit.t); let up = (here[0] === "V") === !sound ? C.place(here) - C.place(row0) : 0; if (swap) up = 0; if (e.shiftKey && !swap) n = 0; else { const s = this.snap(mine.flatMap((t) => [t.start + n, C.end(t) + n]), keys); if (s) n += s.by; this.line = s?.at; if (s?.at !== snapped && s) buzz(4); snapped = s?.at }
        const put = (up: number) => C.move(base!, keys, n, up, { copy: e.altKey && !swap, shuffle: swap ? k.follows : undefined, whole: k.snap }), r = put(up) ?? put(0); if (!r || r.some((t) => t.picked && k.isLocked(t.track))) return
        k.show(r); say(p.x, p.y, frames(n))
      }
    }
    const scroll = () => { if (!e0 || !this.dragging || mode === "pan" || mode === "seek" && !d.moving) return; const p = at(e0), edge = 36, by = p.x < edge ? (p.x - edge) / edge : p.x > this.W - edge ? (p.x - this.W + edge) / edge : 0, v = p.y < RULER + 12 && mode !== "seek" ? -1 : p.y > this.H - 12 ? 1 : 0; if (by || v && this.tall > this.H - RULER) { const l = this.left, t = this.top; this.left += clamp(by, -2, 2) * 14 / this.pps; this.top += v * 6; this.limit(); this.top = clamp(this.top, 0, Math.max(0, this.tall - (this.H - RULER))); if (l !== this.left || t !== this.top) { this.dirty = true; goOn(e0) } } timer = window.setTimeout(scroll, 16) }
    const begin = (e: PointerEvent) => {
      const p = at(e); this.dragging = true; e0 = e; clearTimeout(timer); timer = window.setTimeout(scroll, 60); left0 = this.left; top0 = this.top
      // A hand that goes sideways takes the whole sound along, unless it's on a key.
      if (hit.k === "line") { if (hit.n !== undefined || Math.abs(p.y - sy) * 2 >= Math.abs(p.x - sx)) { mode = "line"; later = undefined; if (!k.picked.has(hit.t.key)) k.pick([hit.t.key], { alone: e.altKey && !k.linking }); return } hit = { k: "thing", t: hit.t, low: false } }
      if (hit.k === "edge") { mode = "trim"; // Several edits that are chosen move together. One that's chosen on both sides gives way to the side that's taken now.
        const here = hit.f, side = (q: Edge) => { const t = k.thing(q.key); return t && (q.side === "in" ? t.start : C.end(t)) }, on = hit.edges.every((q) => k.edges.some((x) => x.key === q.key && x.side === q.side)) && (hit.edges.length > 1 || k.edges.some((q) => side(q) !== here)); if (!on) k.pickEdges(hit.edges, { alone: e.altKey }); edges = k.edges; base = k.hold() }
      else if (hit.k === "thing" && k.tool !== "blade") { later = undefined; if (!k.picked.has(hit.t.key)) k.pick([hit.t.key], { alone: e.altKey && !k.linking }); mode = k.tool === "trim" ? hit.low ? "slide" : "slip" : "move"; if (mode !== "move") k.set_({ slides: mode === "slide" }); row0 = hit.t.track; base = k.hold() }
      else if (hit.k === "marker") { mode = "marker"; f0 = performance.now() }
      else { mode = "box"; picked = k.picked; later = undefined } void p
    }
    v.addEventListener("pointerdown", (e) => {
      this.menu?.(); if (e.button === 2 || mode) return; const p = at(e); sx = p.x; sy = p.y; e0 = e; v.setPointerCapture(e.pointerId); left0 = this.left; top0 = this.top; if (e.button === 1) { e.preventDefault(); mode = "pan"; this.dragging = true; return }
      hit = this.hit(p.x, p.y); later = undefined; was = undefined
      if (hit.k === "ruler") { d.grab(); mode = "seek"; this.dragging = true; timer = window.setTimeout(scroll, 60); return seek(p.x) }
      // Alt and a press puts a key on the line, and it can be pulled right away.
      if (hit.k === "line" && e.altKey && hit.n === undefined) { const { t, item } = hit, at = this.frameAt(p.x) / this.fps, steps = addKey(item, at); if (steps.length) { k.pick([t.key]); d.begin("sound", onlyOf(item)); d.live(steps); const now = this.lineOf(k.thing(t.key) ?? t), n = now?.levels.findIndex((q) => Math.abs(q.t + now.zero - at) < 0.02) ?? -1; if (now && n >= 0) { hit = { k: "line", t, item: now, n }; mode = "line"; this.dragging = true; buzz(6); return } d.commit() } }
      mode = "wait"; const lock = hit.k === "thing" && k.isLocked(hit.t.track) || hit.k === "edge" && k.isLocked(hit.t.track); if (lock) { hit = { k: "none", track: undefined }; return }
      if (hit.k === "thing" && k.tool === "blade") { let f = Math.round(this.frameAt(p.x)); const s = this.snap([f], new Set()); if (s) f += s.by; mode = ""; if (e.altKey) { const was = k.linking; k.linking = false; k.split(f, hit.t.key); k.linking = was } else if (e.shiftKey) k.split(f); else k.split(f, hit.t.key); buzz(8); return }
      if (hit.k === "edge") { const q = hit.edges; if (more(e)) k.pickEdges(q, { more: true, alone: e.altKey }); else later = () => k.pickEdges(q, { alone: e.altKey }) }
      if (hit.k === "thing" || hit.k === "line") {
        const t = hit.t; if (e.shiftKey && !more(e) && last) { const a = k.thing(last); if (a) { const lo = Math.min(a.start, t.start), hi = Math.max(C.end(a), C.end(t)), ids = this.rows.map((r) => r.track.id), [r0, r1] = [ids.indexOf(a.track), ids.indexOf(t.track)].sort((x, y) => x - y) as [number, number]; k.pick(k.cut.things.filter((x) => x.start >= lo && C.end(x) <= hi && ids.indexOf(x.track) >= r0 && ids.indexOf(x.track) <= r1).map((x) => x.key)); return } }
        if (more(e)) { later = () => k.pick([t.key], { more: true, alone: e.altKey }) } else if (e.altKey) later = () => k.pick([t.key], { alone: true }); else if (k.picked.has(t.key)) later = () => k.pick([t.key]); else k.pick([t.key]); last = t.key
      }
    })
    v.addEventListener("pointermove", (e) => {
      const p = at(e); this.at = p; if (!mode) { const h = this.hit(p.x, p.y), c = h.k === "edge" ? h.edges.length > 1 ? "col-resize" : "ew-resize" : h.k === "line" ? h.n === undefined ? "ns-resize" : "move" : h.k === "ruler" ? "default" : k.tool === "blade" ? "crosshair" : h.k === "thing" && k.tool === "trim" ? "ew-resize" : "default"; v.style.cursor = c; const s = h.k === "thing" || h.k === "line" ? h.t : undefined; this.aim = h; if (k.tool === "blade") wake(); const title = s ? nameOf(s) : h.k === "marker" ? [k.markers[h.i]!.name, k.markers[h.i]!.note].filter(Boolean).join("\n") : ""; if (v.title !== title) v.title = title; return }
      e0 = e; if (mode === "wait") { if (Math.hypot(p.x - sx, p.y - sy) < 3) return; begin(e) } goOn(e)
    })
    const up = (e: PointerEvent) => {
      if (!mode) return; clearTimeout(timer); const m = mode, p = at(e); mode = ""; this.dragging = false; this.line = undefined; this.rubber = undefined; say(0, 0, ""); this.dirty = true; e0 = undefined
      if (m === "seek") { d.let(0); return } if (m === "line") { if (d.busy) { if (e.type === "pointercancel") d.cancel(); else d.commit() } return wake() } if (m === "marker" && d.busy) d.commit(); if (m === "pan" || m === "box" || m === "marker") return wake()
      if (m === "wait") { if (later) later(); else if (hit.k === "gap") { const { track, start, end } = hit; if (k.gap?.track === track && k.gap.start === start) k.clear(); else k.pickGap({ track, start, end }) } else if (hit.k === "none") k.clear(); else if (hit.k === "marker") k.go(Math.round(k.markers[hit.i]!.t * this.fps)); return wake() }
      if (e.type === "pointercancel") k.cancel(); else { k.drop({ pick: m === "move" }); if (m !== "slip") buzz(6) } base = undefined; void p; wake()
    }
    this.offs.push(() => clearTimeout(timer)); v.addEventListener("pointerup", up); v.addEventListener("pointercancel", up); v.addEventListener("pointerleave", () => { this.at = { x: -1, y: -1 }; this.aim = undefined; wake() })
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && mode === "line") { e.preventDefault(); e.stopImmediatePropagation(); clearTimeout(timer); mode = ""; this.dragging = false; say(0, 0, ""); if (d.busy) d.cancel(); this.dirty = true; return wake() } if (e.key === "Escape" && (mode === "move" || mode === "trim" || mode === "slip" || mode === "slide")) { e.preventDefault(); e.stopImmediatePropagation(); clearTimeout(timer); mode = ""; this.dragging = false; this.line = undefined; say(0, 0, ""); k.cancel(); base = undefined; this.dirty = true; wake() } else if (mode && (e.key === "Shift" || e.key === "Alt") && e0 && e.type === "keydown") wake() }; addEventListener("keydown", escape, true); this.offs.push(() => removeEventListener("keydown", escape, true))
    v.addEventListener("dblclick", (e) => { const p = at(e), h = this.hit(p.x, p.y); if (h.k === "marker") k.editMarker(h.i); if (h.k === "line") d.edit(this.plainly(h), { at: d.time }) })
    v.addEventListener("contextmenu", (e) => { e.preventDefault(); if (mode === "wait") { mode = ""; later = undefined } const p = at(e), h = this.hit(p.x, p.y); if ((h.k === "thing" || h.k === "line") && !k.picked.has(h.t.key)) k.pick([h.t.key]); if (h.k === "edge") k.pickEdges(h.edges); if (h.k === "gap") k.pickGap(h); this.popup(e.clientX, e.clientY, h.k === "thing" || h.k === "line" ? ["cut", "copy", "paste.settings", "flag", "|", "split", "delete", "delete.ripple", "|", "enable", "link.clips", "retime", "duration", "freeze", "transition"] : h.k === "edge" ? ["transition", "join", "extend", "select.side", "select.kind"] : h.k === "marker" ? ["marker.edit", "marker.remove"] : h.k === "ruler" ? ["marker.add", "|", "mark.in", "mark.out", "mark.clear", "|", "mark.in.video", "mark.out.video", "mark.clear.video", "|", "mark.in.audio", "mark.out.audio", "mark.clear.audio", "|", "view.fit"] : ["paste", "paste.insert", "delete.ripple", "|", "select.all", "view.fit", "keys"], () => { if (h.k === "marker") k.go(Math.round(k.markers[h.i]!.t * this.fps)) }, h.k === "line" ? h.n !== undefined ? [["Delete volume keyframe", () => void d.edit(this.plainly(h), { at: d.time })]] : [["Reset volume", () => void d.edit(this.plainly(h), { at: d.time })]] : []) })
    v.addEventListener("wheel", (e) => {
      e.preventDefault(); const p = at(e), pinch = e.ctrlKey && !this.ctrl, y = e.deltaMode ? e.deltaY * 30 : e.deltaY, x = e.deltaMode ? e.deltaX * 30 : e.deltaX
      if (e.altKey || pinch) return void this.zoom(Math.exp(-(y || x) * (pinch ? 0.012 : 0.004)), p.x)
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) { const by = -(y || x) * 0.12, up = (this.rowAt(p.y)?.track.id ?? "V1")[0] === "V"; for (const t of k.tracks) if ((t.id[0] === "V") === up) this.heights[t.id] = clamp((this.heights[t.id] ?? usual(t.id)) + by, SMALL, TALL); this.keepHeights(); return }
      const down = this.tall > this.H - RULER; if (e.ctrlKey || e.metaKey || Math.abs(x) > Math.abs(y) || !down) this.left += (Math.abs(x) > Math.abs(y) ? x : y) / this.pps; else this.top = clamp(this.top + y, 0, this.tall - (this.H - RULER)); this.limit(); this.dirty = true; wake()
    }, { passive: false })
    // Files from other panels of the page.
    const over = (e: DragEvent) => { const c = k.carried; if (!c?.length) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"; const w = this.where(at(e), c); this.ghost = { track: w.video ?? w.audio ?? "V1", start: Math.round(w.at * this.fps), len: w.len, insert: (e.ctrlKey || e.metaKey) && e.shiftKey }; this.line = w.line; this.dirty = true; wake() }, out = () => { this.ghost = undefined; this.line = undefined; this.dirty = true; wake() }
    v.addEventListener("dragenter", over); v.addEventListener("dragover", over); v.addEventListener("dragleave", out); v.addEventListener("drop", (e) => { const c = k.carried; if (!c?.length) return; e.preventDefault(); e.stopPropagation(); const w = this.where(at(e), c), swap = (e.ctrlKey || e.metaKey) && e.shiftKey; out(); k.carried = undefined; k.place(c, swap ? "insert" : "overwrite", { at: w.at, video: w.video, audio: w.audio, pick: true }) })
  }
  /** A key goes, and a line is as it was before anybody pulled it. */
  private plainly(h: Extract<Hit, { k: "line" }>) { return h.n !== undefined ? dropKey(h.item, h.n) : [...volume(h.item, 0), ...(h.item.levels.length ? [step.set(`${h.item.address}.levels`, null)] : [])] }
  /** Shows where files would go that are held over a place on the screen, and says so. Without files, or beside the timeline, there's nothing to show any more. */
  aimed(cx: number, cy: number, files?: ReadonlyArray<Bring>, insert = false): { readonly at: number; readonly video: string | undefined; readonly audio: string | undefined } | undefined {
    const b = this.view.getBoundingClientRect(), p = { x: cx - b.left, y: cy - b.top }, w = files?.length && p.x >= 0 && p.y >= 0 && p.x <= b.width && p.y <= b.height ? this.where(p, files) : undefined, had = !!this.ghost
    this.ghost = w && { track: w.video ?? w.audio ?? "V1", start: Math.round(w.at * this.fps), len: w.len, insert }; this.line = w?.line; if (w || had) { this.dirty = true; wake() } return w && { at: w.at, video: w.video, audio: w.audio }
  }
  /** Where a file that's held over the timeline would go. */
  private where(p: { x: number; y: number }, all: ReadonlyArray<Bring>) {
    const k = this.k, len = all.reduce((n, b) => { const f = this.d.facts.get(b.src); return n + Math.max(1, Math.round(((f?.kind === "picture" ? b.seconds ?? 5 : (b.out ?? f?.seconds ?? f?.sound?.seconds ?? 5) - (b.in ?? 0))) * this.fps)) }, 0); let start = Math.max(0, Math.round(this.frameAt(p.x))); const s = this.snap([start, start + len], new Set()); if (s) start = Math.max(0, start + s.by)
    const id = this.goal(p.y), sound = all.every((b) => b.only === "audio" || this.d.facts.get(b.src)?.kind === "sound"), n = Math.max(1, C.place(id))
    // A sound over the pictures goes on the first sound track, and a picture over the sounds on V1.
    return { at: start / this.fps, len, line: s?.at, video: sound ? undefined : id[0] === "V" ? id : "V1", audio: sound ? id[0] === "A" ? id : "A1" : id[0] === "V" && n > 1 ? `A${n - 1}` : undefined }
  }
  /** A list of what can be done here, each with its key. */
  private popup(x: number, y: number, ids: ReadonlyArray<CommandId | "|">, before?: () => void, more: ReadonlyArray<readonly [string, () => void]> = []) {
    this.menu?.(); const item = (name: string, keys: string, go: () => void) => { const b = el("button", "", el("span", "", name), keys && el("span", "num", keys)); b.type = "button"; b.role = "menuitem"; b.onclick = () => { close(); before?.(); go() }; return b }
    const box = el("div", "choices-menu", ...more.map(([n, f]) => item(n, "", f)), ...(more.length && ids.length ? [el("hr")] : []), ...ids.map((c) => c === "|" ? el("hr") : item(KEYS[c].name, KEYS[c].keys.length ? written(c) : "", () => void run(c)))); box.role = "menu"
    const close = () => { box.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", key, true); this.menu = undefined }, away = (e: Event) => { if (!box.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => { const all = [...box.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement); if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close() } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopImmediatePropagation(); all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus() } }
    document.body.append(box); box.style.left = `${Math.min(x, innerWidth - box.offsetWidth - 8)}px`; box.style.top = `${Math.min(y, innerHeight - box.offsetHeight - 8)}px`; addEventListener("pointerdown", away, true); addEventListener("keydown", key, true); this.menu = close; box.querySelector("button")?.focus({ preventScroll: true })
  }
  /** What a command asks for, in a small panel over the timeline. */
  private panel() { const a = this.k.ask, key = a ? `${a.what} ${"index" in a ? a.index : ""}` : ""; if (key === this.asked) return; this.asked = key; this.askOff?.(); this.askOff = a ? ask(this.d, a, this.node, () => { const m = a.what === "marker" ? this.k.markers[a.index] : undefined; const t = a.what === "flags" ? this.k.cut.things.find((t) => this.k.picked.has(t.key) && a.srcs.includes(t.src)) : undefined; return HEADS + clamp(this.pos(t ? t.start + t.len / 2 : (m?.t ?? this.d.time) * this.fps), 0, this.W) }) : undefined }

  /** The edge above the timeline, which gives it more room or less. */
  private higher() {
    const i = el("i", "higher"), root = document.documentElement, put = (px: number) => { root.style.setProperty("--asked-low", `${Math.round(px)}px`); this.dirty = true; wake() }; try { const n = Number(localStorage.getItem("scar timeline")); if (n) put(n) } catch { /* it's as tall as it comes */ }
    i.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); i.setPointerCapture(e.pointerId); const y = e.clientY, h = this.node.clientHeight; let to = h; i.onpointermove = (m) => { to = clamp(h + y - m.clientY, 160, innerHeight * 0.72); put(to) }; i.onpointerup = i.onpointercancel = () => { i.onpointermove = null; try { localStorage.setItem("scar timeline", String(Math.round(to))) } catch { /* until the page closes */ } } }
    return i
  }

  // ---- the heads of the tracks
  private tools() {
    const k = this.k, set: Array<() => void> = [], one = (id: CommandId, name: "arrow" | "trim" | "blade" | "magnet" | "link", on: () => boolean, label = KEYS[id].name) => { const b = button(label, () => void run(id), { icon: name, only: true }); b.title = `${label}  ${written(id)}`; set.push(() => { b.ariaPressed = String(on()) }); return b }
    const row = el("div", "cut-tools", one("tool.select", "arrow", () => k.tool === "select"), one("tool.trim", "trim", () => k.tool === "trim"), one("tool.blade", "blade", () => k.tool === "blade"), el("i"), one("snap", "magnet", () => k.snap), one("link", "link", () => k.linking)); const show = () => { for (const f of set) f(); row.classList.toggle("dynamic", k.dynamic) }; show(); this.offs.push(this.d.on((n) => { if (n === "sel" || n === "edit") show() })); return row
  }
  private keepHeights() { try { localStorage.setItem("scar heights", JSON.stringify(this.heights)) } catch { /* it stays for as long as the page is open */ } this.dirty = true; wake() }
  private pulling = false
  private drawHeads() {
    if (this.pulling) return; const k = this.k, all = this.rows.length ? this.rows : [], strips = tableOf(this.d).strips, key = JSON.stringify([all.map((r) => [r.track, r.y, r.h, k.rests.has(r.track.id), this.rings(r.track.id)]), k.dest, strips]); if (key === this.headsKey || this.list.querySelector("input:focus, .lifted")) return; this.headsKey = key
    const small = (label: string, on: boolean, press: (e: MouseEvent) => void, inside: "lock" | "open" | "eye" | "hidden" | "auto" | string) => { const b = el("button", "flip", inside.length > 1 ? icon(inside as "lock") : inside); b.type = "button"; b.ariaLabel = label; b.title = label; b.ariaPressed = String(on); b.onclick = press; return b }
    // Whoever works the heads with the keyboard stays on the same button.
    const at = document.activeElement?.closest<HTMLElement>(".flip, .chip-id"), own = at && this.list.contains(at) ? [at.closest<HTMLElement>(".head")!.dataset.track, [...at.closest(".head")!.querySelectorAll(".flip, .chip-id")].indexOf(at)] as const : undefined
    this.list.replaceChildren(...all.map(({ track: t, y, h }) => {
      const id = t.id, sound = id === "clips" || id[0] === "A", fixed = id === "V1" || id === "clips", aimed = (sound ? k.dest.audio : k.dest.video) === id, chip = el("button", "chip-id num", id === "clips" ? "V1" : id); chip.type = "button"; chip.title = sound ? "Target audio track" : "Target video track"; chip.ariaPressed = String(aimed); chip.onclick = () => void k.aim(id)
      const name = el("span", "head-name", t.name || (id === "clips" ? "Clips" : "")), rename = () => { const i = el("input", "field"); i.value = t.name; i.ariaLabel = "Name"; name.replaceWith(i); i.focus(); i.select(); let over = false; const done = (keep: boolean) => { if (over) return; over = true; this.headsKey = ""; i.remove(); if (keep && i.value.trim() !== t.name) k.setTrack(id, { name: i.value.trim() || undefined }); this.dirty = true; wake() }; i.onblur = () => done(true); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); else if (e.key === "Escape") done(false) } }
      name.ondblclick = rename
      const flips = el("div", "flips", small("Auto track selector", !k.rests.has(id), (e) => void k.auto(id, e.altKey ? "alone" : e.shiftKey ? "all" : "flip"), "auto"), id !== "clips" && small(t.lock ? "Unlock" : "Lock", t.lock, (e) => void k.lock(id, e.shiftKey), t.lock ? "lock" : "open"), !sound && small(t.hide ? "Show" : "Hide", t.hide, () => void k.setTrack(id, { hide: !t.hide || undefined }), t.hide ? "hidden" : "eye"), (sound || strips.includes(id)) && small("Mute", t.mute, () => void k.setTrack(id, { mute: !t.mute || undefined }), "M"), (sound || strips.includes(id)) && small("Solo", t.solo, () => void k.setTrack(id, { solo: !t.solo || undefined }), "S"))
      const pull = el("i", "taller"), row = el("div", `head${h < 56 ? " low" : ""}${t.hide || sound && !this.rings(id) ? " quiet-track" : ""}`, chip, name, flips, pull); row.style.top = `${y}px`; row.style.height = `${h}px`; row.dataset.track = id
      pull.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); pull.setPointerCapture(e.pointerId); this.pulling = true; const y0 = e.clientY, h0 = h; pull.onpointermove = (m) => { this.heights[id] = clamp(h0 + (m.clientY - y0), SMALL, TALL); this.keepHeights(); this.lay(); for (const r of this.rows) { const q = this.list.querySelector<HTMLElement>(`[data-track="${r.track.id}"]`); if (q) { q.style.top = `${r.y}px`; q.style.height = `${r.h}px` } } }; pull.onpointerup = pull.onpointercancel = () => { pull.onpointermove = null; this.pulling = false; this.headsKey = ""; this.dirty = true; wake() } }
      row.oncontextmenu = (e) => { e.preventDefault(); this.popup(e.clientX, e.clientY, [], undefined, [["Rename", () => { this.list.querySelector<HTMLElement>(`[data-track="${id}"] .head-name`)?.dispatchEvent(new MouseEvent("dblclick")) }], ["Add video track", () => void k.addTrack("V")], ["Add audio track", () => void k.addTrack("A")], ...(fixed ? [] : [["Delete track", () => void k.removeTrack(id)] as const])]) }
      if (!fixed) row.onpointerdown = (e) => {
        if (e.button || (e.target as Element).closest(".flips, input, .taller")) return; const y0 = e.clientY; let to = id, on = false; const kin = this.rows.filter((r) => r.track.id[0] === id[0] && r.track.id !== "V1" && r.track.id !== "clips")
        const move = (m: PointerEvent) => { if (!on && Math.abs(m.clientY - y0) < 5) return; if (!on) { on = true; this.pulling = true; row.classList.add("lifted") } const dy = m.clientY - y0, mid = y + h / 2 + dy; row.style.transform = `translateY(${dy}px)`; to = kin.reduce((a, r) => Math.abs(r.y + r.h / 2 - mid) < Math.abs(a.y + a.h / 2 - mid) ? r : a).track.id; for (const r of kin) this.list.querySelector(`[data-track="${r.track.id}"]`)?.classList.toggle("under-it", r.track.id === to && to !== id) }
        const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); if (!on) return; this.pulling = false; chip.onclick = null; row.classList.remove("lifted"); row.style.transform = ""; this.headsKey = ""; if (to !== id) k.moveTrack(id, to); this.dirty = true; wake() }; addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end)
      }
      return row
    }))
    if (own) this.list.querySelectorAll<HTMLElement>(`[data-track="${own[0]}"] :is(.flip, .chip-id)`)[own[1]]?.focus({ preventScroll: true })
  }

  // ---- drawing
  private onTrack(id: string) { if (this.from !== this.k.things) { this.from = this.k.things; this.byTrack = new Map(); for (const t of this.from) { const l = this.byTrack.get(t.track); if (l) l.push(t); else this.byTrack.set(t.track, [t]) } for (const l of this.byTrack.values()) l.sort((a, b) => a.start - b.start) } return this.byTrack.get(id) ?? [] }
  private draw() {
    this.W = this.view.clientWidth; this.H = this.view.clientHeight; if (!this.W || !this.H) return; if (!this.pps) { this.pps = this.fit(); this.left = 0; this.lay(); const v = this.row("V1"); if (v) this.top = clamp(v.y + v.h - (this.H - RULER) * 0.6, 0, Math.max(0, this.tall - (this.H - RULER))) } if (this.d.player.on) this.reveal()
    const look = `${ink("background")} ${ink("foreground")} ${this.W} ${this.H}`; if (look !== this.look) { this.look = look; this.dirty = true } if (this.smalls.turn !== this.smallTurn) { this.smallTurn = this.smalls.turn; this.dirty = true }
    if (this.dirty) { this.dirty = false; const t0 = performance.now(); this.lay(); this.drawThings(); this.drawHeads(); this.list.style.transform = `translateY(${-this.top}px)`; this.spent = performance.now() - t0 } this.drawOver()
  }
  private drawThings() {
    const { g, w, h } = fitCanvas(this.base), fps = this.fps, k = this.k, held = k.held !== undefined; g.save(); g.beginPath(); g.rect(0, RULER, w, h - RULER); g.clip()
    for (const r of this.rows) {
      const y = r.y + RULER - this.top; if (y > h || y + r.h < RULER) continue; const id = r.track.id; g.fillStyle = ink("muted"); g.globalAlpha = k.isLocked(id) ? 0.45 : 1; g.fillRect(0, y, w, r.h); g.globalAlpha = 1
      const dim = r.track.hide || (id === "clips" || id[0] === "A") && !this.rings(id) || k.isLocked(id), on = this.onTrack(id), lo = this.left * fps, hi = (this.left + w / this.pps) * fps; let i = 0, n = on.length
      // The first one that ends after the left edge. Things on a track don't overlap but in the middle of a change.
      while (i < n) { const m = (i + n) >> 1; if (C.end(on[m]!) <= lo) i = m + 1; else n = m } i = Math.max(0, i - 1); let drawn = -9
      for (; i < on.length; i++) { const t = on[i]!; if (t.start > hi) break; const x = this.pos(t.start), n = t.len / fps * this.pps; if (n < 1.5 && x - drawn < 1 && !k.picked.has(t.key)) continue; drawn = x + n; if (!(held && t.picked)) this.drawThing(g, t, x, y, n, r.h, dim, on[i - 1]) }
      if (held) for (const t of on) if (t.picked) this.drawThing(g, t, this.pos(t.start), y, t.len / fps * this.pps, r.h, dim, undefined, true)
      const q = k.gap; if (q?.track === id) { g.fillStyle = ink("accent"); g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; box(g, this.pos(q.start) + 1, y + 1, (q.end - q.start) / fps * this.pps - 2, r.h - 2, 6); g.fill(); g.stroke() }
      const s = this.ghost; if (s?.track === id) { g.globalAlpha = 0.7; g.fillStyle = ink("accent"); g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; box(g, this.pos(s.start) + 1, y + 1, s.len / fps * this.pps - 2, r.h - 2, 6); g.fill(); g.stroke(); g.globalAlpha = 1; g.fillStyle = ink("foreground"); g.font = `500 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(s.insert ? "Insert" : "Overwrite", Math.max(8, this.pos(s.start) + 8), y + r.h / 2 + 0.5, Math.max(1, s.len / fps * this.pps - 14)) }
    }
    g.restore(); this.drawRuler(g, w)
  }
  private drawThing(g: CanvasRenderingContext2D, t: Thing, x: number, y: number, n: number, h: number, dim: boolean, prev?: Thing, up = false) {
    const k = this.k, on = k.picked.has(t.key) || up, w = Math.max(1, n - 1); if (n < 4) { g.fillStyle = ink(on ? "foreground" : "input"); g.fillRect(x, y + 1, Math.max(1, n - 0.5), h - 2); return }
    const a = Math.max(x, -8), b = Math.min(x + w, this.W + 8), r = Math.min(6, w / 3), low = h >= 36, pic = low ? h - NAME : h; g.save(); g.globalAlpha = (t.off ? 0.35 : 1) * (dim ? 0.45 : 1); if (up) { g.shadowColor = ink("overlay"); g.shadowBlur = 14; g.shadowOffsetY = 4 } box(g, a, y, b - a, h, r); g.fillStyle = ink(on ? "accent" : "card"); g.fill(); g.shadowColor = "transparent"; g.clip()
    if (!C.heard(t) && t.src && low) {
      const size = this.d.facts.get(t.src), shape = clamp((size?.width ?? 16) / (size?.height ?? 9), 0.5, 2.2), ps = pic * shape, fz = t.rate ? this.pps / t.rate : 0, every = fz ? ps / fz : 1, first = fz ? Math.floor(t.from / every) : 0
      // Pictures stay where they are in the recording, so a trimmed edge uncovers them instead of sliding them.
      for (let i = fz ? Math.max(first, Math.floor((t.from * fz - x - ps) / ps)) : Math.max(0, Math.floor((-x - ps) / ps)); ; i++) {
        const q = fz ? x + (i * every - t.from) * fz : x + i * ps; if (q > b) break; if (q + ps < a) continue; const m = this.smalls.get(t.src, fz ? clamp((i + 0.5) * every, t.from, t.to) : t.from)
        if (m) { const c = Math.min(m.width / ps, m.height / pic), sw = ps * c, sh = pic * c; g.drawImage(m, (m.width - sw) / 2, (m.height - sh) / 2, sw, sh, q, y, ps + 0.7, pic) } else { g.fillStyle = ink("secondary"); g.fillRect(q, y, ps + 0.7, pic) }
      }
    } else if (t.kind === "clip" && !t.src) { g.fillStyle = String(t.json.color); g.fillRect(a, y, b - a, pic) }
    const item = this.lineOf(t), tx = (s: number) => this.pos(s * this.fps)
    if (item) { const a = g.globalAlpha; g.fillStyle = ink(on ? "foreground" : "meta-foreground"); g.globalAlpha = a * (this.lined(h) ? 0.5 : 0.9); drawWave(g, item, this.d.levels.get(item.src), tx, this.pps, y + 2, pic - 4, this.W); g.globalAlpha = a }
    else if (C.heard(t) || t.kind === "layer" && t.json.type === "video" && !low) {
      const l = this.d.levels.get(t.src), mid = y + pic / 2, v = t.json.volume, loudness = typeof v === "number" ? v : typeof v === "string" ? 10 ** (parseFloat(v) / 20) : 1, tall = (pic - 6) * Math.min(1, 0.3 + 0.7 * Math.sqrt(loudness)), fz = this.pps / (t.rate || 1), off = Math.floor(t.from * fz / 3); g.fillStyle = ink(on ? "foreground" : "meta-foreground"); g.beginPath()
      for (let i = Math.max(0, Math.floor((a - x) / 3) - 1); i * 3 < b - x; i++) { const s = (off + i) * 3 / fz, z = Math.max(0.6, loud(l, s) * tall / 2); g.rect(x + (s - t.from) * fz, mid - z, 1.8, z * 2) } g.fill()
    }
    if (item && this.lined(h) && w > 18) drawLine(g, item, tx, y, pic, this.W, ink("foreground"), ink("background"), true)
    if (w > 18) { const bare = !C.heard(t) && !t.src && t.kind === "layer", ty = low && !bare ? y + h - NAME / 2 + 0.5 : y + h / 2 + 0.5, tx = Math.max(x, 0) + 6; if (low && !bare) { g.fillStyle = ink(on ? "accent" : "card"); g.fillRect(a, y + pic, b - a, NAME) } g.font = `500 ${bare ? 12 : 11}px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = ink(on ? "foreground" : "secondary-text"); if (!low && C.heard(t)) { g.lineWidth = 3; g.strokeStyle = ink(on ? "accent" : "card"); g.strokeText(nameOf(t), tx, ty) } g.fillText(nameOf(t), tx, ty)
      // Its file's flags, over the picture or the sound.
      const flags = this.k.flagsOf(t.src); if (flags.length && h >= 20) flags.forEach((c, i) => { const q = tx + i * 14; if (q + 12 > x + w - 4) return; g.fillStyle = DOTS[c] ?? DOTS.blue!; g.strokeStyle = ink("background"); g.lineWidth = 1; g.beginPath(); g.moveTo(q, y + 4); g.lineTo(q + 12, y + 4); g.lineTo(q + 9, y + 8); g.lineTo(q + 12, y + 12); g.lineTo(q + 2, y + 12); g.lineTo(q + 2, y + 17); g.lineTo(q, y + 17); g.closePath(); g.fill(); g.stroke() }) }
    // A transition lies over the end of the thing before.
    g.restore(); g.globalAlpha = dim ? 0.45 : 1; g.lineWidth = on ? 2 : 1; g.strokeStyle = ink(on ? "foreground" : "border"); box(g, a + g.lineWidth / 2, y + g.lineWidth / 2, Math.max(1, b - a - g.lineWidth), h - g.lineWidth, r); g.stroke()
    if (t.lead && t.kind !== "sound" && t.lead / this.fps * this.pps > 5) { const m = t.lead / this.fps * this.pps, z = Math.min(16, pic / 2); g.fillStyle = ink("popover"); g.strokeStyle = ink("foreground"); g.lineWidth = 1; box(g, x - m + 0.5, y + 2.5, m - 1, z, 4); g.fill(); g.stroke(); g.beginPath(); g.moveTo(x - m + 3, y + z); g.lineTo(x - 3, y + 5); g.stroke() }
    if (prev && C.through(prev, t, this.fps)) { g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x - 0.5, y + 3); g.lineTo(x - 0.5, y + h - 3); g.stroke(); g.setLineDash([]) }
    for (const e of k.edges) if (e.key === t.key) { const left = e.side === "in", q = left ? x + 1 : x + w - 1, s = left ? 1 : -1, m = C.room(t, e.side, this.fps), stuck = left ? m[0] >= 0 : m[1] <= 0; g.strokeStyle = ink(stuck ? "destructive" : "success"); g.lineWidth = 3; g.beginPath(); g.moveTo(q + s * 6, y + 1.5); g.lineTo(q, y + 1.5); g.lineTo(q, y + h - 1.5); g.lineTo(q + s * 6, y + h - 1.5); g.stroke() }
    g.globalAlpha = 1
  }
  private drawRuler(g: CanvasRenderingContext2D, w: number) {
    const k = this.k, fps = this.fps, steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], step = steps.find((s) => s * this.pps > 78) ?? 7200, y = RULER; g.fillStyle = ink("background"); g.fillRect(0, 0, w, y)
    // The picture's marks are the upper half and the sound's the lower one while they aren't the same.
    if (k.marks) for (const [half, top, tall] of k.parted ? [["video", 0, y / 2] as const, ["audio", y / 2, y / 2] as const] : [["video", 0, y] as const]) {
      const r = k.stretch(half), m = k.markOf(half), low = top + tall - 2; if (!r) continue; const x = this.pos(r[0]), z = this.pos(r[1]); g.fillStyle = ink("accent"); g.fillRect(x, top, z - x, tall); g.fillStyle = ink("foreground")
      if (m.in !== undefined) { g.fillRect(x, top, 2, tall); g.fillRect(x, top, 6, 2); g.fillRect(x, low, 6, 2) } if (m.out !== undefined) { g.fillRect(z - 2, top, 2, tall); g.fillRect(z - 6, top, 6, 2); g.fillRect(z - 6, low, 6, 2) }
    }
    g.font = `500 11px ${MONO}`; g.textBaseline = "middle"; g.textAlign = "left"; const small = step * this.pps / 5 > 7 && step * fps / 5 >= 1 ? 5 : 1, from = Math.floor(this.left / step) * step, to = this.left + w / this.pps
    for (let i = 0; from + i * step / small <= to; i++) { const t = from + i * step / small, x = Math.round(this.pos(t * fps)) + 0.5, main = i % small === 0; g.fillStyle = ink(main ? "meta-foreground" : "input"); g.fillRect(x, main ? 0 : y - 6, 1, main ? y : 6); if (main) { g.fillStyle = ink("meta-foreground"); g.fillText(timecode(Math.round(t * fps), fps, step < 1), x + 5, 8) } }
    k.markers.forEach((m, i) => { const x = this.pos(m.t * fps), long = (m.duration ?? 0) * this.pps, on = k.ask?.what === "marker" && k.ask.index === i; if (x + long < -8 || x > w + 8) return; g.fillStyle = DOTS[m.color ?? "blue"] ?? DOTS.blue!; if (long > 4) { g.globalAlpha = 0.45; g.fillRect(x, y - 9, long, 7); g.globalAlpha = 1 } g.beginPath(); g.moveTo(x - 5, y - 15); g.lineTo(x + 5, y - 15); g.lineTo(x + 5, y - 7); g.lineTo(x, y - 2); g.lineTo(x - 5, y - 7); g.closePath(); g.fill(); if (on) { g.strokeStyle = ink("foreground"); g.lineWidth = 1.5; g.stroke() } })
    g.fillStyle = ink("border"); g.fillRect(0, y - 1, w, 1)
  }
  private drawOver() {
    const { g, w, h } = fitCanvas(this.over), k = this.k, x = this.pos(this.d.time * this.fps), line = (x: number, colour: string, wide: number, from = 0) => { g.fillStyle = colour; g.fillRect(x - wide / 2, from, wide, h - from) }
    if (this.line !== undefined) line(Math.round(this.pos(this.line)), ink("primary"), 1.5)
    if (k.tool === "blade" && this.aim?.k === "thing" && !this.dragging) { const f = Math.round(this.frameAt(this.at.x)), s = this.snap([f], new Set()), r = this.row(this.aim.t.track); if (r) { g.fillStyle = ink("foreground"); g.fillRect(this.pos(f + (s?.by ?? 0)) - 0.75, r.y + RULER - this.top, 1.5, r.h); if (s) line(Math.round(this.pos(s.at)), ink("primary"), 1) } }
    if (x >= -8 && x <= w + 8) { g.shadowColor = ink("background"); g.shadowBlur = 2; line(x, ink(k.dynamic ? "warning" : "foreground"), 2, 8); g.shadowColor = "transparent"; box(g, x - 5.5, 0, 11, 14, 5); g.fill() }
    const b = this.rubber; if (b) { g.fillStyle = ink("overlay"); g.globalAlpha = 0.5; g.fillRect(b.x, b.y, b.w, b.h); g.globalAlpha = 1; g.strokeStyle = ink("foreground"); g.lineWidth = 1; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h) }
  }
}

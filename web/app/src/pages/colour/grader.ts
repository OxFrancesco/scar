// What's being graded: the clip under the playhead or the layer that's chosen, its nodes, and which of them is open. The three parts of the page share one.
import { Effect } from "effect"
import { LAYERS, type Step, step } from "../../../../core/core.ts"
import type { Desk } from "../../page/desk.ts"
import { type Clip, type Json, type Layer, pieceAt } from "../../page/view.ts"
import { command } from "../commands.ts"
import type { Hand } from "../kit.ts"
import type { Room } from "../room.ts"

export type Four = readonly [number, number, number, number]
export type Points = ReadonlyArray<readonly [number, number]>
export const CURVES = ["master", "red", "green", "blue", "hueHue", "hueSaturation", "hueLuminance", "luminanceSaturation"] as const
export type CurveId = (typeof CURVES)[number]
export interface Pick { readonly hue?: readonly number[]; readonly saturation?: readonly number[]; readonly luminance?: readonly number[]; readonly invert?: boolean }
export interface GradeWindow { readonly shape: "round" | "box" | "gradient"; readonly x?: number; readonly y?: number; readonly width?: number; readonly height?: number; readonly turn?: number; readonly soft?: number; readonly invert?: boolean }
/** A node as the timeline has it. What's left out changes nothing. */
export interface Node {
  readonly name?: string; readonly off?: boolean; readonly amount?: number; readonly join?: "parallel" | "layer"; readonly outside?: boolean; readonly lut?: string
  readonly lift?: Four; readonly gamma?: Four; readonly gain?: Four; readonly offset?: Four
  readonly temperature?: number; readonly tint?: number; readonly exposure?: number; readonly contrast?: number; readonly pivot?: number; readonly saturation?: number; readonly hue?: number; readonly highlights?: number; readonly shadows?: number
  readonly curves?: Partial<Record<CurveId, Points>>; readonly pick?: Pick; readonly window?: GradeWindow
}
interface Grade { readonly off?: boolean; readonly nodes?: ReadonlyArray<Node> }
/** All versions of a grade. The one in use, counted from 1, is in the grade itself, and its place among them is empty. */
interface Kept extends Grade { readonly version?: number; readonly versions?: ReadonlyArray<Grade> }
export type Wheel = "lift" | "gamma" | "gain" | "offset"
export type Value = "temperature" | "tint" | "exposure" | "contrast" | "pivot" | "saturation" | "hue" | "highlights" | "shadows"
/** What each number is when nothing was changed. */
export const REST: Readonly<Record<Value | "amount", number>> = { temperature: 0, tint: 0, exposure: 0, contrast: 1, pivot: 0.435, saturation: 1, hue: 0, highlights: 0, shadows: 0, amount: 1 }
export const WINDOW = { x: 0.5, y: 0.5, width: 0.25, height: 0.25, turn: 0, soft: 0.1 } as const
export const level = (w: Wheel): Four => w === "gain" ? [1, 1, 1, 1] : [0, 0, 0, 0]
const round = (x: number) => Math.round(x * 1e4) / 1e4

/** Without everything that stands where it changes nothing, so a node that was put back is as if it had never been touched. */
const tidy = (n: Node): Node => {
  const o: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(n)) {
    if (v === undefined || v === null || v === false || v === "") continue
    if (k in REST) { if (round(v as number) !== REST[k as Value]) o[k] = round(v as number) }
    else if (k === "lift" || k === "gamma" || k === "gain" || k === "offset") { const f = (v as Four).map(round); if (f.some((x, i) => x !== level(k)[i])) o[k] = f }
    else if (k === "curves") { const c = Object.entries(v as Node["curves"] & object).filter(([, p]) => p && p.length).map(([id, p]) => [id, p!.map((q) => q.map(round))]); if (c.length) o[k] = Object.fromEntries(c) }
    else if (k === "pick") o[k] = Object.fromEntries(Object.entries(v as Pick).filter(([, x]) => x !== undefined && x !== false).map(([q, x]) => [q, Array.isArray(x) ? x.map(round) : x]))
    else if (k === "window") o[k] = Object.fromEntries(Object.entries(v as GradeWindow).filter(([, x]) => x !== undefined && x !== false).map(([q, x]) => [q, typeof x === "number" ? round(x) : x]))
    else o[k] = v
  }
  return o as Node
}
export const bare = (n: Node) => Object.keys(tidy(n)).length === 0

export interface Target { readonly who: number; readonly id: string; readonly address: string; readonly json: Json; readonly start: number; readonly end: number; readonly clip: Clip | undefined; readonly layer: Layer | undefined }
export type View = { readonly plain: boolean; readonly mask: "grey" | "mask" | null }
/** What a finger on the picture does. */
export type Tool = "window" | "pick" | "curve" | null

const all = new WeakMap<Desk, Grader>()
let bypass = () => {}
export const graderOf = (room: Room) => {
  let g = all.get(room.desk); if (g) { g.room = room; return g }
  all.set(room.desk, g = new Grader(room.desk, room.pictures)); g.room = room; const mine = g
  // This key works on the other pages too.
  bypass(); bypass = command("grade.bypass", () => mine.show({ plain: !mine.view.plain })); return g
}

export class Grader {
  room!: Room
  /** Which node is open. */
  at = 0
  view: View = { plain: false, mask: null }
  tool: Tool = null
  /** Clips and layers that were chosen together, to give them all one grade. */
  readonly chosen = new Set<string>()
  copied: Grade | undefined
  private readonly ears = new Set<() => void>(); private last = ""; private seen = ""
  constructor(readonly desk: Desk, private readonly pictures: Room["pictures"]) {
    desk.on((k) => { if (k === "time" || k === "edit" || k === "live" || k === "sel" || k === "open") this.follow() })
  }
  /** Calls `f` now and whenever something here or in the timeline changed. */
  on(f: () => void) { this.ears.add(f); f(); return () => void this.ears.delete(f) }
  tell() { this.look(); for (const f of [...this.ears]) f() }

  // ---- what's graded
  /** Everything that can have a grade, clips first. */
  get items(): ReadonlyArray<Target> {
    const v = this.desk.view
    // Room between clips has no picture to grade.
    return [...v.clips.filter((c) => c.json.src || c.json.color).map((c): Target => { const own = v.pieces.filter((p) => p.clip.index === c.index); return { who: c.index, id: c.id, address: c.address, json: c.json, start: own[0]?.start ?? 0, end: own.at(-1)?.end ?? 0, clip: c, layer: undefined } }),
      ...v.layers.filter((l) => l.json.type === "video" || l.json.type === "image" || l.json.type === "adjustment").map((l): Target => ({ who: LAYERS + l.index, id: l.id, address: l.address, json: l.json, start: l.start, end: l.end, clip: undefined, layer: l }))]
  }
  /** The layer that's chosen, while it's on. Otherwise the clip under the playhead. */
  get target(): Target | undefined {
    const d = this.desk, s = d.sel, l = s?.kind === "layer" ? this.items.find((x) => x.layer?.id === s.id) : undefined
    if (l && d.time >= l.start - 1e-3 && d.time < l.end) return l
    const p = pieceAt(d.view, d.time); return p && this.items.find((x) => x.clip?.index === p.clip.index)
  }
  /** The version in use, without the others. */
  gradeOf(t: Target | undefined): Grade { const { off, nodes } = this.kept(t); return { ...(off ? { off } : {}), ...(nodes ? { nodes } : {}) } }
  private kept(t: Target | undefined): Kept { return (t?.json.grade as Kept | undefined) ?? {} }
  /** How many versions there are, and which one is in use, from 0. */
  versionsOf(t: Target | undefined): { readonly count: number; readonly at: number } { const { versions = [], version = 1 } = this.kept(t), count = Math.max(1, versions.length); return { count, at: Math.min(version, count) - 1 } }
  get version() { return this.versionsOf(this.target) }
  /** There's always one to begin with, though the timeline only has it once it does something. */
  nodesOf(t: Target | undefined): ReadonlyArray<Node> { const n = this.gradeOf(t).nodes; return n?.length ? n : [{}] }
  get nodes() { return this.nodesOf(this.target) }
  get node(): Node { return this.nodes[this.index] ?? {} }
  get index() { return Math.min(this.at, this.nodes.length - 1) }
  open(i: number) { this.at = Math.max(0, Math.min(this.nodes.length - 1, i)); this.tell() }
  private follow() {
    const t = this.target, id = t ? `${t.who} ${t.id}` : ""
    if (id !== this.last) { this.last = id; this.at = this.nodes.length - 1; this.tell() } else { const now = `${this.desk.revision} ${this.desk.sel?.kind}`; if (now !== this.seen) { this.seen = now; this.tell() } }
  }
  /** Looks again which clip the playhead is on, for while it moves. */
  move() { const t = this.target, id = t ? `${t.who} ${t.id}` : ""; if (id !== this.last) this.follow() }

  // ---- changing it. The video goes on playing meanwhile.
  private steps(t: Target, g: Grade, { version, versions }: Kept = this.kept(t)): ReadonlyArray<Step> {
    const nodes = (g.nodes ?? []).map(tidy), empty = !g.off && nodes.length <= 1 && (!nodes[0] || bare(nodes[0])) && !versions
    return [step.set(`${t.address}.grade`, empty ? null : { ...(g.off ? { off: true } : {}), nodes, ...(versions ? { version: version ?? 1, versions } : {}) })]
  }
  /** What the keys for versions work on: everything that was chosen together, or what's being graded. */
  private get several(): ReadonlyArray<Target> { const t = this.target; return this.chosen.size > 1 ? this.items.filter((x) => this.chosen.has(x.id)) : t ? [t] : [] }
  private turn(f: (t: Target, all: ReadonlyArray<Grade>, at: number) => ReadonlyArray<Step>) { const all = this.several.flatMap((t) => { const { count, at } = this.versionsOf(t), own = this.kept(t).versions ?? [{}]; return f(t, Array.from({ length: count }, (_, i) => i === at ? this.gradeOf(t) : own[i] ?? {}), at) }); if (!all.length) return; this.desk.begin("picture"); this.desk.live(all); this.desk.commit(); this.at = this.nodes.length - 1; this.tell() }
  private used(t: Target, all: ReadonlyArray<Grade>, at: number) { return this.steps(t, all[at] ?? {}, all.length > 1 ? { version: at + 1, versions: all.map((g, i) => i === at ? {} : g) } : {}) }
  /** Another version, which begins as the one in use is now. */
  addVersion() { this.turn((t, all) => all.length < 100 ? this.used(t, [...all, this.gradeOf(t)], all.length) : []) }
  useVersion(to: number) { this.turn((t, all, at) => to === at || to < 0 || to >= all.length ? [] : this.used(t, all, to)) }
  stepVersion(by: 1 | -1) { this.turn((t, all, at) => all.length < 2 ? [] : this.used(t, all, (at + by + all.length) % all.length)) }
  /** Takes the version in use away. The one before it takes its place. */
  removeVersion() { this.turn((t, all, at) => all.length < 2 ? [] : this.used(t, all.filter((_, i) => i !== at), Math.max(0, at - 1))) }
  /** Ties a control to the open node. Every value while it's held counts as one change. */
  hand<A>(change: (n: Node, v: A) => Node): Hand<A> {
    return {
      live: (v) => { const t = this.target; if (!t) return; if (!this.desk.busy) this.desk.begin("picture"); const i = this.index; this.desk.live(this.steps(t, { ...this.gradeOf(t), nodes: this.nodes.map((n, k) => k === i ? change(n, v) : n) })) },
      done: () => { if (this.desk.busy) this.desk.commit() },
    }
  }
  change(f: (n: Node) => Node) { const h = this.hand<null>((n) => f(n)); h.live(null); h.done() }
  /** Other nodes, and which one is open then. */
  put(nodes: ReadonlyArray<Node>, at: number, t = this.target) { if (!t) return; this.give([t], { ...this.gradeOf(t), nodes }); this.at = Math.max(0, Math.min(nodes.length - 1, at)); this.tell() }
  /** One grade for several clips. */
  give(to: ReadonlyArray<Target>, g: Grade) { const all = to.flatMap((t) => this.steps(t, g)); if (!all.length) return; this.desk.begin("picture"); this.desk.live(all); this.desk.commit() }
  add(n: Node, where: "after" | "before" | "end") { const i = where === "after" ? this.index + 1 : where === "before" ? this.index : this.nodes.length; if (this.nodes.length < 32) this.put([...this.nodes.slice(0, i), n, ...this.nodes.slice(i)], i) }
  /** A node for everything that this one leaves alone: the same colours and the same window, turned around, side by side with it. */
  outside() { const { pick, window, outside } = this.node; this.add({ join: "parallel", ...(pick ? { pick } : {}), ...(window ? { window } : {}), outside: !outside }, "after") }
  remove() { const i = this.index; this.put(this.nodes.filter((_, k) => k !== i), Math.max(0, i - 1)) }
  /** Puts node `from` where `to` is. */
  carry(from: number, to: number) { const n = [...this.nodes], [x] = n.splice(from, 1); if (!x || from === to) return; n.splice(to, 0, x); this.put(n, to) }

  // ---- what the picture shows
  private looked = ""
  private look() {
    const t = this.target, args = { plain: this.view.plain, mask: this.view.mask && t ? { who: t.who, node: this.index, how: this.view.mask } : null }, key = JSON.stringify(args)
    if (key !== this.looked) { this.looked = key; this.pictures.tell("view", args) }
  }
  show(v: Partial<View>) { this.view = { ...this.view, ...v }; this.tell() }
  use(tool: Tool) { this.tool = tool; this.tell() }
  /** On another page the picture is the finished one, whatever was looked at here. */
  leave() { this.view = { plain: this.view.plain, mask: null }; this.tool = null; this.look() }
  async taste(x: number, y: number) { const t = this.target; return t ? Effect.runPromise(this.pictures.ask("taste", { who: t.who, node: this.index, t: this.desk.time, x, y })).catch(() => null) : null }
}

/** Hue in degrees, how strong a colour is, and how light, as a pick counts them. */
export const measure = ([r, g, b]: readonly [number, number, number]) => { const hi = Math.max(r, g, b), s = hi - Math.min(r, g, b), h = s < 1e-5 ? 0 : hi === r ? ((g - b) / s + 6) % 6 : hi === g ? (b - r) / s + 2 : (r - g) / s + 4; return { hue: h * 60, saturation: s, luminance: 0.2126 * r + 0.7152 * g + 0.0722 * b } }

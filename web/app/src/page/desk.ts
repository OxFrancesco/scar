// One open project on the page: the core with its timeline, the playhead, what's chosen, and the workers kept up to date.
// The canvases and the text read it many times a second. The rest of the page hears `Facts` when something in them changed.
import { Effect } from "effect"
import { type Answer, type Core, type Facts as FileFacts, type Step, step } from "../../../core/core.ts"
import type { Line } from "../services/Stage.ts"
import type { EarsCalls, Plays, StageCalls } from "../stage/protocol.ts"
import { Glide, type Mover, Spring, buzz, calm, clamp, loop, rubber, wake } from "./feel.ts"
import { Cutter } from "./cutter.ts"
import { Player, scrubbing } from "./player.ts"
import { type Clip, type Json, type Layer, type Piece, type View, fileTime, pieceAt, spoken, stretchesOf, timeOf, viewOf } from "./view.ts"

export type Sel = { readonly kind: "clip"; readonly id: string } | { readonly kind: "layer"; readonly id: string } | { readonly kind: "music"; /** Its address, when it isn't the first piece of music. */ readonly id?: string }
  /** Rows of the text, first and last. `cut` are struck ones, side by side. */
  | { readonly kind: "words" | "cut"; readonly a: string; readonly b: string } | null
export type News = "edit" | "live" | "sel" | "files" | "open" | "time"
/** Where playing goes to, and what it does there. */
export interface Run { readonly from: number; readonly to: number; readonly rate: number; readonly loop: boolean }
export interface Bitmaps { readonly a: ImageBitmap | null; readonly b: ImageBitmap | null; readonly active: 0 | 1 }

/** Which sound a change is about. */
export interface Only { readonly of: "clips" | "layers" | "audio"; readonly item: number }
export class Desk {
  view!: View
  sel: Sel = null
  /** Seconds into the video. Past either end while a finger pulls it there. */
  now = 0
  /** A moment to show without going there, while the pointer runs over the words. */
  peek: number | null = null
  /** Both sides of a cut, while one is dragged. */
  pair: Bitmaps | null = null
  readonly player: Player
  /** The cutting room: tools, tracks, marks, what's picked, and everything that's done with them. `place` puts files on tracks. */
  readonly cutter: Cutter
  private run: Run | undefined
  /** Where playing began last. */
  began = 0
  /** How loud each file is, every 10 ms. */
  readonly levels = new Map<string, Float32Array>()
  readonly facts = new Map<string, FileFacts>()
  /** What a page's own timeline shows, in seconds, while there is one. */
  shows: (() => readonly [number, number]) | undefined
  /** Files the timeline names that aren't here. */
  readonly missing = new Set<string>()
  /** What went wrong with the last change, in the core's words. */
  refused = ""
  /** Files the core asked for with the last change. */
  wants: ReadonlyArray<string> = []
  /** Brings the font that titles and captions are written in. False when it can't be had. */
  letters: () => Promise<boolean> = async () => true
  private vel = 0; private spring: Mover | null = null; private hold = ""; private holds = 0; private changes = 0; private mine = { undo: false, redo: false }
  private readonly ears = new Set<(k: News) => void>(); private readonly off: () => void; private said: Map<string, ReturnType<typeof spoken> extends Map<string, infer A> ? A : never> | undefined
  private asked: { t: number; moving: boolean } | undefined; private sent = ""; private dirty = false; private sideTurn = 0; private sideBusy = false; private sideNext: (() => void) | undefined

  /** Whatever else a hand can hold beside a change of the timeline, such as a fader. Each puts it back, and says whether there was anything. */
  readonly backs = new Set<() => boolean>()
  /** What the hand went down on, and whether its change was put back. Then it moves nothing more until it lets go. */
  private pressed: { readonly on: EventTarget | null; readonly id: number } | undefined
  spent = false
  /** While `putBack` tells what was pulled that it was let go. The hand itself is still down then. */
  private telling = false
  private listens(): () => void {
    const down = (e: PointerEvent) => { this.pressed = { on: e.target, id: e.pointerId }; this.spent = false }, lifted = (e: PointerEvent) => { if (this.pressed?.id !== e.pointerId) return; this.pressed = undefined; if (this.spent) setTimeout(() => { if (!this.pressed) { this.spent = false; this.tell("sel") } }) }
    // The system took the finger away, or somebody thought better of it: it's as if nothing had been pulled.
    const gone = (e: PointerEvent) => { if (this.telling) return; if (this.pressed?.id === e.pointerId) this.putBack(); lifted(e) }, key = (e: KeyboardEvent) => {
      // Words that are being typed are held as well, and Escape only ends the typing.
      if (e.key !== "Escape" || !this.pressed && (e.target as Element | null)?.closest?.("textarea, input:not([type=range]), [contenteditable=true]")) return; if (this.putBack()) { e.preventDefault(); e.stopImmediatePropagation() } }
    addEventListener("pointerdown", down, true); addEventListener("pointerup", lifted, true); addEventListener("pointercancel", gone, true); addEventListener("keydown", key, true)
    return () => { removeEventListener("pointerdown", down, true); removeEventListener("pointerup", lifted, true); removeEventListener("pointercancel", gone, true); removeEventListener("keydown", key, true) }
  }
  /** Puts back whatever is held, wherever that is, and says whether there was anything. What was being pulled is told that it was let go. */
  putBack(): boolean {
    let any = false; for (const f of [...this.backs]) if (f()) any = true; if (this.busy) { this.cancel(); any = true } if (!any) return false
    const p = this.pressed; this.spent = !!p; if (p) { this.telling = true; try { p.on?.dispatchEvent(new PointerEvent("pointercancel", { pointerId: p.id, bubbles: true })) } finally { this.telling = false } } this.tell("sel"); return true
  }
  private readonly unlisten: () => void
  constructor(readonly core: Core, private readonly pictures: Line<StageCalls>, private readonly sound: Line<EarsCalls>) {
    this.player = new Player(sound, pictures); this.view = viewOf(core, (src) => this.facts.get(src)?.seconds ?? 0); this.cutter = new Cutter(this); this.unlisten = this.listens()
    this.off = loop((dt) => {
      const end = this.view.seconds, was = this.now
      if (this.player.on) { this.now = this.player.now(); const r = this.run, stop = r ? r.to : end; if (r && r.rate < 0 ? this.now <= stop + 0.01 : this.now >= stop - 0.01) { this.stop(); this.now = clamp(stop, 0, end); if (r?.loop) this.roll(r); else this.tell("sel") } }
      else if (this.spring) { if (!this.spring.step(dt, 0.001)) this.spring = null; else this.now = this.spring.x }
      else if (this.vel) {
        // The same slowing down as scrolling on a phone.
        this.now += this.vel * dt; this.vel *= Math.exp(-2.1 * dt)
        if (this.now < 0 || this.now > end) { this.spring = new Spring(this.now).aim(this.now < 0 ? 0 : end, this.vel * 0.5); this.vel = 0 } else if (Math.abs(this.vel) < 0.02) this.vel = 0
      }
      if (this.dirty && (!this.hold || !this.keeps || this.keeps === "picture")) { this.dirty = false; this.send() }
      if (!this.player.on) { if (was !== this.now) this.tick(was); this.picture() } else if (this.player.rate !== 1) this.picture()
      return this.player.on || !!this.spring || !!this.vel
    }, true)
  }
  on(f: (k: News) => void) { this.ears.add(f); return () => void this.ears.delete(f) }
  tell(k: News) { for (const f of [...this.ears]) f(k); wake() }
  close() { this.unlisten(); this.off(); this.cutter.close(); this.player.close(); this.ears.clear() }

  // ---- the picture
  /** Something is held, by a finger on the text, the picture or the timeline. */
  get busy() { return this.hold !== "" }
  get moving() { return this.held || this.player.on || !!this.spring || !!this.vel }
  private held = false; /** A hand has the playhead itself, and it can be heard. */ private scrubs = false; private primed = false
  /** How many parts of the page want to hear a playhead that's dragged, as the studio's pages do. */
  heard = 0
  private picture() {
    const t = clamp(this.peek ?? this.now, 0, this.view.seconds), moving = this.moving || this.peek !== null
    if (this.asked && Math.abs(this.asked.t - t) < 1e-4 && this.asked.moving === moving) return
    this.asked = { t, moving }; this.pictures.tell("show", { t, moving })
    if (this.heard && this.held && this.scrubs && this.peek === null && scrubbing.on) { if (!this.primed) { this.primed = true; this.sound.tell("plays", this.plays()) } this.player.scrub(t) }
  }
  private send() { const text = this.core.text(); if (text === this.sent) return; this.sent = text; this.pictures.tell("timeline", { text }); this.asked = undefined }
  /** Both sides of the cut at the end of piece `p`, or before it. The newest question wins. */
  sides(a: { src: string; t: number } | null, b: { src: string; t: number } | null, active: 0 | 1, width = 640) {
    const turn = ++this.sideTurn, go = () => {
      this.sideBusy = true
      Effect.runPromise(this.pictures.ask("sides", { a: a && { file: a.src, t: a.t }, b: b && { file: b.src, t: b.t }, width })).then((x) => { if (this.hold && x) { this.pair?.a?.close(); this.pair?.b?.close(); this.pair = { ...x, active }; wake() } }, () => {}).finally(() => { this.sideBusy = false; const n = this.sideNext; this.sideNext = undefined; n?.() })
    }
    if (this.sideBusy) this.sideNext = () => { if (turn === this.sideTurn) go() }; else go()
  }

  // ---- playhead
  private tick(was: number) { const v = this.view; if (pieceAt(v, was) !== pieceAt(v, this.now)) buzz(4) }
  halt() { this.vel = 0; this.spring = null; this.stop() }
  private stop() { if (this.player.on) { this.now = clamp(this.player.now(), 0, this.view.seconds); this.player.stop(); this.asked = undefined } }
  /** The finger is on it now: everything that was moving stops where it is. */
  grab(hushed = false) { const was = this.player.on; this.halt(); this.held = true; this.scrubs = !hushed; this.primed = false; if (was) this.tell("sel"); return this.now }
  drag(t: number, size: number) { const end = this.view.seconds, was = this.now; this.now = t < 0 ? rubber(t, size) : t > end ? end + rubber(t - end, size) : t; this.tick(was); wake() }
  let(v = 0) {
    this.held = this.scrubs = false; const end = this.view.seconds
    if (this.now < 0 || this.now > end) this.spring = new Spring(this.now).aim(clamp(this.now, 0, end), v); else if (Math.abs(v) > 0.05 && !calm()) this.vel = clamp(v, -60, 60)
    this.tell("time")
  }
  seek(t: number) { this.halt(); const was = this.now; this.now = clamp(t, 0, this.view.seconds); this.tick(was); this.tell("time") }
  glide(t: number) { this.halt(); this.spring = new Glide(this.now, 300).aim(clamp(t, 0, this.view.seconds)); if (calm()) this.now = this.spring.x; wake() }
  play() {
    if (this.player.on) { this.stop(); return this.tell("sel") }
    this.roll({ from: this.now >= this.view.seconds - 0.05 ? 0 : this.now, to: this.view.seconds, rate: 1, loop: false })
  }
  /** Everything that's heard, for the worker for sound. */
  plays(): Plays { return this.sounding = { plays: this.core.sounds(), files: this.core.answer?.files ?? [], fps: this.view.fps, numbers: this.core.desk().numbers } }
  private sounding: Plays | undefined
  /** The same after a change to one sound alone. The others stay as they were, unless they make room for the clips. */
  private playsOf(only: Only | undefined): Plays {
    const had = this.sounding; if (!only || !had || only.of === "clips" && (this.view.doc.audio ?? []).some((a) => a.duck) || had.files.join() !== this.core.answer?.files.join()) return this.plays()
    return this.sounding = { ...had, plays: [...had.plays.filter((p) => p.of !== only.of || only.of !== "clips" && p.item !== only.item), ...this.core.sounds(only)], numbers: this.core.desk().numbers }
  }
  /** Plays a stretch, at any speed and in both directions. */
  roll(r: Run) {
    const end = this.view.seconds, from = clamp(r.from, 0, end), to = clamp(r.to, 0, end); if (this.player.on) this.stop(); if (Math.abs(to - from) < 0.02) return this.tell("sel")
    this.vel = 0; this.spring = null; this.now = this.began = from; this.run = { ...r, from, to }
    this.player.wake(); if (this.dirty) { this.dirty = false; this.send() }
    void this.player.play(from, to, this.plays(), r.rate); this.tell("sel")
  }
  /** What's playing. */
  get running() { return this.player.on ? this.run : undefined }
  get time() { return clamp(this.now, 0, this.view.seconds) }

  // ---- what's chosen
  select(sel: Sel) { this.sel = sel; this.tell("sel") }
  clip(id: string): Clip | undefined { return this.view.clips.find((c) => c.id === id) }
  layer(id: string): Layer | undefined { return this.view.layers.find((l) => l.id === id) }
  /** Whether there is this piece of audio, or any music without a name. */
  private sounds(id?: string) { return id === undefined ? !!this.view.music : (this.view.doc.audio ?? []).some((a, i) => a.id === id || `audio[${i}]` === id) }
  get chosen(): Clip | undefined { const s = this.sel; return s?.kind === "clip" ? this.clip(s.id) : undefined }
  /** The rows of the text that are chosen. Those of a clip when a clip is. */
  range(): readonly [number, number] | null {
    const s = this.sel, v = this.view
    if (s?.kind === "words" || s?.kind === "cut") { const a = v.rows.get(s.a), b = v.rows.get(s.b); return a === undefined || b === undefined ? null : [Math.min(a, b), Math.max(a, b)] }
    const c = this.chosen; if (!c) return null
    let a = -1, b = -1; for (let i = 0; i < v.words.length; i++) { const w = v.words[i]!; if (w.clip === c.index && w.at) { if (a < 0) a = i; b = i } }
    return a < 0 ? null : [a, b]
  }
  private check() { const s = this.sel; if (s?.kind === "clip" && !this.clip(s.id) || s?.kind === "layer" && !this.layer(s.id) || s?.kind === "music" && !this.sounds(s.id) || (s?.kind === "words" || s?.kind === "cut") && !this.range()) this.sel = null }
  /** The words of each recording as they were said. They only change with a transcript, not with an edit. */
  spoken(src: string) { return (this.said ??= spoken(this.view)).get(src) }

  // ---- changing things
  get canUndo() { return this.mine.undo }
  get canRedo() { return this.mine.redo }
  /** What can be taken back is the core's to say. Changes of others are theirs to undo. */
  count() { const all = this.core.past().filter((p) => p.who === "me"); this.mine = { undo: all.some((p) => !p.undone), redo: all.some((p) => p.undone) } }
  /** Goes up with every change. */
  revision = 0
  private taken(a: Answer): boolean {
    this.wants = a.wants; if (!a.ok) { this.refused = a.errors[0]?.message ?? ""; return false }
    this.refused = ""; this.revision++; const before = this.view; this.view = viewOf(this.core, (src) => this.facts.get(src)?.seconds ?? 0, before); this.dirty = true
    if (before.words.length !== this.view.words.length || before.recordings !== this.view.recordings) this.said = undefined
    return true
  }
  /** Whether a change is about something on a locked track. Then it isn't made, and `refused` says why. */
  private barred(steps: ReadonlyArray<Step>) { const why = this.cutter.barred(steps); if (!why) return false; this.refused = why; this.tell("sel"); return true }
  /** Makes a change and keeps the playhead on the same picture. False when the core refused it. */
  edit(steps: ReadonlyArray<Step>, o: { sel?: Sel; at?: number; together?: string } = {}): boolean {
    if (!steps.length || this.barred(steps)) return false
    this.halt(); const here = fileTime(this.view, this.time), t = this.time, a = this.core.do(steps, { together: this.hold || o.together || `s${++this.changes}` })
    if (!this.taken(a)) { this.tell("sel"); return false }
    this.count(); this.now = clamp(o.at ?? (here ? timeOf(this.view, here.src, here.t, t) : t), 0, this.view.seconds)
    if (o.sel !== undefined) this.sel = o.sel
    this.check(); this.tell("edit"); return true
  }
  /** What changes while it plays on: only the mixing desk, or the sounds too. */
  private only: Only | undefined; private keeps: "" | "mix" | "sound" | "picture" = ""; private told = 0; private lately = false
  /** Lets the change be heard, the newest one some thirty times a second. */
  private hears() {
    if (!this.player.on || !this.keeps || this.keeps === "picture") return
    const all = this.keeps === "sound", wait = this.told + (all ? 90 : 25) - performance.now(); if (this.lately) return
    const go = () => { this.lately = false; this.told = performance.now(); if (this.player.on) this.player.change(all ? this.playsOf(this.only) : { plays: [], files: [], fps: this.view.fps, numbers: this.core.desk().numbers }, all) }
    if (wait <= 0) go(); else { this.lately = true; setTimeout(go, wait) }
  }
  /** While something is held, all its changes count as one. With `mix` or `sound`, for changes to the desk alone or to the sounds, it plays on, and with `picture` too, for colours. `live` makes the next one, `commit` lets go. */
  begin(while_?: "mix" | "sound" | "picture", only?: Only) { if (this.spent) return; this.only = only; this.keeps = while_ ?? ""; if (!while_) this.halt(); this.hold = `h${++this.holds}`; this.held = true; this.scrubs = false; this.changedNow = false }
  private changedNow = false
  live(steps: ReadonlyArray<Step>, at?: (v: View) => number): boolean {
    if (this.spent || !steps.length || this.barred(steps) || !this.taken(this.core.do(steps, { together: this.hold }))) return false
    this.changedNow = true; if (at) this.now = clamp(at(this.view), 0, this.view.seconds); this.hears(); this.tell("live"); return true
  }
  commit() {
    if (this.changedNow) this.count()
    this.hold = ""; this.changedNow = false; this.pair?.a?.close(); this.pair?.b?.close(); this.pair = null; this.now = clamp(this.now, 0, this.view.seconds); this.asked = undefined; this.check(); this.let(0); this.tell("edit")
  }
  /** Lets go as if nothing had been held. */
  cancel() { if (this.changedNow) this.taken(this.core.letGo(this.hold)); this.hears(); this.changedNow = false; this.commit() }
  private back(redo: boolean) {
    this.halt(); const here = fileTime(this.view, this.time), t = this.time, a = redo ? this.core.redo() : this.core.undo(); if (!this.taken(a)) return
    this.count(); this.now = clamp(here && !this.cutter.on ? timeOf(this.view, here.src, here.t, t) : t, 0, this.view.seconds); this.check(); this.tell("edit")
  }
  /** While something is held, both only put that back. */
  undo() { if (!this.putBack() && this.canUndo) this.back(false) }
  redo() { if (!this.putBack() && this.canRedo) this.back(true) }

  /** The steps that cut the words of these rows, or bring them back. */
  striking(a: number, b: number) { return this.each(a, b, "strike", (w) => !!w.at) }
  restoring(a: number, b: number) { return this.each(a, b, "restore", (w) => !w.at) }
  private each(a: number, b: number, how: "strike" | "restore", which: (w: View["words"][number]) => boolean): ReadonlyArray<Step> {
    const rows: number[] = []; for (let i = a; i <= b; i++) if (which(this.view.words[i]!)) rows.push(i)
    return stretchesOf(this.view, rows).map((x) => step[how](x.src, x.words, x.clip))
  }
  /** Puts a clip elsewhere in the row. What hangs on it goes with it. */
  carrying(id: string, to: number): ReadonlyArray<Step> {
    const v = this.view, i = v.clips.findIndex((c) => c.id === id); if (i < 0 || i === to) return []
    const own = v.pieces.flatMap((p, k) => p.clip.index === i ? [k] : []), before = v.clips[to < i ? to : to + 1], at = before ? v.pieces.findIndex((p) => p.clip.index === before.index) : v.pieces.length
    return own.length && at >= 0 ? [step.carry(own[0]!, own[own.length - 1]!, at)] : []
  }
  removing(c: Clip): ReadonlyArray<Step> { return [step.remove(c.address, ...this.view.layers.filter((l) => l.json.clip === c.id).map((l) => l.address))] }
  splitHere() { return this.edit([step.split(this.time)]) }
  /** Loads the same timeline again, with everything that was done to it: what the core knows about the files has changed. */
  reload() { if (this.busy) { const off = this.on((k) => { if (k === "edit" && !this.busy) { off(); this.reload() } }); return } if (this.core.load(this.core.text(), { past: this.core.log() }).ok) this.refresh() }
  /** Works the view out again without a change, once what's in the files is known. */
  refresh() { this.view = viewOf(this.core, (src) => this.facts.get(src)?.seconds ?? 0); this.said = undefined }
  /** A file came back: the picture is drawn again. */
  again() { this.sent = ""; this.dirty = true; wake() }
  piece(p: Piece) { return this.view.pieces.find((q) => q.key === p.key) }
}

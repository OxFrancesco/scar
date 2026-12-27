// The pictures a frame needs. A draw list names files and seconds; each stretch of a file that plays has a decoder of its own (a lane), so cuts,
// split screens and transitions have theirs ready before they start.

import type { Picture } from "../../../draw/draw.ts"
import { drop, type Reader } from "../../src/reader.ts"
import type { Source } from "../../src/source.ts"

/** `file` is the name the timeline has for it. Numbers of files change with an edit. */
export interface Need { readonly file: string; readonly t: number }
export interface Photo { readonly photo: ImageBitmap }
export type Material = Source | Photo

interface Lane { file: string; reader: Reader; /** The second it was last asked for. */ t: number; shown: VideoFrame | undefined; next: VideoFrame | undefined; /** Frame of the video it's meant for, while it waits. */ due: number; used: number; busy: Promise<void> | undefined; wrong: unknown }

const phone = typeof navigator !== "undefined" && /Android|iPhone|iPad/.test(navigator.userAgent)
/** Decoders at once. A 4K one takes 100 MB and more on a phone, and the video chip has room for only a few. */
export const LANES = phone ? 3 : 6
/** How far apart two moments may be for the same decoder to go on, in seconds. */
const REACH = 0.6

export class Footage {
  readonly #lanes: Lane[] = []
  #turn = 0

  /** `ahead` is how many decoded pictures a lane keeps ready: 1 for single frames. */
  constructor(private readonly material: (file: string) => Material | undefined, private readonly ahead: number, private readonly most = LANES) {}

  #photo(file: string): Picture | undefined {
    const m = this.material(file)
    return m && "photo" in m ? { image: m.photo, width: m.photo.width, height: m.photo.height, key: `${file} photo` } : undefined
  }
  #picture(l: Lane): Picture | undefined {
    const m = this.material(l.file)
    if (!l.shown || !m || "photo" in m) return undefined
    const { width, height, rotation } = m.facts
    return { image: l.shown, width, height, turn: rotation, key: `${l.file} ${l.shown.timestamp}` }
  }

  /** The lane that gets to `n` soonest, apart from those that serve this turn already. */
  #near(n: Need) {
    let best: Lane | undefined
    for (const l of this.#lanes) if (l.file === n.file && l.used !== this.#turn && l.wrong === undefined && l.t <= n.t + 1e-3 && n.t - l.t < REACH && (!best || l.t > best.t)) best = l
    return best
  }
  /** A lane for something new: one nobody needs any more, or another decoder while there's room. */
  #fresh(n: Need, due: number): Lane | undefined {
    const m = this.material(n.file)
    if (!m || "photo" in m) return undefined
    const idle = this.#lanes.filter((l) => l.used < this.#turn - 1 && l.due < 0 && !l.busy).sort((a, b) => a.used - b.used)
    let l = idle.find((x) => x.file === n.file)
    if (!l && this.#lanes.length >= this.most) {
      const old = idle[0]
      if (!old) return undefined
      this.#close(old)
    }
    if (l) { drop(l.shown); drop(l.next); l.shown = l.next = undefined; l.wrong = undefined; l.used = -1 }
    else { l = { file: n.file, reader: m.reader(this.ahead), t: n.t, shown: undefined, next: undefined, due, used: -1, busy: undefined, wrong: undefined }; this.#lanes.push(l) }
    l.t = n.t; l.due = due
    return l
  }
  #close(l: Lane) { this.#lanes.splice(this.#lanes.indexOf(l), 1); drop(l.shown); drop(l.next); l.reader.close() }

  /** Exactly these pictures, several at once. They stay valid until the next call. */
  async exact(needs: ReadonlyArray<Need>, signal?: AbortSignal): Promise<Map<Need, Picture>> {
    this.#turn++
    const out = new Map<Need, Picture>()
    const taken = new Map<Need, Lane>()
    const take = (n: Need, l: Lane | undefined) => { if (l) { l.used = this.#turn; l.due = -1; taken.set(n, l) } }
    for (const n of needs) { const photo = this.#photo(n.file); if (photo) out.set(n, photo); else take(n, this.#near(n)) }
    // What's left takes the closest decoder of its file, and only then another one.
    for (const n of needs) if (!out.has(n) && !taken.has(n)) take(n, this.#lanes.filter((l) => l.file === n.file && l.used !== this.#turn).sort((a, b) => Math.abs(a.t - n.t) - Math.abs(b.t - n.t))[0] ?? this.#fresh(n, -1))
    await Promise.all([...taken].map(async ([n, l]) => {
      const f = await l.reader.at(n.t, signal)
      drop(l.shown); drop(l.next); l.next = undefined; l.shown = f; l.t = n.t; l.wrong = undefined
      const p = this.#picture(l)
      if (p) out.set(n, p)
    }))
    return out
  }

  /** Gets a stretch ready that begins at frame `due`. False when all decoders are in use. */
  prepare(n: Need, due: number): boolean {
    if (this.#photo(n.file) || this.#lanes.some((l) => l.file === n.file && l.due === due && Math.abs(l.t - n.t) < 1e-3)) return true
    const l = this.#fresh(n, due)
    if (!l) return false
    this.#start(l, n.t)
    return true
  }
  #start(l: Lane, t: number) {
    const mine = l.busy = l.reader.at(t).then((f) => { drop(l.shown); l.shown = f }, (e) => { l.wrong = e }).finally(() => { if (l.busy === mine) l.busy = undefined })
  }

  /** What's decoded by now for frame `n`, without waiting. `late` says that a picture is behind its moment. */
  now(needs: ReadonlyArray<Need>, n: number): { pictures: Map<Need, Picture>; late: boolean } {
    this.#turn++
    const pictures = new Map<Need, Picture>()
    let late = false
    for (const need of needs) {
      const photo = this.#photo(need.file)
      if (photo) { pictures.set(need, photo); continue }
      const waiting = this.#lanes.find((l) => l.file === need.file && l.due >= 0 && l.due <= n && l.used !== this.#turn && need.t - l.t < REACH && need.t >= l.t - 1e-3)
      const l = waiting ?? this.#near(need) ?? this.#fresh(need, -1)
      if (!l) { late = true; continue }
      if (l.used < 0 && !l.busy && !l.shown) this.#start(l, need.t)
      l.used = this.#turn; l.due = -1; l.t = need.t
      if (l.wrong !== undefined) { late = true; continue }
      const want = need.t * 1e6 + 100
      while (l.shown && (l.next ??= l.reader.take(need.t)) && l.next.timestamp <= want) { drop(l.shown); l.shown = l.next; l.next = undefined }
      const p = this.#picture(l)
      if (p) pictures.set(need, p)
      if (!l.shown || !l.reader.ended && !l.next && want - l.shown.timestamp > (l.shown.duration ?? 33333) + 2000) late = true
    }
    return { pictures, late }
  }

  /** The first thing that went wrong in a decoder, once. */
  get wrong() { for (const l of this.#lanes) if (l.wrong !== undefined) { const w = l.wrong; this.#close(l); return w } return undefined }
  get lanes() { return this.#lanes.length }
  /** Lets go of lanes that wait for something that won't come, as after an edit. */
  settle() { for (const l of this.#lanes) if (l.due >= 0) l.due = -1 }
  /** Closes the decoders of one file, or all. */
  close(file?: string) { for (const l of [...this.#lanes]) if (file === undefined || l.file === file) this.#close(l) }
}

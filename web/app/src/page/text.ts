// The video as a text. Strike words and they're gone from it; pull the ends of a strike or of a clip to change a cut.
// It shares the desk with the timeline, so both always stand at the same moment and have the same thing chosen.
// Only parts that changed are written again: with an hour of talk that is the difference between a frame and four.
import type { Desk, News } from "./desk.ts"
import { Glide, Speed, Spring, buzz, clamp, loop, wake } from "./feel.ts"
import { step } from "../../../core/core.ts"
import { trimTo } from "./timeline.ts"
import { type View, breaks, timeOf } from "./view.ts"

/** What stands in a part: a word, a mark where something was cut, or something that lies over the picture. */
type Token = { readonly k: "word"; readonly row: number; readonly cut: boolean } | { readonly k: "mark"; readonly a: number; readonly b: number; readonly open: boolean } | { readonly k: "chip"; readonly id: string }
interface Part { readonly key: string; readonly first: number; readonly last: number; readonly tokens: ReadonlyArray<Token>; readonly print: string }
interface Kept { readonly el: HTMLElement; print: string; part: Part }
export interface Floating { readonly x: number; readonly y: number }
export interface Options { readonly grip: string; readonly onLayer: (id: string) => void; readonly onWord: () => void; readonly onFloat: (f: Floating | null) => void }

const el = (tag: string, className: string, attrs: Record<string, string> = {}) => { const e = document.createElement(tag); e.className = className; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e }

export class TextPage {
  private readonly page = el("div", "page"); private readonly doc = el("div", "doc"); private readonly grips = [el("div", "grip-drop from"), el("div", "grip-drop to")] as const
  private kept = new Map<string, Kept>(); private parts: ReadonlyArray<Part> = []; private spans = new Map<string, HTMLElement>()
  private cur: HTMLElement | null = null; private was = -1; private marked: ReadonlyArray<HTMLElement> = []; private rects: Array<{ row: number; r: DOMRect }> = []
  private dragging = false; private handling = false; private written = ""; private all = false; private readonly roll = new Glide(0); private readonly ends: Array<() => void> = []; private broken = new Map<string, Set<number>>()

  constructor(private readonly d: Desk, host: HTMLElement, private readonly o: Options) {
    this.page.append(this.doc, ...this.grips); host.append(this.page)
    this.ends.push(d.on((k) => this.hear(k))); this.words(); this.grips.forEach((g, i) => this.pull(g, i as 0 | 1))
    for (const k of ["wheel", "pointerdown"]) this.page.addEventListener(k, () => this.roll.jump(this.page.scrollTop), { passive: true })
    this.page.addEventListener("scroll", () => { if (this.floating) this.float() }, { passive: true })
    this.ends.push(loop((dt) => { const rolling = this.roll.step(dt); if (rolling) this.page.scrollTop = this.roll.x; if (d.time !== this.was) { this.was = d.time; this.follow() } return rolling }))
    const size = new ResizeObserver(() => this.settle()); size.observe(this.page); this.ends.push(() => size.disconnect())
    this.write(); this.mark()
  }
  close() { clearTimeout(this.due); for (const f of this.ends) f(); this.page.remove(); this.o.onFloat(null) }
  private hear(k: News) { if (k === "open") this.broken.clear(); if (k === "edit" || k === "open") { clearTimeout(this.due); this.due = 0; this.write() } else if (k === "live") { if (this.handling) this.strikes(); else return this.soon() } else if (k === "sel" && !this.d.busy && !this.dragging && this.wanted() !== this.written) this.write(); if (k !== "time" && k !== "files") this.mark() }
  /** While something is dragged in the timeline, the text follows ten times a second. */
  private soon() { if (!this.due) this.due = window.setTimeout(() => { this.due = 0; this.write(); this.mark() }, 100) }
  private due = 0
  /** Struck words stand in the text, or hide behind their marks. */
  showAll(on: boolean) { if (this.all === on) return; this.all = on; this.write(); this.mark() }

  // ---- following the playhead
  private follow() {
    const v = this.d.view, t = this.d.time + 0.04; let best = -1; for (let i = 0; i < v.words.length; i++) { const w = v.words[i]!; if (!w.at) continue; if (w.at.start > t) break; best = i }
    const e = best < 0 ? null : this.spans.get(v.keys[best]!) ?? null; if (e === this.cur) return
    for (const x of this.doc.querySelectorAll(".now")) if (x !== e) x.classList.remove("now"); e?.classList.add("now"); this.cur = e; if (e && !this.dragging && !this.handling) this.show(e)
  }
  /** Rolls to the spoken word when it's leaving, whoever moved the playhead. */
  private show(e: HTMLElement) {
    const r = e.getBoundingClientRect(), b = this.page.getBoundingClientRect(), y = r.top - b.top + (this.roll.still ? 0 : this.page.scrollTop - this.roll.to), low = Math.min(b.height * 0.3, 90); if (y > 24 && y < b.height - low - r.height) return
    const to = clamp(this.page.scrollTop + r.top - b.top - b.height * 0.32, 0, this.page.scrollHeight - b.height); if (this.roll.still) this.roll.jump(this.page.scrollTop); if (Math.abs(to - this.page.scrollTop) > b.height * 3) this.roll.jump(this.page.scrollTop = to); else this.roll.aim(to); wake()
  }
  private settle() { if (this.cur) this.show(this.cur); this.mark() }

  // ---- writing
  private wanted() { const s = this.d.sel; return s?.kind === "cut" ? `cut ${s.a}` : s?.kind === "clip" ? `clip ${s.id}` : "" }
  /** Splits the text into parts. The breaks hang on the recording, so an edit moves no part that it doesn't touch. */
  private plan(v: View): ReadonlyArray<Part> {
    const d = this.d, out: Part[] = [], range = d.range(), cutSel = d.sel?.kind === "cut" ? range : null, clipSel = d.chosen ? range : null; this.written = this.wanted()
    const chips = v.layers.filter((l) => l.kind === "title" || l.kind === "picture").sort((a, b) => a.start - b.start); let chip = 0, tokens: Token[] = [], print = "", first = 0, prev = -1, key = ""; const used = new Set<string>()
    const add = (t: Token, p: string) => { tokens.push(t); print += p }, end = (last: number) => { if (!tokens.length) return; let k = key; for (let n = 2; used.has(k); n++) k = `${key}#${n}`; used.add(k); out.push({ key: k, first, last, tokens, print }); tokens = []; print = "" }
    /** The last row of the part that starts here, when nothing in it is left. */
    const wholly = (i: number) => {
      if (this.all || clipSel) return -1; const a = v.words[i]!, at = this.breaksOf(v, a.recording); let k = i
      for (; k < v.words.length; k++) { const w = v.words[k]!; if (k > i && (w.recording !== a.recording || w.word !== v.words[k - 1]!.word + 1 || at.has(w.word))) break; if (w.at) return -1 }
      return cutSel && cutSel[0] < k && cutSel[1] >= i ? -1 : k - 1
    }
    for (let i = 0; i < v.words.length;) {
      const w = v.words[i]!, src = v.recordings[w.recording]!, p = v.words[prev], at = this.breaksOf(v, w.recording)
      if (!p || p.recording !== w.recording || w.word < p.word || w.word > p.word + 1 && w.at || at.has(w.word) && !(tokens.length && wholly(i) >= 0)) { end(i - 1); first = i; key = `${src.src} ${w.word}` }
      if (w.at) {
        while (chip < chips.length && chips[chip]!.start < w.at.end) { const l = chips[chip++]!; add({ k: "chip", id: l.id }, `<${l.id} ${l.kind} ${l.text}>`) }
        // Two clips that meet without anything missing between them still have a cut there.
        if (p?.at && tokens.length && p.clip !== w.clip) add({ k: "mark", a: -1, b: -1, open: false }, "|")
        add({ k: "word", row: i, cut: false }, `${v.keys[i]} `); prev = i++; continue
      }
      let j = i; while (j + 1 < v.words.length && !v.words[j + 1]!.at && v.words[j + 1]!.recording === w.recording && v.words[j + 1]!.word === v.words[j]!.word + 1 && !at.has(v.words[j + 1]!.word)) j++
      // What's cut to the end of its part takes the parts after it along that are cut as a whole.
      for (let e = j + 1; e < v.words.length && at.has(v.words[e]!.word) && (e = wholly(e)) >= 0; e++) j = e
      const open = !!cutSel && cutSel[0] <= j && cutSel[1] >= i || !!clipSel && (i === clipSel[1] + 1 || j === clipSel[0] - 1 || i > clipSel[0] && j < clipSel[1])
      if (this.all || open) for (let k = i; k <= j; k++) add({ k: "word", row: k, cut: true }, `-${v.keys[k]} `); else add({ k: "mark", a: i, b: j, open: false }, `[${v.keys[i]}-${v.keys[j]}]`)
      prev = j; i = j + 1
    }
    end(v.words.length - 1); return out
  }
  private breaksOf(v: View, recording: number) { const r = v.recordings[recording]!, key = `${r.src} ${r.transcript}`; let b = this.broken.get(key); if (!b) this.broken.set(key, b = breaks(this.d.spoken(r.src) ?? [], r.texts)); return b }
  private write() {
    const v = this.d.view, parts = this.plan(v), next = new Map<string, Kept>(); this.cur = null; this.was = -1; this.parts = parts
    let here: ChildNode | null = this.doc.firstChild
    for (const p of parts) {
      let k = this.kept.get(p.key); if (!k) k = { el: this.shell(p.key), print: "", part: p }; else this.kept.delete(p.key)
      if (k.print !== p.print) { this.fill(k.el.querySelector("p")!, p, v); k.print = p.print } k.part = p; next.set(p.key, k)
      if (here === k.el) here = here.nextSibling; else this.doc.insertBefore(k.el, here)
    }
    for (const old of this.kept.values()) { for (const s of old.el.querySelectorAll<HTMLElement>("[data-w]")) if (this.spans.get(s.dataset.w!) === s) this.spans.delete(s.dataset.w!); old.el.remove() } this.kept = next; wake()
  }
  private shell(key: string) { const s = el("section", ""), g = el("button", "grip", { type: "button", "aria-label": "Move paragraph" }); g.innerHTML = this.o.grip; s.append(g, document.createElement("p")); this.lift(g, key); return s }
  private fill(p: HTMLElement, part: Part, v: View) {
    const kids: Array<Node | string> = []; for (const s of p.querySelectorAll<HTMLElement>("[data-w]")) if (this.spans.get(s.dataset.w!) === s) this.spans.delete(s.dataset.w!)
    for (const t of part.tokens) {
      if (t.k === "word") { const key = v.keys[t.row]!, e = el("span", t.cut ? "w gone" : "w", { "data-w": key }); e.textContent = v.words[t.row]!.text; this.spans.set(key, e); kids.push(e, " ") }
      else if (t.k === "mark") { const words = t.a < 0 ? "" : v.words.slice(t.a, t.b + 1).map((w) => w.text).join(" "), e = el(t.a < 0 ? "i" : "button", `join${t.a < 0 ? "" : " more"}`, t.a < 0 ? { "aria-hidden": "true" } : { type: "button", "aria-label": `Cut: ${words}`, title: words.length > 90 ? `${words.slice(0, 90)}…` : words, "data-a": v.keys[t.a]!, "data-b": v.keys[t.b]! }); kids.push(e, " ") }
      else { const l = this.d.layer(t.id); if (!l) continue; const name = l.kind === "title" ? l.text : l.text.replace(/^.*\//, "").replace(/\.\w+$/, ""), e = el("button", "chip", { type: "button", "data-layer": l.id }); e.textContent = name || "Title"; kids.push(e, " ") }
    }
    p.replaceChildren(...kids)
  }
  /** While an end is pulled only the words' state changes, so nothing on the page moves. */
  private strikes() { const v = this.d.view; for (const [key, e] of this.spans) { const i = v.rows.get(key); if (i !== undefined) e.classList.toggle("gone", !v.words[i]!.at) } }

  // ---- what's chosen
  private mark() {
    const d = this.d, v = d.view, r = d.range(), s = d.sel, now: HTMLElement[] = []
    if (r && (s?.kind === "words" || s?.kind === "cut" || s?.kind === "clip")) for (let i = r[0]; i <= r[1]; i++) { const e = this.spans.get(v.keys[i]!); if (e && (s.kind !== "clip" || v.words[i]!.at)) now.push(e) }
    if (s?.kind === "layer") { const c = this.doc.querySelector<HTMLElement>(`[data-layer="${CSS.escape(s.id)}"]`); if (c) now.push(c) }
    const keep = new Set(now); for (const e of this.marked) if (!keep.has(e)) e.classList.remove("sel"); for (const e of now) e.classList.add("sel"); this.marked = now
    const words = now.filter((e) => e.dataset.w), a = words[0], b = words[words.length - 1], box = this.page.getBoundingClientRect(), at = (e: HTMLElement, right: boolean) => { const q = e.getClientRects(), z = right ? q[q.length - 1] : q[0]; return z && { x: (right ? z.right : z.left) - box.left, y: z.top - box.top + this.page.scrollTop, h: z.height } }
    const spots = [a && at(a, false), b && at(b, true)]; this.spot = spots[0] && (s?.kind === "words" || s?.kind === "cut") ? { x: spots[1] && Math.abs(spots[1].y - spots[0].y) < 4 ? (spots[0].x + spots[1].x) / 2 : spots[0].x + 80, y: spots[0].y } : null
    this.grips.forEach((g, i) => { const q = spots[i]; g.classList.toggle("on", !!q); if (q) { g.style.transform = `translate(${q.x}px, ${q.y}px)`; g.style.setProperty("--tall", `${q.h}px`) } }); this.float()
  }
  private spot: { x: number; y: number } | null = null; private floating = false
  private float() { const s = this.handling || this.dragging ? null : this.spot, y = s ? s.y - this.page.scrollTop : 0; this.floating = !!this.spot; this.o.onFloat(s && y > 10 && y < this.page.clientHeight ? { x: s.x, y } : null) }

  // ---- fingers on the text
  private measure() { this.rects = []; const v = this.d.view, b = this.page.getBoundingClientRect(); for (const k of this.kept.values()) { const q = k.el.getBoundingClientRect(); if (q.bottom < b.top - 400 || q.top > b.bottom + 400) continue; for (const e of k.el.querySelectorAll<HTMLElement>("[data-w]")) { const row = v.rows.get(e.dataset.w!); if (row !== undefined) for (const r of e.getClientRects()) this.rects.push({ row, r }) } } }
  private near(x: number, y: number) { let best = -1, bd = 1e9, after = false; for (const { row, r } of this.rects) { const dy = Math.max(r.top - y, 0, y - r.bottom), dx = Math.max(r.left - x, 0, x - r.right), q = dy * 40 + dx; if (q < bd) { bd = q; best = row; after = x > (r.left + r.right) / 2 } } return { row: best, after } }
  private words() {
    const d = this.d, doc = this.doc; let id = -1, key0 = "", x0 = 0, y0 = 0, moved = false, touch = false
    const of = (e: globalThis.Event) => (e.target as Element).closest<HTMLElement>("[data-w]"), time = (row: number) => { const w = d.view.words[row]!; return w.at ? w.at.start + 0.04 : timeOf(d.view, d.view.recordings[w.recording]!.src, w.from, d.time) }
    doc.addEventListener("pointerdown", (e) => { if (e.button || (e.target as Element).closest("button")) return; touch = e.pointerType !== "mouse"; moved = false; x0 = e.clientX; y0 = e.clientY; key0 = of(e)?.dataset.w ?? ""; id = e.pointerId; if (!touch) { e.preventDefault(); d.peek = null } if (key0 || !touch) this.measure() })
    doc.addEventListener("pointermove", (e) => {
      const v = d.view
      if (id < 0) { const w = e.pointerType === "mouse" && !d.player.on ? of(e) : null, row = w && !w.classList.contains("gone") ? v.rows.get(w.dataset.w!) : undefined, t = row === undefined ? null : time(row); if (t !== d.peek) { d.peek = t; wake() } return }
      if (e.pointerId !== id || !key0) return
      if (!moved) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < (touch ? 8 : 4)) return; moved = true; this.dragging = true; d.halt(); try { doc.setPointerCapture(id) } catch { /* It was lifted already. */ } }
      const n = this.near(e.clientX, e.clientY), row0 = v.rows.get(key0); if (n.row < 0 || row0 === undefined) return; const a = v.keys[Math.min(row0, n.row)]!, b = v.keys[Math.max(row0, n.row)]!
      if (d.sel?.kind !== "words" || d.sel.a !== a || d.sel.b !== b) { if (touch) buzz(3); d.now = time(n.row); d.select({ kind: "words", a, b }) }
    })
    doc.addEventListener("pointerleave", () => { if (d.peek !== null) { d.peek = null; wake() } })
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return; id = -1; const was = this.dragging; this.dragging = false; if (was || moved || e.type === "pointercancel") return this.mark()
      if (!key0) { if (d.sel) d.select(null); return } const v = d.view, row = v.rows.get(key0); if (row === undefined) return
      if (!v.words[row]!.at) return this.openCut(row)
      const same = d.sel?.kind === "words" && d.sel.a === key0 && d.sel.b === key0; d.seek(time(row) - 0.02); d.select(same ? null : { kind: "words", a: key0, b: key0 })
    }
    doc.addEventListener("pointerup", end); doc.addEventListener("pointercancel", end)
    doc.addEventListener("dblclick", (e) => { const w = of(e); if (w) { d.select({ kind: "words", a: w.dataset.w!, b: w.dataset.w! }); this.o.onWord() } })
    doc.addEventListener("click", (e) => {
      const chip = (e.target as Element).closest<HTMLElement>(".chip"), l = chip && d.layer(chip.dataset.layer!); if (l) { d.select({ kind: "layer", id: l.id }); d.glide(l.start + Math.min(0.8, (l.end - l.start) / 2)); return this.o.onLayer(l.id) }
      const j = (e.target as Element).closest<HTMLElement>(".join.more"), row = j && d.view.rows.get(j.dataset.a!); if (row !== null && row !== undefined) this.openCut(row)
    })
  }
  /** Chooses the whole cut a struck word belongs to. */
  private openCut(row: number) {
    const d = this.d, v = d.view, next = (i: number, by: 1 | -1) => { const w = v.words[i], x = v.words[i + by]; return !!w && !!x && !x.at && x.recording === w.recording && x.word === w.word + by }; let a = row, b = row; while (next(a, -1)) a--; while (next(b, 1)) b++
    const w = v.words[a]!; if (d.sel?.kind === "cut" && d.sel.a === v.keys[a]) return d.select(null); d.seek(timeOf(v, v.recordings[w.recording]!.src, w.from, d.time)); d.select({ kind: "cut", a: v.keys[a]!, b: v.keys[b]! }); buzz(4)
  }
  /** The two drops at the ends of what's chosen: words to choose, a cut to change, or a clip to trim. */
  private pull(g: HTMLElement, side: 0 | 1) {
    const d = this.d
    g.addEventListener("pointerdown", (e) => {
      const s0 = d.sel, r0 = d.range(); if (e.button || !s0 || !r0) return; e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); this.measure(); this.handling = true; this.float(); this.page.classList.add("pulling"); d.halt()
      const top = g.getBoundingClientRect().top, dy = e.clientY - top - 14, end = side ? "out" as const : "in" as const; let last = -1; if (s0.kind !== "words") d.begin()
      const mv = (m: PointerEvent) => {
        const n = this.near(m.clientX, m.clientY - dy), v = d.view; if (n.row < 0) return; const k = n.row + (n.after ? 1 : 0); if (k === last) return; last = k; buzz(3)
        if (s0.kind === "words") { const r = d.range()!, a = side ? r[0] : Math.min(r[1], k), b = side ? Math.max(r[0], k - 1) : r[1]; const w = v.words[side ? b : a]!; if (w.at) d.now = w.at.start + 0.04; d.select({ kind: "words", a: v.keys[a]!, b: v.keys[b]! }); return }
        if (s0.kind === "cut") {
          // Further out strikes more words, back in brings them back.
          const a = side ? r0[0] : Math.min(k, r0[1]), b = side ? Math.max(k - 1, r0[0]) : r0[1]
          const lo = Math.min(a, r0[0]), hi = Math.max(b, r0[1]), ok = d.live([...(a <= b ? d.striking(a, b) : []), ...(a > lo ? d.restoring(lo, a - 1) : []), ...(b < hi ? d.restoring(b + 1, hi) : [])], (v) => { const w = v.words[Math.min(b + 1, v.words.length - 1)]!; return w.at ? w.at.start : d.now })
          if (ok) { const v = d.view; d.sel = { kind: "cut", a: v.keys[a]!, b: v.keys[Math.max(a, b)]! }; const p = v.words[a - 1], q = v.words[b + 1]; d.sides(p?.at ? { src: v.recordings[p.recording]!.src, t: p.to } : null, q?.at ? { src: v.recordings[q.recording]!.src, t: q.from } : null, side) } return
        }
        const c = d.chosen, all = c ? v.pieces.filter((p) => p.clip.id === c.id) : [], p = side ? all[all.length - 1] : all[0], w = v.words[side ? k - 1 : k]; if (!c || !p || !w || v.recordings[w.recording]!.src !== c.src) return
        const words = d.spoken(c.src), prev = words?.[w.word - 1]?.to ?? 0, next = words?.[w.word + 1]?.from ?? w.to + 1, t = side ? w.to + Math.min(0.14, (next - w.to) / 2) : w.from - Math.min(0.1, (w.from - prev) / 2)
        if (side ? t > p.from + 0.1 : t < p.to - 0.1) { trimTo(d, p, end, t); const q = d.piece(p); if (q) d.now = side ? q.end - 0.03 : q.start }
      }
      const up = () => { g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); this.handling = false; this.page.classList.remove("pulling"); if (s0.kind !== "words") d.commit(); else this.mark() }
      g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up)
    })
  }

  // ---- moving a part of the talk
  private lift(grip: HTMLElement, key: string) {
    const d = this.d
    grip.addEventListener("pointerdown", (e) => {
      const from = this.parts.findIndex((p) => p.key === key), me = this.kept.get(key)?.el; if (e.button || from < 0 || !me) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); d.select(null); d.halt()
      const scroll = this.page, y0 = e.clientY, speed = new Speed(), before = me.getBoundingClientRect().top; let to = from, y = 0, py = y0, home: Spring | null = null; this.doc.classList.add("moving"); me.classList.add("held")
      // Every part folds to two lines, and the one that's held stays under the finger.
      scroll.scrollTop += me.getBoundingClientRect().top - before; const shift = before - me.getBoundingClientRect().top, s0 = scroll.scrollTop, els = this.parts.map((p) => this.kept.get(p.key)!.el), tops = els.map((x) => { const r = x.getBoundingClientRect(); return { t: r.top + s0, h: r.height } }), gap = parseFloat(getComputedStyle(this.doc).rowGap) || 0, mine = tops[from]!, end = tops[tops.length - 1]!; buzz(12)
      const place = () => {
        y = clamp(py - y0 + shift + scroll.scrollTop - s0, tops[0]!.t - mine.t - 12, end.t + end.h - mine.t - mine.h + 12); me.style.transform = `translateY(${y}px) scale(1.02)`; const mid = mine.t + mine.h / 2 + y; let n = 0; tops.forEach((q, i) => { if (i !== from && q.t + q.h / 2 + (i > from ? -1 : 1) * (mine.h + gap) / 2 < mid) n++ })
        if (n !== to) { to = n; buzz(5); els.forEach((x, i) => { if (i === from) return; const by = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0; x.style.transform = by ? `translateY(${by * (mine.h + gap)}px)` : "" }) }
      }
      place(); const auto = loop((dt) => { if (home) return false; const r = scroll.getBoundingClientRect(), up = r.top + 50 - py, dn = py - (r.bottom - 50), v = up > 0 ? -up * 9 : dn > 0 ? dn * 9 : 0; if (v) { scroll.scrollTop += v * dt; place(); return true } return false })
      const mv = (m: PointerEvent) => { py = m.clientY; speed.add(m.clientX, m.clientY); place(); wake() }
      const up = (m: PointerEvent) => {
        grip.removeEventListener("pointermove", mv); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); auto(); if (m.type === "pointercancel") to = from; const goal = to > from ? tops[to]!.t + tops[to]!.h - mine.h - mine.t : tops[to]!.t - mine.t
        home = new Spring(y); home.aim(goal, speed.get().y); let left = 0.5 // --duration-spring
        const off = loop((dt) => { left -= dt; const b = home!.step(dt, 0.3) && left > 0; me.style.transform = `translateY(${home!.x}px) scale(${1 + 0.02 * Math.min(1, Math.abs(home!.x - goal) / 60)})`; if (b) return true; off(); this.doc.classList.remove("moving"); me.classList.remove("held"); for (const x of els) x.style.transform = ""; this.dropped(from, to); return false }); buzz(8); wake()
      }
      grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up)
    })
  }
  private dropped(from: number, to: number) {
    const d = this.d, v = d.view, p = this.parts[from], q = this.parts[to]; if (from === to || !p || !q) return this.mark()
    const spokenRow = (a: number, b: number, by: 1 | -1) => { for (let i = by > 0 ? a : b; i >= a && i <= b; i += by) if (v.words[i]!.at) return v.words[i]; return undefined }
    const a = spokenRow(p.first, p.last, 1), b = spokenRow(p.first, p.last, -1), x = to > from ? spokenRow(q.first, q.last, -1) : spokenRow(q.first, q.last, 1); if (!a || !b || !x) return this.mark(); const src = v.recordings[a.recording]!.src
    const ok = v.recordings[x.recording]!.src === src && d.edit([step.move(src, a.word, b.word, to > from ? { after: x.word } : { before: x.word })], { sel: null }); if (!ok) return this.mark()
    const now = d.view.words.find((w) => w.recording === a.recording && w.word === a.word); if (now?.at) d.glide(now.at.start + 0.01)
  }
}

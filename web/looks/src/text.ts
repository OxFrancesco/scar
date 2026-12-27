// The talk as a text. Strike words and they're gone from the video; pull the ends of a strike or of a clip to change a cut.
// It shares the desk with the timeline, so both always stand at the same moment and have the same thing chosen.
import type { Desk } from "./desk";
import { Glide, Spring, Speed, buzz, clamp, loop, wake } from "./feel";
import * as P from "./project";
import { fitCanvas } from "./timeline";
import { behind } from "./behind";
import { icon } from "./icons";
import { WORDS, border, bounds, tail, wordAfter } from "./recordings";
import { acts, btn, h, panel, phone } from "./shell";

/** A part of the text, from its first word on: the clip that word is in, and whether the part begins inside that clip. */
type Para = { a: number; clip: string; inside: boolean; el: HTMLElement };

export class Text {
  el = h("div", { class: "page" }); doc = h("div", { class: "doc" }); grips = [h("div", { class: "grip-drop from" }), h("div", { class: "grip-drop to" })] as const;
  float = h("div", { class: "float" }); all = false;
  private paras: Para[] = []; private spans = new Map<number, HTMLElement>(); private cur: HTMLElement | null = null;
  private rects: { i: number; r: DOMRect }[] = []; private handling = false;
  /** Which gaps stand open in what was last written. */
  private written = ""; private roll = new Glide(0); private was = -1;
  constructor(private d: Desk) {
    this.el.append(this.doc, ...this.grips); if (!phone) this.el.append(this.float);
    d.on((k) => { if (k === "edit" || k === "load" || k === "agent" || (k === "live" && d.heard !== Infinity)) this.render(); else if (k === "live") this.strikes(); if (k !== "speech") this.mark(); });
    this.words(); this.grips.forEach((g, i) => this.pull(g, i as 0 | 1));
    for (const k of ["wheel", "pointerdown"]) this.el.addEventListener(k, () => this.roll.jump(this.el.scrollTop), { passive: true });
    loop((dt) => {
      if (!this.el.isConnected) return false;
      const rolling = this.roll.step(dt); if (rolling) this.el.scrollTop = this.roll.x;
      if (d.time === this.was) return rolling; this.was = d.time;
      const src = P.toSource(d.s, d.time).src; let i = wordAfter(src + 0.04); if (WORDS[i] && WORDS[i]!.t0 > src + 0.5 && i) i--;
      const e = this.spans.get(i) ?? null;
      if (e !== this.cur) {
        this.cur?.classList.remove("now"); e?.classList.add("now"); this.cur = e;
        if (e && !this.dragging && !this.handling) this.show(e);
      }
      return rolling;
    });
    addEventListener("resize", () => this.mark());
  }

  /** Rolls to the spoken word when it's leaving, whoever moved the playhead. */
  show(e: HTMLElement, always = false) {
    const r = e.getBoundingClientRect(), box = this.el.getBoundingClientRect(), y = r.top - box.top + (this.roll.still ? 0 : this.el.scrollTop - this.roll.to), low = Math.min(box.height * 0.3, 90);
    if (!always && y > 24 && y < box.height - low - r.height) return;
    if (this.roll.still) this.roll.jump(this.el.scrollTop); this.roll.aim(clamp(this.el.scrollTop + r.top - box.top - box.height * 0.32, 0, this.el.scrollHeight - box.height)); wake();
  }
  /** What was cut stands in the text, struck out, or hides behind its mark. */
  showAll() { this.all = !this.all; this.render(); this.mark(); return this.all; }
  /** After its room changed. */
  settle() { if (this.cur) this.show(this.cur); this.mark(); }

  // ---- writing the page
  render() {
    const d = this.d, s = d.s, kids: HTMLElement[] = [], cut = d.sel?.kind === "cut" ? d.sel : null, held = d.sel?.kind === "clip" ? d.sel.id : ""; this.written = this.wanted(); this.spans.clear(); this.paras = []; this.cur = null; this.was = -1;
    let p: HTMLElement | null = null, sec = -1, last = -1; const layers = s.layers.slice().sort((a, b) => a.at - b.at), placed = new Set<string>();
    const para = (i: number, c: P.Clip) => {
      p = h("p", null); const grip = h("button", { type: "button", class: "grip", "aria-label": "Move this part" }); grip.innerHTML = icon("grip");
      const el = h("section", null, grip, p), me: Para = { a: i, clip: c.id, inside: i !== P.wordsOf(c)[0], el }; this.paras.push(me); kids.push(el); this.lift(grip, me); sec = WORDS[i]!.section;
    };
    const word = (i: number, gone: boolean, mine: boolean) => {
      const e = h("span", { class: `w${gone ? " gone" : ""}${mine ? " claude" : ""}${WORDS[i]!.filler && !gone ? " filler" : ""}${i >= d.heard ? " unheard" : ""}`, "data-w": i }, s.fixes[i] ?? WORDS[i]!.text); this.spans.set(i, e); p!.append(e, " ");
    };
    // What was cut beside a chosen clip stands there struck, because the clip's ends can bring it back.
    const gap = (c: P.Clip | null, next?: P.Clip) => {
      const g = P.gapAfter(s, c); if (!g || !p) return; const from = wordAfter(g.a + 0.02), list: number[] = [];
      for (let i = from; i < WORDS.length && (WORDS[i]!.t0 + WORDS[i]!.t1) / 2 < g.b; i++) if ((WORDS[i]!.t0 + WORDS[i]!.t1) / 2 > g.a) list.push(i);
      const mine = d.changes.some((x) => x.kind === "cut" && Math.abs(x.a - g.a) < 0.1), open = (!!cut && cut.a <= g.b && cut.b >= g.a) || (!!held && (c?.id === held || (next?.id === held && Math.abs(next.in - g.b) < 0.02)));
      if ((this.all || open || mine) && list.length) for (const i of list) word(i, true, mine);
      if (!list.length || !(this.all || mine)) p.append(h("button", { type: "button", class: `join${open ? " open" : ""}${list.length ? " more" : ""}`, "aria-label": list.length ? `Cut: ${P.said(s, list[0]!, list[list.length - 1]!)}` : "Cut", "data-a": g.a, "data-b": g.b }), " ");
    };
    s.clips.forEach((c, ci) => {
      const [a, b] = P.wordsOf(c); if (b < a) { if (p) gap(c, s.clips[ci + 1]); return; }
      if (!p) { para(a, c); if (s.clips[0]!.in === Math.min(...s.clips.map((x) => x.in))) gap(null, c); }
      for (let i = a; i <= b; i++) {
        if (WORDS[i]!.section !== sec || (last >= 0 && i < last)) para(i, c);
        for (const l of layers) if (!placed.has(l.id) && l.at < WORDS[i]!.t1 && l.at >= c.in - 0.01 && l.at < c.out) { placed.add(l.id); p!.append(this.chip(l), " "); }
        word(i, false, false); last = i;
      }
      gap(c, s.clips[ci + 1]);
    });
    this.doc.replaceChildren(...kids);
  }
  private chip(l: P.Layer) {
    const d = this.d;
    const e = h("button", { type: "button", class: `chip is-${l.kind}`, "aria-label": l.text, onclick: () => { d.select({ kind: "layer", id: l.id }); d.glide(P.layerStart(d.s, l) + Math.min(0.8, l.dur / 2)); if (l.kind === "title") panel(d, "layer", phone ? null : e); } });
    if (l.kind === "picture") { const cv = h("canvas", null); e.append(cv); requestAnimationFrame(() => { const { g, w, h: H } = fitCanvas(cv); if (w) behind.layer(g, w, H, l.text); }); } else e.append(l.text);
    if (this.isNew(l.id)) e.classList.add("claude"); e.dataset.layer = l.id; return e;
  }
  private isNew(id: string) { return this.d.changes.some((c) => c.id === id); }
  /** While a strike is pulled only the words' state changes, so nothing on the page moves. */
  private strikes() { const d = this.d; for (const [i, e] of this.spans) { const m = (WORDS[i]!.t0 + WORDS[i]!.t1) / 2; e.classList.toggle("gone", !d.s.clips.some((c) => m >= c.in && m < c.out)); } }

  // ---- what's selected
  private range(): [number, number] | null {
    const x = this.d.sel; if (x?.kind === "words") return [x.a, x.b];
    if (x?.kind === "clip") { const c = this.d.s.clips.find((c) => c.id === x.id), r = c && P.wordsOf(c); return r && r[1] >= r[0] ? r : null; }
    if (x?.kind !== "cut") return null;
    let a = wordAfter(x.a + 0.02), b = a - 1; while (b + 1 < WORDS.length && (WORDS[b + 1]!.t0 + WORDS[b + 1]!.t1) / 2 < x.b) b++; return [a, b];
  }
  private wanted() { const x = this.d.sel; return x?.kind === "cut" ? `cut ${x.a.toFixed(1)}` : x?.kind === "clip" ? x.id : ""; }
  mark() {
    const d = this.d; if (!this.el.isConnected) return;
    if (!d.busy && !this.handling && !this.dragging && this.wanted() !== this.written) this.render();
    const r = this.range(), cut = d.sel?.kind === "cut", word = d.sel?.kind === "words";
    for (const [i, e] of this.spans) e.classList.toggle("sel", !!r && i >= r[0] && i <= r[1]);
    for (const c of this.doc.querySelectorAll<HTMLElement>(".chip")) c.classList.toggle("on", d.sel?.kind === "layer" && d.sel.id === c.dataset.layer);
    const box = this.el.getBoundingClientRect(), at = (e: HTMLElement, right: boolean) => { const q = [...e.getClientRects()], z = right ? q[q.length - 1] : q[0]; return !z ? null : { x: (right ? z.right : z.left) - box.left, y: z.top - box.top + this.el.scrollTop, h: z.height }; };
    type Spot = { x: number; y: number; h: number }; let s: Spot | null = null, t: Spot | null = null;
    if (r) {
      const one = this.spans.get(r[0]), two = this.spans.get(r[1]);
      if (r[1] >= r[0] && one && two) { s = at(one, false); t = at(two, true); }
      else if (cut) { const j = this.doc.querySelector<HTMLElement>(".join.open"); if (j) { s = at(j, false); t = at(j, true); } else { const k = this.spans.get(r[0] - 1) ?? this.spans.get(r[0]); if (k) { s = at(k, true); t = s && { ...s, x: s.x + 6 }; } } }
    }
    this.grips.forEach((g, i) => { const q = i ? t : s; g.classList.toggle("on", !!q); g.classList.toggle("cutting", cut); if (q) { g.style.transform = `translate(${q.x}px, ${q.y}px)`; g.style.setProperty("--tall", `${q.h}px`); } });
    if (!phone) {
      const on = !!s && (cut || word) && !this.handling && !this.dragging; this.float.classList.toggle("on", on);
      if (on && s) { this.float.replaceChildren(...acts(d).filter((a) => a.id !== "done").map((a) => { const b = btn({ icon: a.icon, label: a.label, run: a.run, off: a.off, key: a.key }); if (a.id === "fix") b.dataset.panel = "correct"; return b; })); const w = this.float.offsetWidth, mid = t && Math.abs(t.y - s.y) < 4 ? (s.x + t.x) / 2 : s.x + 80; this.float.style.transform = `translate(${clamp(mid - w / 2, 8, box.width - w - 8)}px, ${s.y - 50}px)`; }
    }
  }

  // ---- fingers on the text
  private dragging = false;
  private measure() { this.rects = []; for (const [i, e] of this.spans) for (const r of e.getClientRects()) this.rects.push({ i, r }); }
  private near(x: number, y: number) {
    let best = -1, bd = 1e9, after = false;
    for (const { i, r } of this.rects) { const dy = Math.max(r.top - y, 0, y - r.bottom), dx = Math.max(r.left - x, 0, x - r.right), q = dy * 40 + dx; if (q < bd) { bd = q; best = i; after = x > (r.left + r.right) / 2; } }
    return { i: best, after };
  }
  private order(a: number, b: number): [number, number] { return a <= b ? [a, b] : [b, a]; }
  private words() {
    const d = this.d, doc = this.doc; let id = -1, w0 = -1, x0 = 0, y0 = 0, moved = false, touch = false;
    const of = (e: Event) => (e.target as Element).closest<HTMLElement>("[data-w]");
    doc.addEventListener("pointerdown", (e) => {
      if (e.button || (e.target as Element).closest("button")) return; const w = of(e); touch = e.pointerType !== "mouse"; moved = false; x0 = e.clientX; y0 = e.clientY;
      w0 = w ? Number(w.dataset.w) : -1; id = e.pointerId; if (!touch) { e.preventDefault(); d.peek = null; } if (w0 >= 0 || !touch) this.measure();
    });
    doc.addEventListener("pointermove", (e) => {
      if (id < 0) { const w = e.pointerType === "mouse" && !d.playing ? of(e) : null; const t = w && !w.classList.contains("gone") ? P.toTime(d.s, WORDS[Number(w.dataset.w)]!.t0 + 0.04).t : null; if (t !== d.peek) { d.peek = t; wake(); } return; }
      if (e.pointerId !== id || w0 < 0) return;
      if (!moved) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < (touch ? 8 : 4)) return; moved = true; this.dragging = true; d.stop(); try { doc.setPointerCapture(id); } catch { /* It was lifted already. */ } }
      const n = this.near(e.clientX, e.clientY); if (n.i < 0) return; const [a, b] = this.order(w0, n.i); if (d.sel?.kind !== "words" || d.sel.a !== a || d.sel.b !== b) { if (touch) buzz(3); d.now = P.toTime(d.s, WORDS[n.i]!.t0 + 0.04).t; d.select({ kind: "words", a, b }); }
    });
    doc.addEventListener("pointerleave", () => { if (d.peek !== null) { d.peek = null; wake(); } });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return; id = -1; const was = this.dragging; this.dragging = false;
      if (was || moved || e.type === "pointercancel") { this.mark(); return; }
      if (w0 < 0) { if (d.sel) d.select(null); return; }
      const w = this.spans.get(w0)!;
      if (w.classList.contains("gone")) { const mine = d.changes.find((c) => c.kind === "cut" && WORDS[w0]!.t0 >= c.a - 0.05 && WORDS[w0]!.t1 <= c.b + 0.05); if (mine) return d.takeBack(mine); const m = (WORDS[w0]!.t0 + WORDS[w0]!.t1) / 2; for (const c of [null, ...d.s.clips]) { const g = P.gapAfter(d.s, c); if (g && m > g.a && m < g.b) return d.select({ kind: "cut", a: g.a, b: g.b }); } return; }
      const same = d.sel?.kind === "words" && d.sel.a === w0 && d.sel.b === w0; d.seek(P.toTime(d.s, WORDS[w0]!.t0 + 0.02).t); d.select(same ? null : { kind: "words", a: w0, b: w0 });
    };
    doc.addEventListener("pointerup", end); doc.addEventListener("pointercancel", end);
    doc.addEventListener("dblclick", (e) => { const w = of(e); if (w) { const i = Number(w.dataset.w); d.select({ kind: "words", a: i, b: i }); panel(d, "correct", phone ? null : w); } });
    doc.addEventListener("click", (e) => { const j = (e.target as Element).closest<HTMLElement>(".join"); if (!j) return; const a = Number(j.dataset.a), b = Number(j.dataset.b); if (d.sel?.kind === "cut" && Math.abs(d.sel.a - a) < 0.01) return d.select(null); d.seek(P.toTime(d.s, a).t); d.select({ kind: "cut", a, b }); buzz(4); });
  }
  /** The two drops at the ends of a selection or a strike. */
  private pull(g: HTMLElement, side: 0 | 1) {
    const d = this.d;
    g.addEventListener("pointerdown", (e) => {
      if (e.button || !d.sel) return; e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); this.measure(); this.handling = true; this.el.classList.add("pulling"); d.stop();
      const cut = d.sel.kind === "cut" ? { ...d.sel } : null, r0 = this.range()!, off = g.getBoundingClientRect(), dy = e.clientY - off.top - 14; let last = -1;
      const P0 = cut && d.s.clips.find((c) => Math.abs(c.out - cut.a) < 0.02), N0 = cut && d.s.clips.find((c) => Math.abs(c.in - cut.b) < 0.02); if (cut) d.begin();
      const held = d.sel.kind === "clip" ? d.sel.id : "", key = side ? "out" as const : "in" as const; if (held) d.begin();
      const mv = (m: PointerEvent) => {
        const n = this.near(m.clientX, m.clientY - dy); if (n.i < 0) return; const k = n.i + (n.after ? 1 : 0); if (k === last) return; last = k; buzz(3);
        if (held) {
          const [lo, hi] = P.limits(d.s, held, key), src = clamp(side ? (k > 0 ? tail(k - 1) : lo) : k < WORDS.length ? border(k) : hi, lo, hi);
          d.live((s) => P.trim(s, held, key, src)); const i = d.s.clips.findIndex((c) => c.id === held), c = d.s.clips[i]!, q = d.s.clips[side ? i + 1 : i - 1];
          d.now = P.starts(d.s)[i]! + (side ? P.len(c) - 0.03 : 0); d.pair = side ? { a: { src: c.out - 0.03, zoom: c.zoom }, b: q ? { src: q.in, zoom: q.zoom } : null, active: 0 } : { a: q ? { src: q.out - 0.03, zoom: q.zoom } : null, b: { src: c.in, zoom: c.zoom }, active: 1 }; return;
        }
        if (!cut) { const x = d.sel; if (x?.kind !== "words") return; const s = side ? { a: x.a, b: Math.max(x.a, k - 1) } : { a: Math.min(x.b, k), b: x.b }; d.now = P.toTime(d.s, WORDS[side ? s.b : s.a]!.t0 + 0.04).t; d.select({ kind: "words", ...s }); return; }
        const base = side ? Math.max(k, r0[0]) : Math.min(k, r0[1] + 1), src = side ? (base >= WORDS.length ? bounds(cut.a)[1] : border(base)) : base <= 0 ? bounds(cut.a)[0] : tail(base - 1), c = side ? N0 : P0;
        // Further out strikes more, over as many clips as it takes. Back in brings footage back.
        const more = side ? src > cut.b : src < cut.a, x = { kind: "cut" as const, a: side ? cut.a : src, b: side ? src : cut.b };
        if (!more && !c) return; d.sel = x;
        d.live((s) => (more ? P.cut(s, side ? cut.b : src, side ? src : cut.a) : P.trim(s, c!.id, side ? "in" : "out", src)));
        const a = d.s.clips.find((q) => Math.abs(q.out - x.a) < 0.09), b = d.s.clips.find((q) => Math.abs(q.in - x.b) < 0.09); d.now = P.toTime(d.s, x.a).t; d.pair = { a: a ? { src: a.out - 0.03, zoom: a.zoom } : null, b: b ? { src: b.in, zoom: b.zoom } : null, active: side };
      };
      const up = () => { g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); this.handling = false; this.el.classList.remove("pulling"); if (cut || held) d.commit(); else this.mark(); };
      g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
    });
  }

  // ---- moving a part of the talk
  private lift(grip: HTMLElement, me: Para) {
    const d = this.d;
    grip.addEventListener("pointerdown", (e) => {
      if (e.button) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); d.select(null); d.stop();
      const doc = this.doc, scroll = this.el, y0 = e.clientY, speed = new Speed(); let to = this.paras.indexOf(me); const from = to;
      const before = me.el.getBoundingClientRect().top; doc.classList.add("moving"); me.el.classList.add("held");
      // Every part folds to two lines, and the one that's held stays under the finger.
      scroll.scrollTop += me.el.getBoundingClientRect().top - before; let shift = before - me.el.getBoundingClientRect().top; const s0 = scroll.scrollTop;
      const tops = this.paras.map((p) => { const r = p.el.getBoundingClientRect(); return { t: r.top + s0, h: r.height }; }), gap = parseFloat(getComputedStyle(doc).rowGap) || 0; let y = 0, home: Spring | null = null, py = y0; buzz(12); d.begin();
      const place = () => {
        const end = tops[tops.length - 1]!, me0 = tops[from]!; y = clamp(py - y0 + shift + (scroll.scrollTop - s0), tops[0]!.t - me0.t - 12, end.t + end.h - me0.t - me0.h + 12); me.el.style.transform = `translateY(${y}px) scale(1.02)`; const mid = tops[from]!.t + tops[from]!.h / 2 + y; let n = 0; tops.forEach((q, i) => { if (i !== from && q.t + q.h / 2 + (i > from ? -(tops[from]!.h + gap) / 2 : (tops[from]!.h + gap) / 2) < mid) n++; });
        if (n !== to) { to = n; buzz(5); this.paras.forEach((p, i) => { if (i === from) return; const by = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0; p.el.style.transform = by ? `translateY(${by * (tops[from]!.h + gap)}px)` : ""; }); }
      };
      place();
      const auto = loop((dt) => { if (home) return false; const r = scroll.getBoundingClientRect(), up = r.top + 50 - py, dn = py - (r.bottom - 50), v = up > 0 ? -up * 9 : dn > 0 ? dn * 9 : 0; if (v) { scroll.scrollTop += v * dt; place(); return true; } return false; });
      const mv = (m: PointerEvent) => { py = m.clientY; speed.add(m.clientX, m.clientY); place(); wake(); };
      const up = (m: PointerEvent) => {
        grip.removeEventListener("pointermove", mv); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); auto();
        let end = 0; if (to !== from) end = to > from ? tops[to]!.t + tops[to]!.h - tops[from]!.h - tops[from]!.t : tops[to]!.t - tops[from]!.t; if (m.type === "pointercancel") { to = from; end = 0; }
        home = new Spring(y); home.aim(end, speed.get().y);
        let left = 0.5; // --duration-spring
        const off = loop((dt) => { left -= dt; const b = home!.step(dt, 0.3) && left > 0; me.el.style.transform = `translateY(${home!.x}px) scale(${1 + 0.02 * Math.min(1, Math.abs(home!.x - end) / 60)})`; if (b) return true; off(); this.dropped(me, from, to); return false; }); buzz(8); wake();
      };
      grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
    });
  }
  private dropped(me: Para, from: number, to: number) {
    const d = this.d;
    const paras = this.paras, first = me.a; this.doc.classList.remove("moving");
    if (from !== to) d.live((s) => {
      // Every clip goes to the part it stands in. One that two parts share is cut between them first.
      const parts: P.Clip[][] = paras.map(() => []); let now = 0;
      for (let c of s.clips) for (const [i, p] of [...paras.entries(), [-1, null] as const]) {
        if (!p) { parts[now]!.push(c); break; }
        if (p.clip !== c.id && !c.id.startsWith(`${p.clip}-`)) continue;
        if (p.inside) { const at = border(p.a); parts[now]!.push({ ...c, out: at }); c = { ...c, id: `${p.clip}-${p.a}`, in: at }; }
        now = i;
      }
      const [held] = parts.splice(from, 1); parts.splice(to, 0, held!); return { ...s, clips: parts.flat() };
    });
    d.commit(); if (from === to) this.render(); if (from !== to) d.glide(P.toTime(d.s, WORDS[first]!.t0).t);
    const e = this.spans.get(first); e?.closest("section")!.scrollIntoView({ block: "center" });
  }
}

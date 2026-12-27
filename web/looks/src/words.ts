// Page: the talk is a text. Strike words and they're gone from the video; pull the strike's ends to change the cut.
import { Desk } from "./desk";
import { Spring, Speed, buzz, clamp, loop, wake } from "./feel";
import * as P from "./project";
import { Timeline, fitCanvas } from "./timeline";
import { still } from "./picture";
import { LENGTH, WORDS, border, tail, wordAfter } from "./talk";
import { type Act, acts, btn, h, panel, phone, player, start, thumbRow, toolRow, topBar, underPicture } from "./shell";

const d = new Desk();
type Para = { a: number; b: number; el: HTMLElement };

class Page {
  el = h("div", { class: "page" }); doc = h("div", { class: "doc" }); grips = [h("div", { class: "grip-drop from" }), h("div", { class: "grip-drop to" })] as const;
  float = h("div", { class: "float" }); all = false;
  private paras: Para[] = []; private spans = new Map<number, HTMLElement>(); private cur: HTMLElement | null = null;
  private rects: { i: number; r: DOMRect }[] = []; private handling = false;
  constructor(private strip: Timeline) {
    this.el.append(this.doc, ...this.grips); if (!phone) this.el.append(this.float);
    d.on((k) => { if (k === "edit" || k === "load" || k === "agent" || (k === "live" && d.heard !== Infinity)) this.render(); else if (k === "live") this.strikes(); this.mark(); });
    this.words(); this.grips.forEach((g, i) => this.pull(g, i as 0 | 1));
    let was = -1;
    loop(() => {
      if (!this.el.isConnected || d.time === was) return false; was = d.time;
      const src = P.toSource(d.s, d.time).src; let i = wordAfter(src + 0.04); if (WORDS[i] && WORDS[i]!.t0 > src + 0.5 && i) i--;
      const e = this.spans.get(i) ?? null;
      if (e !== this.cur) {
        this.cur?.classList.remove("now"); e?.classList.add("now"); this.cur = e;
        if (e && d.playing) { const r = e.getBoundingClientRect(), box = this.el.getBoundingClientRect(); if (r.bottom > box.bottom - box.height * 0.3 || r.top < box.top + 20) this.el.scrollBy({ top: r.top - box.top - box.height * 0.3, behavior: "smooth" }); }
      }
      return false;
    });
    addEventListener("resize", () => this.mark());
  }

  // ---- writing the page
  render() {
    const s = d.s, kids: HTMLElement[] = [], cut = d.sel?.kind === "cut" ? d.sel : null; this.spans.clear(); this.paras = []; this.cur = null;
    let p: HTMLElement | null = null, sec = -1, last = -1; const layers = s.layers.slice().sort((a, b) => a.at - b.at), placed = new Set<string>();
    const para = (i: number) => {
      p = h("p", null); const grip = h("button", { type: "button", class: "grip", "aria-label": "Move this part" }); grip.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M4 5.500h16c1.700 0 1.700 2.800 0 2.800H4c-1.700 0-1.700-2.800 0-2.800ZM4 10.600h16c1.700 0 1.700 2.800 0 2.800H4c-1.700 0-1.700-2.800 0-2.800ZM4 15.700h16c1.700 0 1.700 2.800 0 2.800H4c-1.700 0-1.700-2.800 0-2.800Z"/></svg>';
      const el = h("section", null, grip, p), me: Para = { a: i, b: i, el }; this.paras.push(me); kids.push(el); this.lift(grip, me); sec = WORDS[i]!.section;
    };
    const word = (i: number, gone: boolean, mine: boolean) => {
      const e = h("span", { class: `w${gone ? " gone" : ""}${mine ? " claude" : ""}${WORDS[i]!.filler && !gone ? " filler" : ""}${i >= d.heard ? " unheard" : ""}`, "data-w": i }, s.fixes[i] ?? WORDS[i]!.text); this.spans.set(i, e); p!.append(e, " ");
    };
    const gap = (c: P.Clip | null) => {
      const g = P.gapAfter(s, c); if (!g || !p) return; const from = wordAfter(g.a + 0.02), list: number[] = [];
      for (let i = from; i < WORDS.length && (WORDS[i]!.t0 + WORDS[i]!.t1) / 2 < g.b; i++) if ((WORDS[i]!.t0 + WORDS[i]!.t1) / 2 > g.a) list.push(i);
      const mine = d.changes.some((x) => x.kind === "cut" && Math.abs(x.a - g.a) < 0.1), open = !!cut && cut.a <= g.b && cut.b >= g.a;
      if ((this.all || open || mine) && list.length) for (const i of list) word(i, true, mine);
      if (!list.length || !(this.all || mine)) p.append(h("button", { type: "button", class: `join${open ? " open" : ""}${list.length ? " more" : ""}`, "aria-label": list.length ? `Cut: ${P.said(s, list[0]!, list[list.length - 1]!)}` : "Cut", "data-a": g.a, "data-b": g.b }), " ");
    };
    s.clips.forEach((c, ci) => {
      const [a, b] = P.wordsOf(c); if (b < a) return gap(c);
      if (ci === 0) { para(a); if (s.clips[0]!.in === Math.min(...s.clips.map((x) => x.in))) gap(null); }
      for (let i = a; i <= b; i++) {
        if (WORDS[i]!.section !== sec || (last >= 0 && i < last)) para(i);
        for (const l of layers) if (!placed.has(l.id) && l.at < WORDS[i]!.t1 && l.at >= c.in - 0.01 && l.at < c.out) { placed.add(l.id); p!.append(this.chip(l), " "); }
        word(i, false, false); this.paras[this.paras.length - 1]!.b = i; last = i;
      }
      gap(c);
    });
    this.doc.replaceChildren(...kids);
  }
  private chip(l: P.Layer) {
    const e = h("button", { type: "button", class: `chip is-${l.kind}`, "aria-label": l.text, onclick: () => { d.select({ kind: "layer", id: l.id }); d.glide(P.layerStart(d.s, l) + Math.min(0.8, l.dur / 2)); if (l.kind === "title") panel(d, "layer", phone ? null : e); } });
    if (l.kind === "picture") { const cv = h("canvas", null); e.append(cv); requestAnimationFrame(() => { const { g, w, h: H } = fitCanvas(cv); if (w) still(g, w, H); }); } else e.append(l.text);
    if (this.isNew(l.id)) e.classList.add("claude"); e.dataset.layer = l.id; return e;
  }
  private isNew(id: string) { return d.changes.some((c) => c.id === id); }
  /** While a strike is pulled only the words' state changes, so nothing on the page moves. */
  private strikes() { for (const [i, e] of this.spans) { const m = (WORDS[i]!.t0 + WORDS[i]!.t1) / 2; e.classList.toggle("gone", !d.s.clips.some((c) => m >= c.in && m < c.out)); } }

  // ---- what's selected
  private range(): [number, number] | null {
    const x = d.sel; if (x?.kind === "words") return [x.a, x.b]; if (x?.kind !== "cut") return null;
    let a = wordAfter(x.a + 0.02), b = a - 1; while (b + 1 < WORDS.length && (WORDS[b + 1]!.t0 + WORDS[b + 1]!.t1) / 2 < x.b) b++; return [a, b];
  }
  mark() {
    const r = this.range(), cut = d.sel?.kind === "cut";
    if (cut && !this.doc.querySelector(".join.open, .w.gone.sel") && !this.handling) this.render();
    for (const [i, e] of this.spans) e.classList.toggle("sel", !!r && i >= r[0] && i <= r[1]);
    for (const c of this.doc.querySelectorAll<HTMLElement>(".chip")) c.classList.toggle("on", d.sel?.kind === "layer" && d.sel.id === c.dataset.layer);
    if (!cut && !this.handling && this.doc.querySelector(".join.open")) this.render();
    const box = this.el.getBoundingClientRect(), at = (e: HTMLElement, right: boolean) => { const q = [...e.getClientRects()], z = right ? q[q.length - 1]! : q[0]!; return { x: (right ? z.right : z.left) - box.left, y: z.top - box.top + this.el.scrollTop, h: z.height }; };
    let s: ReturnType<typeof at> | null = null, t: ReturnType<typeof at> | null = null;
    if (r) {
      const one = this.spans.get(r[0]), two = this.spans.get(r[1]);
      if (r[1] >= r[0] && one && two) { s = at(one, false); t = at(two, true); }
      else if (cut) { const j = this.doc.querySelector<HTMLElement>(".join.open"); if (j) { s = at(j, false); t = at(j, true); } else { const k = this.spans.get(r[0] - 1) ?? this.spans.get(r[0]); if (k) { s = at(k, true); t = { ...s, x: s.x + 6 }; } } }
    }
    this.grips.forEach((g, i) => { const q = i ? t : s; g.classList.toggle("on", !!q); g.classList.toggle("cutting", cut); if (q) { g.style.transform = `translate(${q.x}px, ${q.y}px)`; g.style.setProperty("--tall", `${q.h}px`); } });
    if (!phone) {
      const on = !!s && !this.handling && !this.dragging; this.float.classList.toggle("on", on);
      if (on && s) { this.float.replaceChildren(...acts(d).filter((a) => a.id !== "done").map((a) => { const b = btn({ icon: a.icon, label: a.label, run: a.run, off: a.off, key: a.key }); if (a.id === "fix") b.dataset.panel = "correct"; return b; })); const w = this.float.offsetWidth, mid = t && Math.abs(t.y - s.y) < 4 ? (s.x + t.x) / 2 : s.x + 80; this.float.style.transform = `translate(${clamp(mid - w / 2, 8, box.width - w - 8)}px, ${s.y - 50}px)`; }
    }
    if (cut && d.sel?.kind === "cut") { if (!this.handling) this.strip.open(P.toTime(d.s, d.sel.a).t); } else this.strip.close();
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
    const doc = this.doc; let id = -1, w0 = -1, x0 = 0, y0 = 0, moved = false, touch = false;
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
    g.addEventListener("pointerdown", (e) => {
      if (e.button || !d.sel) return; e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); this.measure(); this.handling = true; this.el.classList.add("pulling"); d.stop();
      const cut = d.sel.kind === "cut" ? { ...d.sel } : null, r0 = this.range()!, off = g.getBoundingClientRect(), dy = e.clientY - off.top - 14; let last = -1;
      const P0 = cut && d.s.clips.find((c) => Math.abs(c.out - cut.a) < 0.02), N0 = cut && d.s.clips.find((c) => Math.abs(c.in - cut.b) < 0.02); if (cut) d.begin();
      const mv = (m: PointerEvent) => {
        const n = this.near(m.clientX, m.clientY - dy); if (n.i < 0) return; const k = n.i + (n.after ? 1 : 0); if (k === last) return; last = k; buzz(3);
        if (!cut) { const x = d.sel; if (x?.kind !== "words") return; const s = side ? { a: x.a, b: Math.max(x.a, k - 1) } : { a: Math.min(x.b, k), b: x.b }; d.now = P.toTime(d.s, WORDS[side ? s.b : s.a]!.t0 + 0.04).t; d.select({ kind: "words", ...s }); return; }
        const base = side ? Math.max(k, r0[0]) : Math.min(k, r0[1] + 1), src = side ? (base >= WORDS.length ? LENGTH : border(base)) : base <= 0 ? 0 : tail(base - 1), c = side ? N0 : P0;
        // Further out strikes more, over as many clips as it takes. Back in brings footage back.
        const more = side ? src > cut.b : src < cut.a, x = { kind: "cut" as const, a: side ? cut.a : src, b: side ? src : cut.b };
        if (!more && !c) return; d.sel = x;
        d.live((s) => (more ? P.cut(s, side ? cut.b : src, side ? src : cut.a) : P.trim(s, c!.id, side ? "in" : "out", src)));
        const a = d.s.clips.find((q) => Math.abs(q.out - x.a) < 0.09), b = d.s.clips.find((q) => Math.abs(q.in - x.b) < 0.09); this.strip.focus.jump(P.toTime(d.s, x.a).t); d.pair = { a: a ? { src: a.out - 0.03, zoom: a.zoom } : null, b: b ? { src: b.in, zoom: b.zoom } : null, active: side };
      };
      const up = () => { g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); this.handling = false; this.el.classList.remove("pulling"); if (cut) d.commit(); else this.mark(); };
      g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
    });
  }

  // ---- moving a part of the talk
  private lift(grip: HTMLElement, me: Para) {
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
        home = new Spring(y, 0.34, 0.85); home.aim(end, speed.get().y);
        const off = loop((dt) => { const b = home!.step(dt, 0.3); me.el.style.transform = `translateY(${home!.x}px) scale(${1 + 0.02 * Math.min(1, Math.abs(home!.x - end) / 60)})`; if (b) return true; off(); this.dropped(me, from, to); return false; }); buzz(8); wake();
      };
      grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
    });
  }
  private dropped(me: Para, from: number, to: number) {
    const list = this.paras.map((p) => ({ a: p.a, b: p.b })), first = me.a; this.doc.classList.remove("moving");
    if (from !== to) {
      const next = list.filter((_, i) => i !== from); next.splice(to, 0, list[from]!);
      d.live((s) => {
        let clips = s.clips.slice();
        // A part can start in the middle of a clip: cut it there first.
        for (const p of list) for (const [i, c] of clips.entries()) { const [a, b] = P.wordsOf(c); if (p.a > a && p.a <= b && WORDS[p.a]!.section !== WORDS[p.a - 1]!.section) { clips.splice(i, 1, { ...c, out: border(p.a) }, { ...c, id: `${c.id}-${p.a}`, in: border(p.a) }); break; } }
        const out: P.Clip[] = []; for (const p of next) for (const c of clips) { const [a, b] = P.wordsOf(c); if (a >= p.a && b <= p.b && b >= a) out.push(c); }
        clips = clips.filter((c) => !out.includes(c)); return { ...s, clips: [...out, ...clips] };
      });
    }
    d.commit(); if (from === to) this.render(); if (from !== to) d.glide(P.toTime(d.s, WORDS[first]!.t0).t);
    const e = this.spans.get(first); e?.closest("section")!.scrollIntoView({ block: "center" });
  }
}

start("words", (d, leave) => {
  const host = h("div", { class: "track" });
  const strip = new Timeline(d, phone
    ? { axis: "x", pps: 90, min: 14, max: 320, lifted: 26, head: 0.5, whole: true, time: [0, 0], layers: [0, 0], pics: [5, 40], wave: [45, 14], words: [0, 0], music: [0, 0], font: 13, line: 18 }
    : { axis: "x", pps: 150, min: 14, max: 420, lifted: 30, head: 0.5, whole: true, time: [0, 0], layers: [6, 28], pics: [42, 92], wave: [134, 26], words: [0, 0], music: [168, 32], font: 13, line: 18 }, host);
  const page = new Page(strip);
  if (!phone) {
    const show = h("button", { type: "button", class: "btn ghost", "aria-pressed": "false", onclick: () => { page.all = !page.all; show.setAttribute("aria-pressed", String(page.all)); page.render(); page.mark(); } }, "Show cut words");
    const right = h("main", { class: "stage" }, player(d), toolRow(d, ["words", "cut"]), host); right.querySelector(".tools > div:last-child")!.prepend(show);
    return h("div", { class: "app" }, topBar(d, leave), h("div", { class: "cols" }, page.el, right));
  }
  const first = (): Act[] => [{ id: "add", icon: "add", label: "Add", run: () => panel(d, "add") }, { id: "cuts", icon: "cut", label: page.all ? "Hide cuts" : "Cuts", run: () => { page.all = !page.all; page.render(); page.mark(); d.tell("sel"); } }, { id: "sound", icon: "sound", label: "Sound", run: () => panel(d, "sound") }, { id: "ask", icon: "agent", label: "Claude", run: () => panel(d, "ask") }];
  return h("div", { class: "app" }, topBar(d, leave), player(d), underPicture(d), page.el, h("div", { class: "low" }, host, thumbRow(d, first)));
}, d);

// The parts around the text and the timeline: the picture, the panels, the videos, exporting, and the agent's line.
import { type Desk, clock } from "./desk";
import { Speed, Spring, clamp, hold, loop } from "./feel";
import { type Icon, icon } from "./icons";
import { stateWords } from "./states";
import * as P from "./project";
import { type Box, behind } from "./behind";
import { fitCanvas, ink } from "./timeline";
import { WORDS, border } from "./recordings";

/** A phone, the Fold when it's open (or a small tablet), or a desktop. */
export type Size = "phone" | "fold" | "wide";
export let size: Size; export let phone = false;
export const measure = () => { const w = innerWidth, was = size; size = w < 600 ? "phone" : w < 1024 ? "fold" : "wide"; phone = size !== "wide"; return size !== was; };
const FONT = '"Inter Variable", sans-serif';

type Kid = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, p: Record<string, unknown> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(p ?? {})) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === "html") e.innerHTML = v as string; else if (k === "value") (e as HTMLInputElement).value = v as string;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  e.append(...kids.filter((k): k is Node | string => !!k || k === ""));
  return e;
}
export function btn(o: { icon?: Icon; label: string; show?: boolean; kind?: "default" | "secondary" | "ghost"; del?: boolean; big?: boolean; run: (e: MouseEvent) => void; off?: boolean; key?: string }) {
  const b = h("button", { class: `btn ${o.kind ?? "ghost"}${o.show === false ? " icon" : o.big || o.kind === "default" ? "" : " sm"}${o.del ? " del" : ""}`, type: "button", "aria-label": o.label, title: o.show === false || o.key ? `${o.label}${o.key ? `  ${o.key}` : ""}` : undefined, onclick: o.run, disabled: o.off });
  if (o.icon) b.insertAdjacentHTML("beforeend", icon(o.icon)); if (o.show !== false) b.append(h("span", null, o.label));
  return b;
}

// ---- the picture
export function player(d: Desk) {
  const cv = h("canvas", { class: "picture", "aria-label": "Video" }); let boxes: readonly Box[] = [];
  loop(() => {
    if (!cv.isConnected) return false; const { g, w, h } = fitCanvas(cv); if (!w) return false;
    if (d.pair) { behind.sides(g, w, h, d.pair.a, d.pair.b, d.pair.active, ink("overlay")); return false; }
    boxes = behind.frame(g, w, h, d.s, d.peek ?? d.time, d.sel?.kind === "layer" ? d.sel.id : null, [ink("background"), ink("foreground")]);
    return false;
  });
  let t0 = 0; const speed = new Speed();
  hold(cv, {
    slack: 6, down() { t0 = d.grab(); },
    move(dx, _dy, e) { speed.add(e.clientX, e.clientY); d.drag(t0 + (dx / cv.clientWidth) * 14, 4); },
    up(v, moved, e) {
      if (moved) return d.let((v.x / cv.clientWidth) * 14);
      d.let(0); const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = [...boxes].reverse().find((b) => x > b.x - 6 && x < b.x + b.w + 6 && y > b.y - 6 && y < b.y + b.h + 6);
      if (b?.id === "captions") return void panel(d, "captions"); if (b) { d.select({ kind: "layer", id: b.id }); if (!phone) panel(d, "layer"); return; }
      if (d.sel?.kind === "layer") return d.select(null); d.play();
    },
  });
  return cv;
}
export function timeText(d: Desk) {
  const a = h("b", null, "0:00.0"), b = h("span", null, ""), e = h("div", { class: "clock" }, a, b);
  loop(() => { const x = clock(d.peek ?? d.time), y = clock(P.total(d.s), false); if (a.textContent !== x) a.textContent = x; if (b.textContent !== y) b.textContent = y; return false; });
  return e;
}
export function playButton(d: Desk) {
  const b = h("button", { class: "btn secondary play", type: "button", onclick: () => d.play() });
  const draw = () => { b.innerHTML = icon(d.playing ? "pause" : "play", phone ? 28 : 16); b.setAttribute("aria-label", d.playing ? "Pause" : "Play"); };
  d.on((k) => { if (k !== "live") draw(); }); draw(); return b;
}

// ---- what can be done with what's selected
export type Act = { id: string; icon: Icon; label: string; run: () => void; off?: boolean; key?: string; del?: boolean; /** It stays on, and shows it. */ on?: () => boolean };
const nextZoom = (z: number) => (z < 1.05 ? 1.2 : z < 1.28 ? 1.4 : 1);
export function acts(d: Desk, plain = false): Act[] {
  const x = plain ? null : d.sel, done: Act = { id: "done", icon: "done", label: "Done", run: () => d.select(null) };
  const split: Act = { id: "split", icon: "split", label: "Split", key: "S", run: () => splitHere(d) };
  if (x?.kind === "clip") return [split, { id: "bin", icon: "bin", label: "Delete", del: true, key: "Del", off: d.s.clips.length < 2, run: () => erase(d) },
    { id: "zoom", icon: "zoom", label: "Closer", run: () => d.edit((s) => ({ ...s, clips: s.clips.map((c) => (c.id === x.id ? { ...c, zoom: nextZoom(c.zoom) } : c)) })) }, done];
  if (x?.kind === "words") return [{ id: "cut", icon: "cut", label: "Cut", key: "Del", run: () => erase(d) }, { id: "title", icon: "title", label: "Title", run: () => titleFrom(d, x.a, x.b) },
    x.a === x.b ? { id: "fix", icon: "edit", label: "Correct", run: () => panel(d, "correct") } : { id: "fix", icon: "play", label: "Hear", run: () => { d.seek(P.toTime(d.s, WORDS[x.a]!.t0 - 0.05).t); d.play(); } }, done];
  if (x?.kind === "cut") return [{ id: "restore", icon: "restore", label: "Put back", key: "Del", run: () => erase(d) }, { id: "hear", icon: "play", label: "Hear it", run: () => { d.seek(P.toTime(d.s, x.a - 1.2).t); d.play(); } }, done];
  if (x?.kind === "layer") return [{ id: "edit", icon: "edit", label: "Edit", run: () => panel(d, "layer") }, { id: "bin", icon: "bin", label: "Delete", del: true, key: "Del", run: () => erase(d) }, done];
  if (x?.kind === "music") return [{ id: "sound", icon: "sound", label: "Sound", run: () => panel(d, "sound") }, done];
  return [split, { id: "title", icon: "title", label: "Title", run: () => titleFrom(d) }, { id: "picture", icon: "picture", label: "Picture", run: () => addPicture(d) }, { id: "captions", icon: "captions", label: "Captions", run: () => panel(d, "captions") }, { id: "sound", icon: "sound", label: "Sound", run: () => panel(d, "sound") }];
}
let splitter: ((t: number) => void) | null = null;
export const onSplit = (f: (t: number) => void) => { splitter = f; };
export function splitHere(d: Desk) { if (splitter) splitter(d.time); else d.edit((s) => P.split(s, d.time)); }
export function erase(d: Desk) {
  const x = d.sel; if (!x) return;
  if (x.kind === "clip") d.edit((s) => P.remove(s, x.id), { sel: null });
  else if (x.kind === "words") d.edit((s) => P.cutWords(s, x.a, x.b), { sel: null });
  else if (x.kind === "cut") d.edit((s) => P.restore(s, x.a, x.b), { sel: null });
  else if (x.kind === "layer") d.edit((s) => P.dropLayer(s, x.id), { sel: null });
}
export function titleFrom(d: Desk, a?: number, b?: number) {
  const text = a === undefined ? "Title" : P.said(d.s, a, b!).replace(/[.,]$/, ""), at = a === undefined ? P.toSource(d.s, d.time).src : border(a) + 0.05;
  const r = P.addLayer(d.s, { kind: "title", text: text[0]!.toUpperCase() + text.slice(1), at, dur: Math.max(2, a === undefined ? 0 : WORDS[b!]!.t1 - WORDS[a]!.t0 + 0.5), place: "top" });
  d.edit(() => r.state, { sel: { kind: "layer", id: r.id } }); const t = P.toTime(d.s, at).t; if (d.time < t + 0.4 || d.time > t + 2) d.glide(t + 0.5); panel(d, "layer");
}
export function addPicture(d: Desk) { const r = P.addLayer(d.s, { kind: "picture", text: "loaf.jpg", at: P.toSource(d.s, d.time).src, dur: 3, place: "top" }); d.edit(() => r.state, { sel: { kind: "layer", id: r.id } }); d.glide(d.time + 0.5); }

// ---- panels: a popover on a desktop, a sheet you can pull down on a phone
type Name = "captions" | "sound" | "layer" | "export" | "ask" | "correct" | "add";
let open: { name: Name; shut: () => void } | null = null;
export const shut = () => open?.shut();
let host: HTMLElement;

export function panel(d: Desk, name: Name, from?: Element | null) {
  if (open) { const same = open.name === name; open.shut(); if (same) return; }
  const body = PANELS[name](d); if (!body) return;
  const el = h("div", { class: phone ? "sheet" : "pop", role: "dialog", "aria-label": TITLES[name] }, phone && h("div", { class: "pull" }), body);
  const back = h("div", { class: `behind${name === "export" ? " dim" : ""}` });
  host.append(back, el);
  let gone = false;
  if (phone) {
    // In and out on --ease-drawer. While a finger holds it there is no curve, and let go halfway it lands on the spring.
    const H = () => el.offsetHeight, back1 = new Spring(0), put = (k: number) => { el.style.transform = `translateY(${k * 100}%)`; back.style.opacity = String(clamp(1 - k, 0, 1)); };
    let held = 0, y0 = 0; requestAnimationFrame(() => requestAnimationFrame(() => { if (!gone) { el.classList.add("in"); back.classList.add("in"); } }));
    const off = loop((dt) => { if (gone || back1.still) return false; const b = back1.step(dt, 0.0005); put(back1.x); return b; });
    hold(el, { slack: 6, down(e) { if ((e.target as Element).closest("input,button,.slider,textarea")) return false; y0 = back1.x; }, move(_x, dy) { el.classList.add("held"); back.classList.add("held"); const k = y0 + dy / H(); held = k < 0 ? k * 0.18 : k; back1.jump(held); put(held); }, up(v, moved) { if (!moved) return; if (held + (v.y / H()) * 0.2 > 0.4) close(); else back1.aim(0, v.y / H()); } });
    const close = () => { if (gone) return; gone = true; open = null; off(); for (const e of [el, back]) { void e.offsetHeight; e.classList.remove("held", "in"); e.classList.add("out"); e.style.transform = ""; e.style.opacity = ""; } setTimeout(() => { el.remove(); back.remove(); }, 200); };
    back.addEventListener("pointerdown", () => close());
    open = { name, shut: () => close() };
  } else {
    const a = (from ?? document.querySelector(`[data-panel="${name}"]`) ?? document.querySelector(".tools")!).getBoundingClientRect(), w = 320, x = clamp(a.left + a.width / 2 - w / 2, 12, innerWidth - w - 12), tall = el.offsetHeight, under = a.bottom + 8 + tall < innerHeight - 8;
    el.style.left = `${x}px`; el.style.top = `${under ? a.bottom + 8 : Math.max(8, a.top - tall - 8)}px`; el.style.transformOrigin = `${a.left + a.width / 2 - x}px ${under ? 0 : tall}px`;
    requestAnimationFrame(() => el.classList.add("in"));
    const close = () => { if (gone) return; gone = true; open = null; el.classList.remove("in"); setTimeout(() => { el.remove(); back.remove(); }, 120); };
    back.addEventListener("pointerdown", close); open = { name, shut: close };
  }
  (el.querySelector("[autofocus]") as HTMLInputElement | null)?.focus({ preventScroll: true });
}
const TITLES: Record<Name, string> = { captions: "Captions", sound: "Sound", layer: "Title", export: "Export", ask: "Claude", correct: "Correct", add: "Add" };

function pick<T>(label: string, all: [T, string][], now: () => T, set: (v: T) => void) {
  const e = h("div", { class: "pick", role: "radiogroup", "aria-label": label }), draw = () => e.replaceChildren(...all.map(([v, name]) => h("button", { type: "button", role: "radio", "aria-checked": String(v === now()), onclick: () => { set(v); draw(); } }, name)));
  draw(); return e;
}
function toggle(label: string, now: () => boolean, set: (v: boolean) => void) {
  const k = h("i", null), b = h("button", { type: "button", class: "switch", role: "switch", "aria-label": label }, k), draw = () => b.setAttribute("aria-checked", String(now()));
  const row = h("label", { class: "row" }, h("span", null, label), b); b.addEventListener("click", () => { set(!now()); draw(); }); draw(); return row;
}
function slider(d: Desk, label: string, now: () => number, set: (s: P.State, v: number) => P.State) {
  const fill = h("i", null), thumb = h("b", null), val = h("span", { class: "num" }, ""), e = h("div", { class: "slider", role: "slider", tabindex: "0", "aria-label": label }, h("span", null, label), val, h("div", { class: "rail" }, fill, thumb));
  const draw = () => { fill.style.width = thumb.style.left = `${now() * 100}%`; val.textContent = now() < 0.01 ? "Off" : String(Math.round(now() * 100)); e.setAttribute("aria-valuenow", String(Math.round(now() * 100))); }; let v0 = 0;
  hold(e, { slack: 2, down() { v0 = now(); d.begin(); }, move(dx) { const v = clamp(v0 + dx / e.clientWidth, 0, 1); d.live((s) => set(s, v)); draw(); }, up() { d.commit(); } });
  e.addEventListener("keydown", (k) => { const by = k.key === "ArrowRight" ? 0.05 : k.key === "ArrowLeft" ? -0.05 : 0; if (by) { k.stopPropagation(); d.edit((s) => set(s, clamp(now() + by, 0, 1))); draw(); } });
  draw(); return e;
}
/** A look for captions, drawn as it will appear. */
function sample(d: Desk, look: number) {
  const cv = h("canvas", { class: "sample" });
  requestAnimationFrame(() => { const { g, w, h: H } = fitCanvas(cv); if (!w) return; const m = behind.small(P.toSource(d.s, d.time).src); g.drawImage(m, 0, m.height * 0.15, m.width, m.height * 0.68, 0, 0, w, H); g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, 0, w, H); const fs = 13; g.font = `${look === 1 ? 800 : 640} ${fs}px ${FONT}`; const t = ["Fold", "it"], ws = t.map((x) => g.measureText(x).width), W = ws[0]! + ws[1]! + 4; let x = (w - W) / 2; const y = H / 2 + 5; if (look === 0) { g.shadowColor = "rgba(0,0,0,.8)"; g.shadowBlur = 5; } t.forEach((q, i) => { if (look === 1) { g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = "#0c0c0d"; g.strokeText(q, x, y); } if (look === 2 && i === 1) { g.fillStyle = "#e8654f"; g.beginPath(); g.roundRect(x - 2, y - 13, ws[i]! + 4, 17, 4); g.fill(); } g.fillStyle = look === 1 && i === 1 ? "#ffd84a" : look === 2 && i === 1 ? "#1d1c1a" : look === 0 && i === 0 ? "rgba(255,255,255,.72)" : "#fff"; g.fillText(q, x, y); x += ws[i]! + 4; }); });
  return cv;
}

/** Larger, so the icon takes the soft tint behind it. */
function addButton(o: { icon: Icon; label: string; run: () => void }) { return h("button", { type: "button", class: "act", onclick: o.run, html: icon(o.icon, 28, "tint") + `<span>${o.label}</span>` }); }

const PANELS: Record<Name, (d: Desk) => HTMLElement | null> = {
  captions: (d) => {
    if (!d.speech) return h("div", { class: "body" }, h("div", { class: "row" }, h("span", null, "Nobody speaks in this video")));
    const set = (p: Partial<P.State["captions"]>) => d.edit((s) => ({ ...s, captions: { ...s.captions, ...p } })), looks = h("div", { class: "looks", role: "radiogroup", "aria-label": "Look" });
    const draw = () => looks.replaceChildren(...["Plain", "Outline", "Word"].map((n, i) => h("button", { type: "button", role: "radio", "aria-checked": String(d.s.captions.on && d.s.captions.look === i), onclick: () => { set({ look: i, on: true }); draw(); } }, sample(d, i), h("span", null, n)))); draw();
    return h("div", { class: "body" }, toggle("Captions", () => d.s.captions.on, (on) => { set({ on }); draw(); }), looks, pick("Place", [["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]] as [P.Place, string][], () => d.s.captions.place, (place) => set({ place })));
  },
  sound: (d) => h("div", { class: "body" }, slider(d, d.speech ? "Voice" : "Video", () => d.s.voice, (s, voice) => ({ ...s, voice })), slider(d, "Music", () => d.s.music, (s, music) => ({ ...s, music })),
    d.speech && toggle("Quieter while someone speaks", () => d.s.duck, (duck) => d.edit((s) => ({ ...s, duck }))), d.speech && toggle("Remove room noise", () => d.s.clean, (clean) => d.edit((s) => ({ ...s, clean })))),
  layer: (d) => {
    const x = d.sel; if (x?.kind !== "layer") return null; const l = () => d.s.layers.find((l) => l.id === x.id)!; if (!l()) return null;
    if (l().kind === "picture") return h("div", { class: "body" }, h("div", { class: "row" }, h("span", null, l().text), h("span", { class: "num" }, `${l().dur.toFixed(1)} s`)), btn({ icon: "bin", label: "Delete", del: true, kind: "secondary", run: () => { shut(); erase(d); } }));
    const f = h("input", { class: "field", value: l().text, "aria-label": "Title", autofocus: !phone, enterkeyhint: "done" }); let first = true;
    f.addEventListener("input", () => { if (first) { first = false; d.edit((s) => P.layer(s, x.id, { text: f.value })); } else { d.s = P.layer(d.s, x.id, { text: f.value }); d.tell("edit"); } });
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") shut(); });
    return h("div", { class: "body" }, f, pick("Place", [["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]] as [P.Place, string][], () => l().place, (place) => d.edit((s) => P.layer(s, x.id, { place }))));
  },
  correct: (d) => {
    const x = d.sel; if (x?.kind !== "words") return null; const f = h("input", { class: "field", value: P.said(d.s, x.a, x.a), "aria-label": "Word", autofocus: true, autocapitalize: "none", enterkeyhint: "done" });
    const save = () => { const v = f.value.trim(); if (v) d.edit((s) => ({ ...s, fixes: { ...s.fixes, [x.a]: v } })); shut(); };
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); }); return h("div", { class: "body beside" }, f, btn({ label: "Save", kind: "default", run: save }));
  },
  ask: (d) => {
    const f = h("input", { class: "field", "aria-label": "What should Claude change?", placeholder: "What should change?", autofocus: !phone, enterkeyhint: "send" }), go = (t: string) => { shut(); d.ask(t || "cut"); };
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") go(f.value); });
    return h("div", { class: "body" }, h("div", { class: "beside" }, f, btn({ label: "Ask", kind: "default", run: () => go(f.value) })), h("div", { class: "list" }, ...(d.speech ? ["Cut the pauses and fillers", "Add a title where day two starts"] : ["Shorten the long shots"]).map((t) => h("button", { type: "button", onclick: () => go(t) }, t))));
  },
  add: (d) => { const it = (i: Icon, label: string, run: () => void) => { const b = addButton({ icon: i, label, run: () => { shut(); setTimeout(run, 60); } }); return b; }; return h("div", { class: "body grid" }, it("title", "Title", () => titleFrom(d)), it("picture", "Picture", () => addPicture(d)), d.speech ? it("captions", "Captions", () => panel(d, "captions")) : it("sound", "Sound", () => panel(d, "sound"))); },
  export: (d) => {
    let big = 0, srt = false; const body = h("div", { class: "body" }), weight = () => `${(P.total(d.s) * [5.6, 1.5][big]! / 8 * 1.02).toFixed(0)} MB`;
    const main = (): Node[] => { const w = h("span", { class: "num" }, weight()); return [h("div", { class: "row" }, h("span", null, `${d.name.toLowerCase().replaceAll(" ", "-")}.mp4`), w), pick("Size", [[0, "4K"], [1, "1080p"]], () => big, (v) => { big = v; w.textContent = weight(); }), ...(d.speech ? [toggle("Captions as a file too", () => srt, (v) => { srt = v; })] : []), btn({ label: "Export", kind: "default", run: go })]; };
    const go = () => {
      const fill = h("i", null), pc = h("span", { class: "num" }, "0%"), bar = h("div", { class: "bar" }, fill), cv = h("canvas", { class: "going" }), cancel = btn({ label: "Cancel", kind: "secondary", run: () => { stop(); body.replaceChildren(...main()); } });
      body.replaceChildren(cv, h("div", { class: "row" }, h("span", null, "Exporting"), pc), bar, cancel);
      const stop = behind.export(d.s, (p, draw) => {
        if (!body.isConnected) return stop();
        fill.style.transform = `scaleX(${p})`; pc.textContent = `${Math.round(p * 100)}%`; const { g, w, h: H } = fitCanvas(cv); if (w) draw(g, w, H);
        if (p >= 1) body.replaceChildren(h("div", { class: "row" }, h("span", null, srt ? "Saved the video and its captions to Downloads" : "Saved to Downloads")), btn({ label: "Done", kind: "default", run: shut }));
      });
    };
    body.append(...main()); return body;
  },
};

// ---- the agent's line: what it's doing, then what it did
export function agentLine(d: Desk) {
  const e = h("div", { class: "agent", role: "status" });
  const draw = () => {
    e.className = `agent ${d.agent.at}`; if (d.agent.at === "off") return void e.replaceChildren();
    e.replaceChildren(stateWords(d.agent.at, d.agent.text), ...(d.agent.at === "question" ? [btn({ label: "Undo", run: () => d.takeBack() }), btn({ label: "Keep", kind: "secondary", run: () => d.keep() })] : []));
  };
  d.on((k) => { if (k === "agent" || k === "load") draw(); }); draw(); return e;
}

export function undoRedo(d: Desk) {
  const u = btn({ icon: "undo", label: "Undo", show: false, key: phone ? undefined : "Ctrl Z", run: () => d.undo() }), r = btn({ icon: "redo", label: "Redo", show: false, run: () => d.redo() }), draw = () => { u.disabled = !d.past.length; r.disabled = !d.future.length; };
  d.on(draw); draw(); return h("div", { class: "pairof" }, u, r);
}
export function topBar(d: Desk, leave: () => void) {
  const name = h("span", { class: "name" }, d.name); d.on((k) => { if (k === "load") name.textContent = d.name; });
  const ex = btn({ label: "Export", kind: "default", run: () => panel(d, "export", ex) }); ex.dataset.panel = "export";
  const ask = btn({ icon: "claude", label: "Ask Claude", run: () => panel(d, "ask", ask) }); ask.dataset.panel = "ask";
  return h("header", { class: "top" }, h("div", null, btn({ icon: "back", label: "Videos", show: false, run: leave }), name), phone ? null : agentLine(d), h("div", null, ...(phone ? [ex] : [undoRedo(d), ask, ex])));
}
/** Desktop: play stays in the middle, what's on its sides follows the selection. */
export function toolRow(d: Desk, without: string[] = []) {
  const left = h("div", { class: "acts" }), right = h("div", null, timeText(d)); let last = "";
  const draw = () => { const own = without.includes(d.sel?.kind ?? ""), a = acts(d, own).filter((x) => !without.includes(x.id)), key = a.map((x) => x.id + x.label + x.off).join(); if (key === last) return; last = key; left.replaceChildren(...a.map((x) => { const b = btn({ icon: x.icon, label: x.label, run: x.run, off: x.off, key: x.key, del: x.del }); if (["captions", "sound"].includes(x.id)) b.dataset.panel = x.id; if (x.id === "edit" || x.id === "title") b.dataset.panel = "layer"; if (x.id === "fix") b.dataset.panel = "correct"; return b; })); };
  d.on((k) => { if (k !== "live") draw(); }); draw();
  return h("div", { class: "tools" }, left, playButton(d), right);
}
/** Under the thumb: play stays in the middle, half of what can be done on each side of it. */
export function thumbRow(d: Desk, first: () => Act[]) {
  const e = h("nav", { class: "thumb" }), play = playButton(d); let last = "";
  const draw = () => {
    const all = first(), a = d.sel ? acts(d) : all, key = a.map((x) => x.id + x.label + x.off + x.on?.()).join(); if (key === last) return; last = key;
    const done = a.find((x) => x.id === "done"), rest = a.filter((x) => x.id !== "done"), half = Math.ceil(all.length / 2), row: (Act | undefined)[] = d.sel ? [...rest, ...Array<undefined>(Math.max(0, all.length - 1 - rest.length)), done] : a;
    const kids = row.map((x) => (x ? h("button", { type: "button", class: `act${x.del ? " del" : ""}`, "aria-pressed": x.on && String(x.on()), disabled: x.off, onclick: x.run, html: icon(x.icon, 24) + `<span>${x.label}</span>` }) : h("i", null)));
    e.style.gridTemplateColumns = `repeat(${kids.length + 1}, 1fr)`; e.replaceChildren(...kids.slice(0, half), play, ...kids.slice(half));
  };
  d.on((k) => { if (k !== "live") draw(); }); draw(); return Object.assign(e, { draw });
}
export function underPicture(d: Desk) { return h("div", { class: "under" }, timeText(d), agentLine(d), undoRedo(d)); }

// ---- the videos on this device
export function opening(enter: (id: string) => void) {
  const all = behind.videos().map((v) => { const cv = h("canvas", { class: "thumb-pic" }); requestAnimationFrame(() => { if (!cv.isConnected) return; const { g, w, h: H } = fitCanvas(cv); v.poster(g, w, H); }); return h("button", { type: "button", class: "video", onclick: () => enter(v.id) }, cv, h("span", null, v.name), h("small", null, `${v.when}, `, h("span", { class: "num" }, clock(v.length, false)))); });
  const e = h("div", { class: "opening" }, h("header", { class: "top" }, h("div", null, h("span", { class: "name" }, "Scar"))), h("div", { class: "begin" }, btn({ label: "Open a video", kind: "default", run: () => enter("new") })), h("div", { class: "videos" }, ...all));
  e.addEventListener("dragover", (x) => { x.preventDefault(); e.classList.add("over"); }); e.addEventListener("dragleave", () => e.classList.remove("over")); e.addEventListener("drop", (x) => { x.preventDefault(); enter("new"); });
  return e;
}
export const floor = (e: HTMLElement) => { host = e; };

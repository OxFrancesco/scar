// Scar's editor: the video as a text, with the timeline under it. A video in which nobody speaks has the timeline alone.
import { use } from "./behind";
import { Desk } from "./desk";
import { Glide, type Mover, Spring, calm, clamp, clearLoops, hold, loop, wake } from "./feel";
import { pretend } from "./pretend";
import * as P from "./project";
import { type Act, acts, erase, floor, h, measure, onSplit, opening, panel, player, shut, size, splitHere, thumbRow, toolRow, topBar, underPicture } from "./shell";
import { Text } from "./text";
import { type Lanes, Timeline, between, overview, readTheme, roller } from "./timeline";

use(pretend);
const d = new Desk();
/** Whether the timeline under the text is open, on a phone. It stays as it was left when the Fold opens and closes. */
let open = 0;

const DESK: Lanes = { time: [0, 18], layers: [24, 28], pics: [60, 76], wave: [136, 20], words: [156, 28], music: [192, 32] };
const HAND: Lanes = { time: [0, 20], layers: [28, 32], pics: [70, 92], wave: [162, 22], words: [184, 36], music: [228, 34] };
const FOLD: Lanes = { time: [0, 18], layers: [22, 28], pics: [56, 74], wave: [130, 18], words: [148, 32], music: [188, 30] };
/** Folded away on a phone: the pictures and the voice, still under the fixed playhead. */
const SHUT: Lanes = { time: [0, 0], layers: [0, 0], pics: [3, 42], wave: [45, 14], words: [60, 0], music: [62, 0] }, OPEN: Lanes = { time: [0, 18], layers: [22, 26], pics: [52, 48], wave: [100, 14], words: [114, 28], music: [146, 28] };
/** Nobody speaks: no room for words, so the pictures get it. */
const mute = (l: Lanes): Lanes => ({ ...l, pics: [l.pics[0], l.pics[1] + l.words[1]], wave: [l.wave[0] + l.words[1], l.wave[1]], words: [l.words[0] + l.words[1], 0] });

function build(leave: () => void) {
  const say = !!d.speech, wide = size === "wide", lanes = size === "phone" && say ? SHUT : (say ? (l: Lanes) => l : mute)(wide ? DESK : size === "fold" && say ? FOLD : HAND);
  const track = h("div", { class: "track" }), tl = new Timeline(d, { pps: wide ? 104 : 96, min: wide ? 8 : 14, max: wide ? 420 : 320, lifted: wide ? 40 : 26, font: wide ? 13.5 : 14, lanes }, track), all = h("div", { class: "all" }, overview(d, () => [tl.at(0), tl.at(tl.cv.clientWidth)]));
  onSplit((t) => tl.splitAt(t));
  const text = say ? new Text(d) : null, app = h("div", { class: "app" }), cuts: Act = { id: "cuts", icon: "cut", label: "Cuts", on: () => !!text?.all, run: () => { text?.showAll(); d.tell("sel"); } };
  const act = (id: string): Act => acts(d, true).find((a) => a.id === id)!, split: Act = { ...act("split"), run: () => splitHere(d) }, add: Act = { id: "add", icon: "add", label: "Add", run: () => panel(d, "add") }, ask: Act = { id: "ask", icon: "claude", label: "Claude", run: () => panel(d, "ask") };
  if (wide) {
    const tools = toolRow(d, ["words", "cut", ...(say ? [] : ["captions"])]);
    if (text) { const show = h("button", { type: "button", class: "btn ghost sm", "aria-pressed": "false", onclick: () => show.setAttribute("aria-pressed", String(text.showAll())) }, "Show cut words"); tools.lastElementChild!.prepend(show); }
    app.append(topBar(d, leave), h("div", { class: "cols" }, ...(text ? [text.el] : []), h("div", { class: "side" }, h("main", { class: "stage" }, player(d)), tools)), all, track);
  } else if (size === "fold") {
    const bar = thumbRow(d, () => (say ? [split, add, cuts, act("captions"), act("sound"), ask] : [split, add, act("sound"), ask]));
    if (text) app.append(topBar(d, leave), h("div", { class: "cols" }, text.el, h("div", { class: "side" }, player(d), underPicture(d), h("i", null), all, roller(d))), track, bar);
    else app.append(topBar(d, leave), player(d), underPicture(d), track, all, roller(d), bar);
  } else if (!text) app.append(topBar(d, leave), player(d), underPicture(d), track, all, roller(d), thumbRow(d, () => [split, add, act("sound"), ask]));
  else {
    // The timeline opens under the thumb: the handle follows it, the text gives up the room and keeps the spoken word in sight.
    const handle = h("button", { type: "button", class: "handle", "aria-label": "Timeline" }), roll = roller(d), bar = thumbRow(d, () => [add, open > 0.5 ? split : cuts, act("sound"), ask]), FULL = 176 + 48 - 62;
    let k: Mover = new Glide(open, 300), k0 = 0, was = open > 0.5;
    const put = (x: number) => {
      const c = Math.max(0, x); open = c; tl.open = clamp(c, 0, 1); tl.o.lanes = between(SHUT, OPEN, clamp(c, 0, 1)); track.style.height = `${62 + 114 * c}px`; roll.style.height = `${48 * clamp(c, 0, 1)}px`; handle.setAttribute("aria-expanded", String(c > 0.5));
      if (was !== c > 0.5) { was = c > 0.5; bar.draw(); }
    };
    const go = (to: 0 | 1, v?: number) => { k = v === undefined ? new Glide(k.x, 300).aim(to) : new Spring(k.x).aim(to, v); if (calm()) k.jump(to); put(k.x); wake(); };
    hold(handle, { slack: 4, down() { k0 = k.x; k.jump(k.x); }, move(_x, dy) { const x = k0 - dy / FULL; k.jump(x < 0 ? x * 0.2 : x > 1 ? 1 + (x - 1) * 0.2 : x); put(k.x); text.settle(); }, up(v, moved) { if (!moved) return go(k0 > 0.5 ? 0 : 1); go(k.x - (v.y / FULL) * 0.2 > 0.5 ? 1 : 0, -v.y / FULL); } });
    handle.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); go(open > 0.5 ? 0 : 1); } });
    loop((dt) => { if (k.still) return false; const b = k.step(dt, 0.002); put(k.x); if (k.still) text.settle(); return b; });
    put(open); app.append(topBar(d, leave), player(d), underPicture(d), text.el, h("div", { class: "low" }, handle, track, roll, bar));
  }
  return app;
}

async function start() {
  const q = new URLSearchParams(location.search), root = document.documentElement, over = h("div", { class: "over-all" }); let ui: HTMLElement | null = null, once = false;
  if (q.get("theme")) root.classList.add(q.get("theme")!); root.classList.add("ttheme"); floor(over);
  await Promise.all([document.fonts.load('500 16px "Inter Variable"'), document.fonts.load('800 16px "Inter Variable"'), document.fonts.load('500 12px "IBM Plex Mono"')]);
  readTheme(); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", readTheme);
  addEventListener("message", (e) => { if (e.data?.theme) { root.classList.remove("light", "dark"); root.classList.add(e.data.theme); readTheme(); d.tell("sel"); } });

  /** Puts the screen together for this size and this video. What's open, chosen and playing lives on the desk, so nothing is lost when the Fold opens. */
  const show = () => {
    shut(); clearLoops(); d.forget(); measure(); root.classList.remove("phone", "fold", "wide", "hand", "speech", "mute"); root.classList.add(size, size === "wide" ? "wide" : "hand", d.speech ? "speech" : "mute");
    ui = build(leave); document.body.replaceChildren(ui, over); d.on((k) => { if (k === "speech") arrive(); }); d.tell("load"); if (d.sel) d.tell("sel");
  };
  /** The first words are there: the picture makes room for the text. */
  const arrive = () => {
    const a = document.querySelector(".picture")!.getBoundingClientRect(); show(); const e = document.querySelector<HTMLElement>(".picture")!, b = e.getBoundingClientRect(); if (calm()) return;
    e.animate([{ transform: `translate(${a.x + a.width / 2 - b.x - b.width / 2}px, ${a.y + a.height / 2 - b.y - b.height / 2}px) scale(${a.width / b.width})` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(0.77, 0, 0.175, 1)" });
    document.querySelector(".page")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  };
  const leave = () => { shut(); d.stop(); d.forget(); clearLoops(); ui = null; measure(); root.classList.remove("phone", "fold", "wide", "hand"); root.classList.add(size, size === "wide" ? "wide" : "hand"); document.body.replaceChildren(opening(enter), over); };
  const enter = (id: string) => { d.load(id); show(); if (!once && id !== "new" && q.get("agent") !== "off") { once = true; setTimeout(() => { if (d.agent.at === "off") d.ask(); }, Number(q.get("agent") ?? 20) * 1000); } };
  addEventListener("resize", () => { if (measure()) { if (ui) show(); else leave(); } });
  (window as unknown as { desk: Desk }).desk = d;
  if (q.get("open")) open = 1;
  if (q.get("video")) enter(q.get("video")!); else leave();
  if (q.get("t") && ui) d.seek(Number(q.get("t")));

  addEventListener("keydown", (e) => {
    if ((e.target as Element).closest?.("input,textarea")) { if (e.key === "Escape") shut(); return; }
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), go = (f: () => void) => { e.preventDefault(); f(); };
    if (!ui) return;
    if (mod && k === "z") go(() => (e.shiftKey ? d.redo() : d.undo())); else if (mod) return;
    else if (k === " ") go(() => d.play()); else if (k === "s") go(() => splitHere(d)); else if (k === "delete" || k === "backspace") go(() => erase(d)); else if (k === "escape") go(() => { shut(); d.select(null); });
    else if (k === "arrowleft" || k === "arrowright") go(() => d.seek(d.time + (k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30)));
    else if (k === "arrowup" || k === "arrowdown") go(() => { const st = [...P.starts(d.s), P.total(d.s)], t = k === "arrowup" ? st.filter((a) => a < d.time - 0.02).pop() : st.find((a) => a > d.time + 0.02); if (t !== undefined) d.glide(t); });
  });
}
start();

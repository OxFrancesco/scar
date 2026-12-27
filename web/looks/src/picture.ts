// Draws the made-up footage: any moment of it, at any size, so scrubbing shows a real picture each time.
import { LINES, loud as voice } from "./talk";
import { FILES, WORDS, fileAt, wordAfter } from "./recordings";
import { SHOTS } from "./broll";
import type { Box } from "./behind";
import { type State, layerStart, toSource, wordsOf } from "./project";
import { clamp } from "./feel";

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const wob = (t: number, a: number) => Math.sin(t * 0.9 + a) * 0.5 + Math.sin(t * 1.7 + a * 2.3) * 0.3 + Math.sin(t * 0.37 + a * 5.1) * 0.6;
const blob = (g: G, x: number, y: number, rx: number, ry: number, r = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, r, 0, TAU); g.fill(); };

let grain: HTMLCanvasElement | null = null;
function noise() {
  if (grain) return grain;
  grain = document.createElement("canvas"); grain.width = grain.height = 160;
  const g = grain.getContext("2d")!, d = g.createImageData(160, 160);
  let s = 7;
  for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = s % 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 16; }
  g.putImageData(d, 0, 0);
  return grain;
}

/** One loaf, whole or cut open. */
export function loaf(g: G, x: number, y: number, k: number, open: boolean) {
  g.save(); g.translate(x, y); g.scale(k, k);
  const crust = g.createLinearGradient(0, -110, 0, 90);
  crust.addColorStop(0, "#c9803d"); crust.addColorStop(0.55, "#8a4a20"); crust.addColorStop(1, "#4d2511");
  g.fillStyle = crust;
  g.beginPath(); g.moveTo(-190, 60); g.bezierCurveTo(-215, -60, -110, -125, 0, -122); g.bezierCurveTo(115, -122, 212, -58, 190, 60); g.bezierCurveTo(184, 92, -184, 92, -190, 60); g.fill();
  if (open) {
    const crumb = g.createLinearGradient(0, -100, 0, 80);
    crumb.addColorStop(0, "#f6e3bd"); crumb.addColorStop(1, "#dcbb84");
    g.fillStyle = crumb;
    g.beginPath(); g.moveTo(-172, 52); g.bezierCurveTo(-192, -50, -100, -106, 0, -104); g.bezierCurveTo(104, -104, 190, -48, 172, 52); g.bezierCurveTo(166, 76, -166, 76, -172, 52); g.fill();
    g.fillStyle = "rgba(150,98,48,.42)";
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 46);
      blob(g, Math.cos(a) * r * 158, -14 + Math.sin(a) * r * 74, 5 + ((i * 7) % 13), 3 + ((i * 5) % 8), a);
    }
  } else {
    g.strokeStyle = "#f0cf98"; g.lineCap = "round";
    for (let i = -1; i <= 1; i++) { g.lineWidth = 15; g.beginPath(); g.moveTo(i * 88 - 34, 6 - Math.abs(i) * -14); g.quadraticCurveTo(i * 88, -66 + Math.abs(i) * 16, i * 88 + 40, -84 + Math.abs(i) * 22); g.stroke(); }
  }
  g.restore();
}

function slide(g: G, section: number, t: number) {
  // 560 x 330, on the screen behind the speaker.
  g.fillStyle = "#f3e6d4"; g.fillRect(0, 0, 560, 330);
  g.save(); g.translate(300, 170);
  const ink = "#3a2417", red = "#c43a2c";
  g.lineCap = "round"; g.lineJoin = "round";
  if (section === 0) { g.fillStyle = red; blob(g, 120, -70, 38, 38); g.fillStyle = "#f3e6d4"; blob(g, 104, -80, 34, 34); loaf(g, -30, 40, 0.8, false); }
  if (section === 1) {
    g.fillStyle = ink; g.beginPath(); g.moveTo(-150, -10); g.lineTo(150, -10); g.bezierCurveTo(140, 90, 70, 110, 0, 110); g.bezierCurveTo(-70, 110, -140, 90, -150, -10); g.fill();
    g.fillStyle = "#fffaf2"; g.beginPath(); g.moveTo(-120, -10); g.quadraticCurveTo(-60, -80 + Math.sin(t) * 3, 0, -62); g.quadraticCurveTo(70, -82, 120, -10); g.fill();
    g.fillStyle = red; g.beginPath(); g.moveTo(170, -110); g.bezierCurveTo(200, -66, 198, -50, 170, -48); g.bezierCurveTo(142, -50, 140, -66, 170, -110); g.fill();
  }
  if (section === 2) {
    g.fillStyle = ink; g.beginPath(); g.roundRect(-90, -128, 180, 256, 22); g.fill();
    g.fillStyle = "#f3e6d4"; g.fillRect(-90, -34, 180, 8);
    g.fillStyle = red; g.beginPath(); g.roundRect(-66, -90, 12, 36, 6); g.roundRect(-66, -4, 12, 52, 6); g.fill();
    g.fillStyle = "#3f6f86"; blob(g, 160, -76, 30, 30); g.fillStyle = "#f3e6d4"; blob(g, 148, -84, 27, 27);
  }
  if (section === 3) {
    g.fillStyle = red; g.beginPath(); g.roundRect(-130, -20, 260, 120, 30); g.fill(); g.fillRect(-160, 2, 320, 22);
    g.fillStyle = "#8f261c"; g.beginPath(); g.roundRect(-140, -50, 280, 30, 12); g.fill(); blob(g, 0, -58, 20, 12);
    g.strokeStyle = "#8a7766"; g.lineWidth = 9;
    for (let i = -1; i <= 1; i++) { g.beginPath(); for (let k = 0; k <= 10; k++) { const y = -84 - k * 5.2; g.lineTo(i * 62 + Math.sin(k * 0.8 + t * 2 + i) * 8, y); } g.stroke(); }
  }
  if (section === 4) { loaf(g, -10, 10, 0.95, true); }
  g.restore();
}

/** The camera's picture at this moment of the recording, 1600 by 900 before scaling. */
export function scene(g: G, w: number, h: number, s: number, zoom = 1, small = false) {
  const f = fileAt(s), shot = SHOTS[f.src];
  if (!shot) return speaker(g, w, h, s - f.from, zoom, small);
  const k = Math.max(w / 1600, h / 900) * zoom; g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.translate(w / 2, h / 2); g.scale(k, k); g.translate(-800, -450); shot(g, s - f.from); g.restore();
  if (!small) finish(g, w, h, s);
}
/** Dark corners and grain, so it looks filmed. */
function finish(g: G, w: number, h: number, t: number) {
  const vg = g.createRadialGradient(w / 2, h * 0.46, h * 0.36, w / 2, h / 2, w * 0.66);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.42)");
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.save(); g.translate(-((t * 977) % 160), -((t * 613) % 160)); g.fillStyle = g.createPattern(noise(), "repeat")!; g.fillRect(0, 0, w + 160, h + 160); g.restore();
}
function speaker(g: G, w: number, h: number, t: number, zoom: number, small: boolean) {
  const L = LINES.findIndex((l) => t < l.b + 0.5), line = LINES[L < 0 ? LINES.length - 1 : L]!, section = line.section;
  const v = voice(t), talking = v > 0.06;
  g.save();
  g.beginPath(); g.rect(0, 0, w, h); g.clip();
  const k = Math.max(w / 1600, h / 900) * zoom, fx = 690, fy = 400;
  g.translate(w / 2, h / 2); g.scale(k, k);
  g.translate(-(800 + (fx - 800) * clamp((zoom - 1) * 2.4, 0, 1)), -(450 + (fy - 450) * clamp((zoom - 1) * 2.4, 0, 1)));

  // Room
  const wall = g.createRadialGradient(560, 240, 60, 760, 420, 1150);
  wall.addColorStop(0, "#4a6a68"); wall.addColorStop(0.42, "#2a4346"); wall.addColorStop(1, "#0d1719");
  g.fillStyle = wall; g.fillRect(-100, -100, 1800, 1100);
  g.fillStyle = "rgba(6,12,13,.28)";
  for (let x = -60; x < 1700; x += 84) g.fillRect(x, -100, 5, 1100);
  // Screen with the slide
  g.save(); g.translate(948, 92);
  g.shadowColor = "rgba(243,230,212,.35)"; g.shadowBlur = small ? 0 : 60 * k; g.fillStyle = "#f3e6d4"; g.fillRect(0, 0, 560, 330); g.shadowBlur = 0;
  slide(g, section, t);
  g.restore();
  // A lamp and its light
  const glow = g.createRadialGradient(200, 270, 4, 200, 330, 400);
  glow.addColorStop(0, "rgba(255,205,128,.8)"); glow.addColorStop(0.14, "rgba(255,190,110,.32)"); glow.addColorStop(1, "rgba(255,190,110,0)");
  g.fillStyle = glow; g.fillRect(-240, -110, 880, 860);
  g.fillStyle = "#0c1416"; g.fillRect(196, -100, 7, 290);
  g.beginPath(); g.moveTo(130, 262); g.quadraticCurveTo(142, 186, 200, 184); g.quadraticCurveTo(258, 186, 270, 262); g.quadraticCurveTo(200, 274, 130, 262); g.fill();
  g.fillStyle = "#ffe2ad"; blob(g, 200, 264, 44, 7);

  // Speaker
  const sx = 640 + wob(t, 1) * 14, lean = wob(t, 3) * 0.018, nod = wob(t * 1.6, 2) * 5 + v * 5, turn = clamp(wob(t * 0.55, 4) * 0.9 + 0.15, -1, 1);
  g.save(); g.translate(sx, 900); g.rotate(lean); g.translate(0, -900);
  const breathe = Math.sin(t * 1.5) * 3;
  // shirt
  const shirt = g.createLinearGradient(-280, 0, 300, 0);
  shirt.addColorStop(0, "#efe3d2"); shirt.addColorStop(0.55, "#dccab3"); shirt.addColorStop(1, "#8d7e6d");
  g.fillStyle = shirt;
  g.beginPath(); g.moveTo(-330, 1000); g.bezierCurveTo(-312, 720, -276, 640 + breathe, -150, 606 + breathe); g.bezierCurveTo(-60, 580, 60, 580, 150, 606 + breathe); g.bezierCurveTo(276, 640 + breathe, 312, 720, 330, 1000); g.fill();
  // neck
  g.fillStyle = "#a96f4e"; g.beginPath(); g.moveTo(-54, 470); g.lineTo(56, 470); g.lineTo(66, 604); g.quadraticCurveTo(0, 668, -64, 604); g.fill();
  g.fillStyle = "rgba(70,32,18,.34)"; g.beginPath(); g.moveTo(-54, 500); g.quadraticCurveTo(20, 590, 60, 540); g.lineTo(58, 470); g.lineTo(-54, 470); g.fill();
  // collar and apron
  g.fillStyle = "#f7eee1"; g.beginPath(); g.moveTo(-70, 588); g.lineTo(-6, 668); g.lineTo(-86, 690); g.lineTo(-124, 606); g.fill();
  g.fillStyle = "#d9c8b2"; g.beginPath(); g.moveTo(70, 588); g.lineTo(-6, 668); g.lineTo(82, 690); g.lineTo(124, 606); g.fill();
  const apron = g.createLinearGradient(-170, 0, 190, 0);
  apron.addColorStop(0, "#b5402c"); apron.addColorStop(1, "#6e2015");
  g.fillStyle = apron;
  g.beginPath(); g.moveTo(-160, 1000); g.lineTo(-146, 752); g.quadraticCurveTo(0, 776, 146, 752); g.lineTo(164, 1000); g.fill();
  g.beginPath(); g.moveTo(-146, 756); g.lineTo(-122, 756); g.lineTo(-96, 610); g.lineTo(-122, 604); g.fill();
  g.beginPath(); g.moveTo(146, 756); g.lineTo(122, 756); g.lineTo(96, 610); g.lineTo(122, 604); g.fill();

  // Hands come up on some lines
  const up = clamp(Math.sin(t * 0.8 + section) * 1.6, 0, 1), beat = talking ? Math.sin(t * 5.2) * 16 * v : 0;
  const arm = (side: number, lift: number) => {
    if (lift < 0.04) return;
    const x = side * (246 - lift * 40), y = 1040 - lift * 236 + beat * side * 0.6;
    g.strokeStyle = side < 0 ? "#efe3d2" : "#a29280"; g.lineWidth = 92; g.lineCap = "round";
    g.beginPath(); g.moveTo(side * 292, 1010); g.lineTo(x, y + 74); g.stroke();
    const skin = side < 0 ? "#d09a74" : "#a76d4c";
    g.strokeStyle = skin; g.lineWidth = 54; g.beginPath(); g.moveTo(x, y + 34); g.lineTo(x - side * 6, y - 6); g.stroke();
    g.fillStyle = skin; blob(g, x - side * 10, y - 32, 45, 48, side * 0.2);
    g.lineWidth = 21;
    for (let i = 0; i < 4; i++) { const a = -Math.PI / 2 - side * (0.62 - i * 0.29); g.beginPath(); g.moveTo(x - side * 10 + Math.cos(a) * 30, y - 38 + Math.sin(a) * 26); g.lineTo(x - side * 10 + Math.cos(a) * (76 - Math.abs(i - 1.6) * 7), y - 36 + Math.sin(a) * (80 - Math.abs(i - 1.4) * 8)); g.stroke(); }
    g.lineWidth = 23; g.beginPath(); g.moveTo(x - side * 38, y - 22); g.lineTo(x - side * 68, y - 46); g.stroke();
  };
  arm(-1, up); arm(1, clamp(Math.sin(t * 0.63 + 2) * 1.5, 0, 1));

  // Head
  g.translate(turn * 9, nod); g.rotate(turn * 0.03);
  const hair = "#2b1a14";
  g.fillStyle = hair; blob(g, -turn * 16, 176, 62, 54); // bun
  blob(g, -turn * 6, 330, 134, 152);
  g.fillStyle = "#b27651"; blob(g, -112 + turn * 10, 372, 20, 32, -0.1); blob(g, 112 + turn * 10, 372, 20, 32, 0.1);
  const face = g.createLinearGradient(-110, 0, 118, 0);
  face.addColorStop(0, "#e2ab83"); face.addColorStop(0.52, "#cf946d"); face.addColorStop(1, "#99603f");
  g.fillStyle = face;
  const jaw = v * 11;
  g.beginPath(); g.moveTo(-106, 330); g.bezierCurveTo(-112, 200, 112, 200, 106, 330); g.bezierCurveTo(108, 430, 72, 506 + jaw, 0, 512 + jaw); g.bezierCurveTo(-72, 506 + jaw, -108, 430, -106, 330); g.fill();
  // fringe
  g.fillStyle = hair;
  g.beginPath(); g.moveTo(-122, 350); g.bezierCurveTo(-138, 180, 138, 180, 122, 350); g.bezierCurveTo(112, 286, 74, 252, 26 + turn * 14, 250); g.bezierCurveTo(-34, 252, -104, 280, -122, 350); g.fill();
  const f = turn * 17;
  // brows, eyes
  const blink = (t % 3.7) < 0.12 || (t % 5.3) < 0.1, brow = -v * 7;
  g.strokeStyle = "#3a231a"; g.lineCap = "round"; g.lineWidth = 9;
  g.beginPath(); g.moveTo(-68 + f, 336 + brow); g.quadraticCurveTo(-46 + f, 322 + brow, -24 + f, 333 + brow); g.moveTo(26 + f, 333 + brow); g.quadraticCurveTo(48 + f, 322 + brow, 68 + f, 336 + brow); g.stroke();
  for (const x of [-45, 47]) {
    if (blink) { g.lineWidth = 5; g.beginPath(); g.moveTo(x - 17 + f, 366); g.quadraticCurveTo(x + f, 374, x + 17 + f, 366); g.stroke(); }
    else {
      g.fillStyle = "#f8eee2"; g.beginPath(); g.moveTo(x - 20 + f, 366); g.quadraticCurveTo(x + f, 346, x + 20 + f, 366); g.quadraticCurveTo(x + f, 382, x - 20 + f, 366); g.fill();
      g.fillStyle = "#2a1912"; blob(g, x + f + turn * 5, 364, 9.5, 10); g.fillStyle = "#fff"; blob(g, x + f + turn * 5 - 3, 360, 2.6, 2.6);
      g.lineWidth = 4.5; g.beginPath(); g.moveTo(x - 21 + f, 365); g.quadraticCurveTo(x + f, 344, x + 21 + f, 365); g.stroke();
    }
  }
  // nose, cheeks
  g.fillStyle = "rgba(196,84,58,.2)"; blob(g, -62 + f, 414, 26, 16); blob(g, 62 + f, 414, 24, 16);
  g.strokeStyle = "rgba(112,58,34,.75)"; g.lineWidth = 6; g.beginPath(); g.moveTo(4 + f * 1.2, 372); g.quadraticCurveTo(20 + f * 1.4, 408, 12 + f * 1.4, 416); g.quadraticCurveTo(2 + f * 1.3, 423, -9 + f * 1.3, 417); g.stroke();
  // mouth
  const mo = talking ? 3 + v * 21 : 0, mw = 35 - v * 6;
  if (mo) {
    g.fillStyle = "#4d1712"; g.beginPath(); g.moveTo(-mw + f, 452); g.quadraticCurveTo(f, 444, mw + f, 452); g.quadraticCurveTo(f, 454 + mo * 2, -mw + f, 452); g.fill();
    g.save(); g.clip(); g.fillStyle = "#fbf3e8"; g.fillRect(-24 + f, 440, 48, 12); g.restore();
    g.strokeStyle = "#a5493a"; g.lineWidth = 7; g.stroke();
  } else { g.strokeStyle = "#a5493a"; g.lineWidth = 7.5; g.beginPath(); g.moveTo(-34 + f, 450); g.quadraticCurveTo(f, 464, 34 + f, 450); g.stroke(); }
  // headset
  g.strokeStyle = "#17191a"; g.lineWidth = 5; g.beginPath(); g.moveTo(-110 + turn * 10, 384); g.quadraticCurveTo(-104, 456, -56 + f, 472); g.stroke();
  g.fillStyle = "#17191a"; blob(g, -53 + f, 472, 11, 8);
  g.restore();

  // People in the front row
  g.fillStyle = "#070c0d"; if (!small) g.filter = `blur(${7 * k}px)`;
  blob(g, 180, 940, 104, 128); blob(g, 178, 1040, 230, 130); blob(g, 1190, 950, 98, 122); blob(g, 1190, 1046, 220, 130); blob(g, 1500, 984, 96, 118);
  g.filter = "none";
  g.restore();

  if (!small) finish(g, w, h, t);
}

/** The extra picture: a loaf on a board. */
export function still(g: G, w: number, h: number, p = 0.5) {
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  const b = g.createLinearGradient(0, 0, 0, h); b.addColorStop(0, "#2d2119"); b.addColorStop(1, "#120c08"); g.fillStyle = b; g.fillRect(0, 0, w, h);
  g.translate(w / 2, h * 0.52); const k = (w / 520) * (1 + p * 0.08); g.scale(k, k);
  g.fillStyle = "#6b4426"; g.beginPath(); g.roundRect(-240, 58, 480, 44, 14); g.fill(); g.fillStyle = "#8b5b34"; g.beginPath(); g.roundRect(-240, 58, 480, 26, 13); g.fill();
  loaf(g, 0, -4, 1.02, true);
  g.restore();
}

// ---- small pictures for the timelines, one a second, drawn when first needed
const TH = 72, TW = 128; let minis = new Map<number, HTMLCanvasElement>();
/** Another video, other pictures. */
export const forget = () => { minis = new Map(); };
export function mini(src: number): HTMLCanvasElement {
  const last = FILES[FILES.length - 1]!, k = clamp(Math.round(src), 0, Math.floor(last.from + last.seconds));
  let c = minis.get(k);
  if (!c) { c = document.createElement("canvas"); c.width = TW * 1.5; c.height = TH * 1.5; scene(c.getContext("2d")!, c.width, c.height, k + 0.1, 1.12, true); minis.set(k, c); }
  return c;
}

// ---- the finished picture
export const FONT = '"Inter Variable", sans-serif';

function lineOfWords(s: State, clipIndex: number, src: number) {
  // Captions show the words of a clip in rows of about 30 letters.
  const c = s.clips[clipIndex]; if (!c) return null;
  const [a, b] = wordsOf(c), at = Math.min(b, wordAfter(src));
  let from = a, n = 0;
  for (let i = a; i <= b; i++) {
    const txt = s.fixes[i] ?? WORDS[i]!.text;
    if (n && (n + txt.length > 30 || WORDS[i]!.section !== WORDS[i - 1]!.section)) { if (at < i) return { from, to: i - 1, at }; from = i; n = 0; }
    n += txt.length + 1;
    if (/[.]$/.test(txt) && n > 12 && b - i > 1) { if (at <= i) return { from, to: i, at }; from = i + 1; n = 0; }
  }
  return b >= from ? { from, to: b, at } : null;
}

export function compose(g: G, w: number, h: number, s: State, t: number, sel: string | null, edge = ["", ""]): Box[] {
  const { i, src } = toSource(s, t), c = s.clips[i], boxes: Box[] = [];
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  if (!c) return boxes;
  scene(g, w, h, src, c.zoom);
  const m = h * 0.07;
  let titleOn = false;
  for (const l of s.layers) {
    const a = layerStart(s, l), p = t - a;
    if (p < 0 || p > l.dur) continue;
    const e = 1 - Math.pow(1 - clamp(p / 0.35, 0, 1), 3), x = clamp((l.dur - p) / 0.2, 0, 1);
    g.save(); g.globalAlpha = Math.min(e, x);
    if (l.kind === "other") { g.restore(); continue; }
    if (l.kind === "picture") {
      const pw = w * 0.36, ph = pw * 0.66, px = w - pw - m, py = m + (1 - e) * h * 0.05;
      g.beginPath(); g.roundRect(px, py, pw, ph, h * 0.03); g.save(); g.clip(); g.translate(px, py); still(g, pw, ph, p / l.dur); g.restore();
      boxes.push({ id: l.id, x: px, y: py, w: pw, h: ph });
    } else {
      titleOn = titleOn || l.place === s.captions.place;
      const fs = h * 0.105; g.font = `760 ${fs}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.letterSpacing = `${-fs * 0.035}px`;
      const words = l.text.split(" "), rows: string[] = []; let row = "";
      for (const q of words) { const next = row ? row + " " + q : q; if (row && g.measureText(next).width > w * 0.82) { rows.push(row); row = q; } else row = next; }
      rows.push(row);
      const H = rows.length * fs * 1.06, top = l.place === "top" ? m * 1.1 : l.place === "center" ? (h - H) / 2 : h - H - m * 1.2, wide = Math.max(...rows.map((r) => g.measureText(r).width));
      g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = fs * 0.35; g.fillStyle = "#fff";
      rows.forEach((r, k) => g.fillText(r, w / 2, top + fs * 0.92 + k * fs * 1.06 + (1 - e) * fs * 0.5));
      boxes.push({ id: l.id, x: w / 2 - wide / 2 - fs * 0.2, y: top - fs * 0.08, w: wide + fs * 0.4, h: H + fs * 0.16 });
    }
    g.restore();
  }
  if (s.captions.on && !titleOn) {
    const r = lineOfWords(s, i, src);
    if (r) {
      const fs = h * (s.captions.look === 1 ? 0.07 : 0.062), look = s.captions.look;
      g.save(); g.font = `${look === 1 ? 800 : 640} ${fs}px ${FONT}`; g.textBaseline = "alphabetic"; g.textAlign = "left"; g.letterSpacing = `${-fs * 0.015}px`;
      const txt = [] as string[]; for (let k = r.from; k <= r.to; k++) txt.push(s.fixes[k] ?? WORDS[k]!.text);
      const sp = fs * 0.27, ws = txt.map((x) => g.measureText(x).width), W = ws.reduce((a, b) => a + b, 0) + sp * (txt.length - 1);
      const y = s.captions.place === "bottom" ? h - m * 1.25 : s.captions.place === "top" ? m + fs : h / 2 + fs * 0.4;
      let x = (w - W) / 2;
      if (look === 0) { g.shadowColor = "rgba(0,0,0,.95)"; g.shadowBlur = fs * 0.5; }
      txt.forEach((q, k) => {
        const on = r.from + k === r.at;
        if (look === 1) { g.lineJoin = "round"; g.lineWidth = fs * 0.22; g.strokeStyle = "#0c0c0d"; g.strokeText(q, x, y); g.fillStyle = on ? "#ffd84a" : "#fff"; }
        else if (look === 2) { if (on) { g.fillStyle = "#e8654f"; g.beginPath(); g.roundRect(x - fs * 0.16, y - fs * 0.94, ws[k]! + fs * 0.32, fs * 1.24, fs * 0.24); g.fill(); } g.fillStyle = on ? "#1d1c1a" : "#fff"; }
        else { g.fillStyle = on ? "#fff" : "rgba(255,255,255,.85)"; g.fillText(q, x, y); }
        g.fillText(q, x, y); x += ws[k]! + sp;
      });
      boxes.push({ id: "captions", x: (w - W) / 2 - fs * 0.4, y: y - fs * 1.1, w: W + fs * 0.8, h: fs * 1.55 });
      g.restore();
    }
  }
  const b = boxes.find((q) => q.id === sel);
  if (b) edge.forEach((c, i) => { g.strokeStyle = c; g.lineWidth = i ? 1.5 : 4.5; g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, Math.min(10, b.h / 2)); g.stroke(); });
  return boxes;
}

/** Both sides of a cut, beside each other, while one is dragged. */
export function pair(g: G, w: number, h: number, a: { src: number; zoom: number } | null, b: { src: number; zoom: number } | null, active: 0 | 1, shade: string) {
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  const gap = Math.round(w * 0.006), pw = (w - gap) / 2;
  [a, b].forEach((p, i) => { if (!p) return; g.save(); g.translate(i * (pw + gap), 0); scene(g, pw, h, p.src, p.zoom * 1.0); if (i !== active) { g.fillStyle = shade; g.fillRect(0, 0, pw, h); } g.restore(); });
}

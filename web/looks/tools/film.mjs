// Records the editor at work, frame by frame on a clock of its own, so a slow machine still gives a smooth film.
// It shows how things move, not how fast a device draws them.
import { spawn } from "node:child_process";
import { open } from "./drive.mjs";
const FPS = 30, CLOCK = () => {
  let t = 0, id = 0; const raf = new Map(), timers = new Map(); performance.now = () => t; Date.now = () => 1.7e12 + t;
  window.requestAnimationFrame = (f) => (raf.set(++id, f), id); window.cancelAnimationFrame = (i) => raf.delete(i);
  window.setTimeout = (f, ms = 0, ...a) => (timers.set(++id, { at: t + ms, f: () => f(...a) }), id); window.clearTimeout = (i) => timers.delete(i);
  window.__step = (ms) => { for (let k = 0; k < 2; k++) { t += ms / 2; for (const [i, x] of [...timers]) if (x.at <= t) { timers.delete(i); x.f(); } const now = [...raf]; raf.clear(); for (const [, f] of now) f(t); for (const a of document.getAnimations()) { a.pause(); const end = a.effect.getComputedTiming().endTime, c = (a.currentTime ?? 0) + ms / 2; if (c >= end) a.finish(); else a.currentTime = c; } } };
  window.__finger = (x, y, on) => { let e = document.getElementById("finger"); if (!e) { e = document.createElement("div"); e.id = "finger"; e.style.cssText = "position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(255,255,255,.38);border:2px solid rgba(255,255,255,.95);box-shadow:0 1px 8px rgba(0,0,0,.45);z-index:99;pointer-events:none"; document.documentElement.append(e); } e.style.transform = `translate(${x}px,${y}px) scale(${on ? 0.8 : 1})`; e.style.opacity = on ? 1 : window.__mouse ? 0.75 : 0; };
};
const SIZE = { desktop: "wide", fold: "fold", phone: "phone" };
async function film(name, kind, theme) {
  const mute = kind === "mute", phone = name !== "desktop", t = await open(SIZE[name], { theme, q: `video=${mute ? "loaf&t=4" : "talk&t=6"}&agent=off`, o: { deviceScaleFactor: phone ? 2 : 1.5 }, before: CLOCK }), p = t.p; for (let i = 0; i < 24; i++) await p.evaluate(() => window.__step?.(33));
  await p.evaluate((m) => { window.__mouse = m; }, !phone);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(FPS), "-i", "-", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "19", "-preset", "medium", "-colorspace", "bt709", "-color_range", "tv", "-movflags", "+faststart", `out/${name}-${kind}.mp4`]);
  let n = 0, at = [phone ? 300 : 900, phone ? 700 : 600], isDown = false;
  const frame = async () => { await p.evaluate((ms) => window.__step(ms), 1000 / FPS); const s = await t.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 94 }); if (!ff.stdin.write(Buffer.from(s.data, "base64"))) await new Promise((r) => ff.stdin.once("drain", r)); n++; };
  const show = (x, y) => p.evaluate(([x, y, d]) => window.__finger(x, y, d), [x, y, isDown]), rest = async (s) => { for (let i = 0; i < s * FPS; i++) await frame(); };
  const ev = async (k, x, y) => { if (phone) { if (k !== "hover") await t.touch(k === "down" ? "touchStart" : k === "up" ? "touchEnd" : "touchMove", x, y); } else if (k === "down") { await p.mouse.move(x, y); await p.mouse.down(); } else if (k === "up") await p.mouse.up(); else await p.mouse.move(x, y); };
  const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), flat = (k) => k, go = async (to, s, e = ease) => { const [x, y] = at, N = Math.max(2, Math.round(s * FPS)); for (let i = 1; i <= N; i++) { const k = e(i / N); at = [x + (to[0] - x) * k, y + (to[1] - y) * k]; await ev(isDown ? "move" : "hover", ...at); await show(...at); await frame(); } };
  const reach = async (to) => { if (phone) at = to; else await go(to, 0.45); }, press = async () => { isDown = true; await ev("down", ...at); await show(...at); await frame(); await frame(); }, lift = async () => { await ev("up", ...at); isDown = false; await show(...at); await frame(); }, tap = async (to) => { await reach(to); await press(); await lift(); };
  const D = (f, a) => p.evaluate(f, a), act = async (label) => { const b = await p.getByRole("button", { name: label, exact: true }).last().boundingBox(); await tap([b.x + b.width / 2, b.y + b.height / 2]); }, word = async (q, side = 0.5) => { const b = await p.locator(".w:not(.gone)", { hasText: q }).first().boundingBox(); return [b.x + b.width * side, b.y + b.height / 2]; };
  const T = async () => { const b = await p.locator(".track").boundingBox(), l = await D(() => window.timeline.o.lanes); return { mid: b.x + b.width / 2, y: b.y + l.pics[0] + l.pics[1] * 0.55, w: b.width }; }, edge = (side) => D((side) => { const d = window.desk, tl = window.timeline; let a = 0; for (const c of d.s.clips) { if (c.id === d.sel.id) return tl.cv.getBoundingClientRect().x + tl.pos(side === "in" ? a : a + c.out - c.in); a += c.out - c.in; } }, side);
  // Onto the middle of the next long clip, so the finger lands on the clip and not on an edge.
  const middle = async (skip = 0) => { await D((skip) => { const d = window.desk; let a = 0, k = 0; for (const c of d.s.clips) { const n = c.out - c.in, m = a + n / 2; a += n; if (n > 2.2 && m > d.time - 0.5 && k++ >= skip) return d.glide(m); } }, skip); await rest(0.6); };
  await rest(0.6);
  if (!mute) {
    // Strike words out, open the cut again, and pull it.
    await reach(await word("It")); await reach(await word("terrible", 0.2)); await press(); await go(await word("terrible", 0.9), 0.3); await go(await word("stale", 0.6), 0.9); await rest(0.2); await lift(); await rest(0.6); await act("Cut"); await rest(1);
    if (name === "phone") { const h = await p.locator(".handle").boundingBox(); await reach([h.x + h.width / 2, h.y + 10]); await press(); await go([at[0], at[1] - 150], 0.7); await lift(); await rest(0.7); }
  }
  let L = await T(); await reach([L.mid + 90, L.y]); await press(); await go([L.mid - 110, L.y], 0.32, flat); await lift(); await rest(0.6); await reach([L.mid - 20, L.y]); await press(); await go([L.mid + 60, L.y], 0.4, flat); await lift(); await rest(0.9);
  // Choose a clip in the timeline: the text has it chosen too. Trim it, here and there.
  await middle(); await tap([L.mid + 14, L.y]); await rest(0.8); let x = await edge("out"); const last = innerX(name), side = x < last - 12 ? "out" : "in", s = side === "out" ? -1 : 1; x = await edge(side); await reach([x + s * 5, L.y]); await press(); await go([x + s * 75, L.y], 1); await rest(0.3); await go([x + s * 40, L.y], 0.5); await rest(0.2); await lift(); await rest(0.8);
  if (!mute) { const g = await D(() => { const r = document.querySelector(".grip-drop.to").getBoundingClientRect(); return [r.x, r.y + 38]; }); await reach(g); await press(); await go([g[0] - 60, g[1]], 0.9); await go([g[0] - 10, g[1]], 0.6); await rest(0.2); await lift(); await rest(0.8); }
  await D(() => window.desk.select(null)); await rest(0.4);
  // Lift a clip out and put it elsewhere.
  await middle(1); L = await T(); await reach([L.mid + 10, L.y]); await press(); await rest(0.6); await go([L.mid + 20, L.y - 30], 0.35); await go([L.mid + (name === "phone" ? 120 : 200), L.y - 34], 1); await rest(0.3); await lift(); await rest(1.1); await D(() => window.desk.select(null));
  if (!mute) { await D(() => { window.desk.glide(4); }); await rest(1.2); const S = p.locator("section").first(); if (!phone) { const b = await S.boundingBox(); await go([b.x + 100, b.y + 20], 0.4); } const b = await S.locator(".grip").boundingBox(); await reach([b.x + 16, b.y + 18]); await press(); await rest(0.3); await go([b.x + 18, b.y + 18 + (name === "phone" ? 80 : 120)], 0.9); await rest(0.3); await lift(); await rest(1.2); }
  await D(() => window.desk.ask()); await rest(3.8); await act("Keep"); await rest(1.2);
  if (name === "phone" && !mute) { const m = await p.locator(".handle").boundingBox(); await tap([m.x + m.width / 2, m.y + 10]); await rest(0.8); }
  ff.stdin.end(); await new Promise((r) => ff.on("close", r)); console.log(name, kind, n, "frames"); await t.done();
}
const innerX = (n) => ({ desktop: 1440, fold: 720, phone: 390 })[n];
const all = [["phone", "talk", "light"], ["desktop", "talk", "light"], ["fold", "talk", "dark"], ["phone", "mute", "dark"], ["desktop", "mute", "dark"]].filter(([a, b]) => !process.argv[2] || process.argv[2].split(",").includes(`${a}-${b}`));
await Promise.all(all.map((a) => film(...a).catch((e) => console.log(a.join(" "), "FAILED", String(e).slice(0, 300)))));

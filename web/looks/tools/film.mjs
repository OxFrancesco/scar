// Records the main gesture of each direction, frame by frame on a clock of its own, so a slow machine still gives a smooth film.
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
async function film(f, phone, theme) {
  const t = await open(f, { phone, theme, q: "at=edit&agent=off&t=46.2", o: { deviceScaleFactor: phone ? 2 : 1.5 }, before: CLOCK }), p = t.p; for (let i = 0; i < 20; i++) await p.evaluate(() => window.__step?.(33));
  await p.evaluate((m) => { window.__mouse = m; }, !phone);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(FPS), "-i", "-", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "19", "-preset", "medium", "-colorspace", "bt709", "-color_range", "tv", "-movflags", "+faststart", `out/${f}-${phone ? "phone" : "desktop"}.mp4`]);
  let n = 0, at = [phone ? 300 : 900, phone ? 700 : 600], isDown = false;
  const frame = async () => { await p.evaluate((ms) => window.__step(ms), 1000 / FPS); const s = await t.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 94 }); if (!ff.stdin.write(Buffer.from(s.data, "base64"))) await new Promise((r) => ff.stdin.once("drain", r)); n++; };
  const show = (x, y) => p.evaluate(([x, y, d]) => window.__finger(x, y, d), [x, y, isDown]);
  const rest = async (s) => { for (let i = 0; i < s * FPS; i++) await frame(); };
  const ev = async (k, x, y) => { if (phone) { if (k !== "hover") await t.touch(k === "down" ? "touchStart" : k === "up" ? "touchEnd" : "touchMove", x, y); } else if (k === "down") { await p.mouse.move(x, y); await p.mouse.down(); } else if (k === "up") await p.mouse.up(); else await p.mouse.move(x, y); };
  const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), go = async (to, s, e = ease) => { const [x, y] = at, N = Math.max(2, Math.round(s * FPS)); for (let i = 1; i <= N; i++) { const k = e(i / N); at = [x + (to[0] - x) * k, y + (to[1] - y) * k]; await ev(isDown ? "move" : "hover", ...at); await show(...at); await frame(); } };
  const reach = async (to) => { if (phone) { at = to; } else await go(to, 0.45); }, press = async () => { isDown = true; await ev("down", ...at); await show(...at); await frame(); await frame(); }, lift = async () => { await ev("up", ...at); isDown = false; await show(...at); await frame(); };
  const tap = async (to) => { await reach(to); await press(); await lift(); };
  const mid = async (q, n = 0) => { const b = await p.locator(q).nth(n).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }, act = async (label) => { const b = await p.getByText(label, { exact: true }).last().boundingBox(); await tap([b.x + b.width / 2, b.y + b.height / 2 - (phone ? 14 : 0)]); };
  const D = (fn, a) => p.evaluate(fn, a), flick = (k) => k, B = await p.locator(".timeline").boundingBox();
  await rest(0.5);
  if (f !== "words") {
    const X = f === "tape", H = X ? B.width / 2 : B.height * 0.36, pic = X ? B.y + (phone ? 116 : 98) : B.x + (phone ? 52 : 104), P = (a, c = pic) => (X ? [B.x + a, c] : [c, B.y + a]);
    const edge = async (side) => H + (await D((s) => { const d = window.desk; let a = 0; for (const c of d.s.clips) { if (c.id === d.sel?.id) return ((s === "in" ? a : a + c.out - c.in) - d.now) * window.timeline.scale; a += c.out - c.in; } return 0; }, side));
    // Pull, let go, catch it.
    await reach(P(H + (X ? 90 : 150))); await press(); await go(P(H - (X ? 90 : 60)), 0.35, flick); await lift(); await rest(0.55); at = P(H + 10); await press(); await go(P(H + (X ? 130 : 110)), 0.45, flick); await lift(); await rest(1.1);
    // Choose the clip at the playhead and trim it.
    await D(() => window.desk.glide(47.4)); await rest(0.7); await tap(P(H + (X ? 40 : 30))); await rest(0.5);
    const side = (await edge("out")) < (X ? B.width : B.height) - 20 ? "out" : "in", e = await edge(side), s = side === "out" ? -1 : 1; await reach(P(e + s * 5)); await press(); await go(P(e + s * 5 + s * (X ? 96 : 74)), 1.1); await go(P(e + s * 5 + s * (X ? 60 : 44)), 0.6); await rest(0.3); await lift(); await rest(0.6);
    // Lift it out and put it elsewhere.
    await D(() => window.desk.select(null)); await rest(0.4); await reach(P(H + 10)); await press(); await rest(0.55); await go(P(H + 34, pic + (X ? -44 : 26)), 0.4); await go(P(H + (X ? (phone ? 118 : 210) : 150), pic + (X ? -48 : 30)), 1.1); await rest(0.4); await lift(); await rest(1.0); await D(() => window.desk.select(null));
    if (!X) { await reach([B.x + (phone ? 14 : 58), B.y + H + 50]); await press(); await go([B.x + (phone ? 120 : 176), B.y + H + 52], 0.4, flick); await lift(); await rest(0.6); }
    // Take words out.
    const w = await D(() => { const t = window.timeline, W = t.words.filter((w) => (t.o.axis === "x" ? w.x > 30 && w.x + w.w < t.W - 60 : w.y > t.H * 0.42 && w.y < t.H * 0.8)), k = W.map((_, i) => W.slice(i, i + 3)).find((q) => q.length === 3 && q.every((w) => w.id === q[0].id) && t.words.find((w) => w.id === q[0].id) !== q[0]) ?? W.slice(0, 3); return k.map((r) => [r.x + r.w / 2, r.y + r.h / 2]); });
    if (w.length === 3) { const q = w.map(([x, y]) => [B.x + x, B.y + y]); await reach(q[0]); await press(); if (phone) await rest(0.5); await go(q[1], 0.35); await go(q[2], 0.35); await rest(0.2); await lift(); await rest(0.4); if (phone) await act("Cut"); else await act("Cut"); await rest(0.7); }
  } else {
    const word = async (q, side = 0.5) => { const b = await p.locator(".w", { hasText: q }).first().boundingBox(); return [b.x + b.width * side, b.y + b.height / 2]; };
    await D(() => window.desk.seek(4)); await rest(0.3);
    if (!phone) for (const q of ["years", "bread was".split(" ")[0], "terrible"]) await go(await word(q), 0.4);
    await reach(await word("People")); await press(); await go(await word("kind", 0.8), 0.5); await go(await word("croissants", 0.7), 0.8); await rest(0.2); await lift(); await rest(0.6); await act("Cut"); await rest(0.9);
    const j = await p.locator(".join.more").nth(1).boundingBox(); await tap([j.x + 1, j.y + 8]); await rest(0.9);
    const g = await D(() => { const r = document.querySelector(".grip-drop.to").getBoundingClientRect(); return [r.x + 6, r.y + 34]; }); await reach(g); await press(); const back = await word("were"); await go([back[0], back[1] + 20], 0.8); await go([back[0] - 8, back[1] + 20 - 34], 0.7); await go([back[0] - 30, back[1] - 14], 0.4); await rest(0.4); await lift(); await rest(0.9); await D(() => window.desk.select(null)); await rest(0.5);
    const S = p.locator("section").nth(phone ? 0 : 1); let b = await S.boundingBox(); if (!phone) await go([b.x + 100, b.y + 20], 0.4); b = await S.locator(".grip").boundingBox(); await reach([b.x + 16, b.y + 18]); await press(); await rest(0.3); await go([b.x + 18, b.y + 18 + (phone ? 120 : 130)], 1); await rest(0.3); await lift(); await rest(1.1);
  }
  // The agent works in the same file. Its change waits while something is held.
  await D(() => { window.desk.select(null); window.desk.ask("cut"); }); await rest(1.2);
  if (f === "words") await rest(1.6); else { const X = f === "tape", H = X ? B.width / 2 : B.height * 0.36, c = X ? B.y + 100 : B.x + (phone ? 52 : 104), P = (a) => (X ? [B.x + a, c] : [c, B.y + a]); await reach(P(H + 60)); await press(); await go(P(H - 50), 0.6, flick); await go(P(H + 20), 0.8); await rest(0.3); await lift(); await rest(0.6); }
  await rest(1.8); await p.screenshot({ path: `out/film-end-${f}-${phone ? "phone" : "desktop"}.png` });
  ff.stdin.end(); await new Promise((r) => ff.on("close", r)); console.log(f, phone ? "phone" : "desktop", n, "frames"); await t.done();
}
const only = process.argv[2]?.split(",") ?? ["words", "tape", "column"], kinds = process.argv[3] ? [process.argv[3] === "phone"] : [true, false];
await Promise.all(only.flatMap((f) => kinds.map((k) => film(f, k, k ? "dark" : "light").catch((e) => console.log(f, k, String(e).slice(0, 300))))));

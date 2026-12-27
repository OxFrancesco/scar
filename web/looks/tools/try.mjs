// Works every gesture the way a person would and says what the edit became. Real events, real time.
import { open } from "./drive.mjs";
const only = process.argv[2]?.split(",") ?? ["tape", "column", "words"];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const st = (p) => p.evaluate(() => { const d = window.desk, s = d.s; let t = 0; return { now: +d.now.toFixed(2), n: s.clips.length, total: +s.clips.reduce((a, c) => a + c.out - c.in, 0).toFixed(2), sel: d.sel && { ...d.sel }, past: d.past.length, ids: s.clips.map((c) => c.id).join(","), clips: s.clips.map((c) => { const a = t; t += c.out - c.in; return [c.id, +a.toFixed(3), +(c.out - c.in).toFixed(3)]; }) }; });
const diff = (a, b) => `now ${a.now}→${b.now}  clips ${a.n}→${b.n}  length ${a.total}→${b.total}  order ${a.ids === b.ids ? "same" : "changed"}  sel ${JSON.stringify(b.sel)}  undo ${a.past}→${b.past}`;
async function drag(t, pts, { hold = 0, steps = 14, shot, ms = 14, mouse = false, end = 0 } = {}) {
  const [a, ...r] = pts; if (mouse) { await t.p.mouse.move(a[0], a[1]); await t.p.mouse.down(); } else await t.touch("touchStart", a[0], a[1]); if (hold) await wait(hold); let [x, y] = a;
  for (const [u, v] of r) { for (let i = 1; i <= steps; i++) { const px = x + ((u - x) * i) / steps, py = y + ((v - y) * i) / steps; if (mouse) await t.p.mouse.move(px, py); else await t.touch("touchMove", px, py); await wait(ms); } x = u; y = v; }
  if (end) await wait(end); if (shot) await t.p.screenshot({ path: `out/try-${shot}.png` }); if (mouse) await t.p.mouse.up(); else await t.touch("touchEnd");
}
const tap = async (t, x, y) => { await t.touch("touchStart", x, y); await wait(40); await t.touch("touchEnd"); await wait(120); };
const step = async (t, name, f) => { const a = await st(t.p); await f(); await wait(1100); const b = await st(t.p); console.log(`  ${name}: ${diff(a, b)}`); return b; };
const box = (p, q) => p.locator(q).first().boundingBox();

for (const f of only) for (const phone of [true, false]) {
  const t = await open(f, { phone, theme: phone ? "dark" : "light", q: "at=edit&agent=off&t=46.2" }), p = t.p, k = `${f}-${phone ? "phone" : "desktop"}`, m = { mouse: !phone }; console.log(k); const B = await box(p, ".timeline");
  if (f !== "words") {
    const X = f === "tape", cx = B.x + B.width / 2, cy = B.y + B.height * 0.36;
    const pic = X ? B.y + (phone ? 110 : 95) : B.x + (phone ? 50 : 100), at = (along, c = pic) => (X ? [B.x + along, c] : [c, B.y + along]), L = X ? B.width : B.height, H = X ? L / 2 : L * 0.36;
    await step(t, "pull and let go", () => drag(t, [at(H + 60), at(H - 60)], { ...m, steps: 8 }));
    await p.evaluate(() => window.desk.seek(46.2));
    await step(t, "tap a clip", async () => { const [x, y] = at(H + 20); if (phone) await tap(t, x, y); else await p.mouse.click(x, y); });
    await wait(400); let s = await st(p); const pps = await p.evaluate(() => window.timeline.scale), sel = s.clips.find((c) => c[0] === s.sel?.id), edge = H + (sel[1] + sel[2] - s.now) * pps, e0 = H + (sel[1] - s.now) * pps;
    console.log("   edge at", Math.round(e0), Math.round(edge), "of", Math.round(L));
    if (edge < L - 5) await step(t, "trim the end", () => drag(t, [at(edge - 5), at(edge - 5 - 70)], { ...m, shot: `${k}-trim`, end: 150 }));
    s = await st(p); const z2 = await p.evaluate(() => window.timeline.scale), c2 = s.clips.find((c) => c[0] === s.sel?.id); const e1 = H + (c2[1] - s.now) * z2;
    if (e1 > 5) await step(t, "trim the start", () => drag(t, [at(e1 + 5), at(e1 + 5 + 50)], { ...m, end: 150, shot: `${k}-trimin` }));
    await p.evaluate(() => { window.desk.select(null); window.desk.seek(46.2); }); await wait(400);
    await step(t, "lift and move", () => drag(t, X ? [at(H + 30), at(H + 30, pic - 40), at(H + (phone ? 120 : 300), pic - 40), at(H + (phone ? 130 : 310), pic - 38)] : [at(H + 8), at(H + 12, pic + 20), at(H + 150, pic + 20), at(H + 156, pic + 20)], { ...m, hold: 500, steps: 18, shot: `${k}-lift` }));
    await p.evaluate(() => window.desk.undo()); await wait(500);
    if (!X) await step(t, "slice across", () => drag(t, [[B.x + 20 + (phone ? 0 : 40), B.y + H + 40], [B.x + (phone ? 110 : 160), B.y + H + 41]], { ...m, shot: `${k}-slice` }));
    else await step(t, "split", async () => { if (phone) await p.getByText("Split").tap(); else await p.keyboard.press("s"); });
    await p.evaluate(() => { window.desk.select(null); window.desk.seek(46.2); }); await wait(200);
    const w = X ? at(H, B.y + (phone ? 202 : 170)) : [B.x + (phone ? 120 : 185), B.y + H + 10];
    await step(t, "pick words and cut", async () => { if (phone) await drag(t, [w, X ? [w[0] + 90, w[1]] : [w[0] + 90, w[1] + 48]], { hold: 480, shot: `${k}-words` }); else await drag(t, [w, X ? [w[0] + 150, w[1]] : [w[0] + 90, w[1] + 48]], { ...m, shot: `${k}-words` }); await wait(150); const b = await st(p); console.log("   chosen", JSON.stringify(b.sel)); if (phone) await p.locator(".act").first().tap(); else await p.keyboard.press("Delete"); });
    if (phone) { const r = await box(p, X ? ".roller" : ".overview"); await step(t, X ? "roll" : "jump on the whole", () => drag(t, X ? [[r.x + 200, r.y + 30], [r.x + 140, r.y + 30]] : [[r.x + 15, r.y + 200], [r.x + 15, r.y + 260]], { end: 100 })); }
  } else {
    const word = async (q) => { const e = p.locator(".w", { hasText: q }).first(); await e.scrollIntoViewIfNeeded(); const b = await e.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const a = await word("terrible"), b = [a[0] + 10, a[1] + 36];
    await step(t, "drag over words", () => drag(t, [a, [a[0] + 40, a[1]], b], { ...m, shot: `${k}-select` })); await p.screenshot({ path: `out/try-${k}-selected.png` });
    const h = await p.evaluate(() => { const r = document.querySelector(".grip-drop.to").getBoundingClientRect(); return [r.x, r.y + 38]; });
    await step(t, "pull the drop", () => drag(t, [h, [h[0] + 90, h[1]]], { ...m }));
    await step(t, "cut", async () => { if (phone) await p.locator(".act").first().tap(); else await p.keyboard.press("Delete"); });
    const j = p.locator(".join.more").nth(1), jb = await j.boundingBox(); await step(t, "open a cut", async () => { if (phone) await tap(t, jb.x + 1, jb.y + 8); else await p.mouse.click(jb.x + 1, jb.y + 8); }); await wait(400); await p.screenshot({ path: `out/try-${k}-cut.png` });
    const g = await p.evaluate(() => { const r = document.querySelector(".grip-drop.from").getBoundingClientRect(); return [r.x, r.y + 38]; });
    await step(t, "pull the strike", () => drag(t, [g, [g[0] - 90, g[1]]], { ...m, shot: `${k}-strike`, end: 100 })); await wait(400);
    const S = await box(p, ".timeline"); await step(t, "trim in the strip", () => drag(t, [[S.x + S.width / 2 + 6, S.y + S.height / 2], [S.x + S.width / 2 + 60, S.y + S.height / 2]], { ...m, shot: `${k}-strip`, end: 100 }));
    await p.evaluate(() => { window.desk.select(null); document.querySelector(".page").scrollTop = 0; }); await wait(300);
    const sec = p.locator("section").nth(1); if (!phone) await sec.hover(); const gr = await sec.locator(".grip").boundingBox();
    await step(t, "move a part", () => drag(t, [[gr.x + 15, gr.y + 20], [gr.x + 17, gr.y + 60], [gr.x + 17, gr.y + 150]], { ...m, hold: 60, steps: 16, shot: `${k}-move`, end: 150 }));
  }
  await p.screenshot({ path: `out/try-${k}-end.png` });
  await t.done();
}

// How closely things follow the finger, and how long a frame takes. A cloud browser draws in software, so times here say little about a phone.
import { open } from "./drive.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const f of ["tape", "column"]) for (const phone of [true, false]) {
  const t = await open(f, { phone, q: "at=edit&agent=off&t=46.2" }), p = t.p, X = f === "tape", B = await p.locator(".timeline").boundingBox(), H = X ? B.width / 2 : B.height * 0.36, across = X ? B.y + (phone ? 110 : 95) : B.x + (phone ? 50 : 100);
  const at = (a) => (X ? [B.x + a, across] : [across, B.y + a]), down = (a) => (phone ? t.touch("touchStart", ...at(a)) : p.mouse.move(...at(a)).then(() => p.mouse.down())), move = (a) => (phone ? t.touch("touchMove", ...at(a)) : p.mouse.move(...at(a))), up = () => (phone ? t.touch("touchEnd") : p.mouse.up());
  await p.evaluate(() => { window.gaps = []; let l = 0; const f = (t) => { if (l) window.gaps.push(t - l); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  // Pull: the picture under the finger stays under it.
  let worst = 0; await down(H + 60); await move(H + 48); await wait(60); const t0 = await p.evaluate((a) => window.timeline.at(a), H + 48); for (let i = 1; i <= 60; i++) { const a = H + 48 - i * 3; await move(a); await wait(16); worst = Math.max(worst, Math.abs((await p.evaluate((q) => window.timeline.pos(q), t0)) - a)); } await up(); const gaps = await p.evaluate(() => window.gaps.sort((a, b) => a - b)); await wait(1500);
  // Trim: the edge stays under the finger, but for the snap to a word (8 px at most).
  await p.evaluate(() => { const d = window.desk; d.stop(); d.seek(46.2); let a = 0; for (const c of d.s.clips) { if (46.2 < a + c.out - c.in) { d.select({ kind: "clip", id: c.id }); break; } a += c.out - c.in; } }); await wait(900);
  const edge = () => p.evaluate(() => { const d = window.desk; let a = 0; for (const c of d.s.clips) { if (c.id === d.sel.id) return window.timeline.pos(a); a += c.out - c.in; } }), e0 = await edge(); let off = [], free = 0;
  await down(e0 + 5); for (let i = 1; i <= 50; i++) { await move(e0 + 5 + i * 2); await wait(16); const d = Math.abs((await edge()) - (e0 + i * 2)); off.push(d); if (d < 0.5) free++; } await up();
  console.log(`${f} ${phone ? "phone" : "desktop"}: pull off by ${worst.toFixed(2)} px at most; trim off by ${Math.max(...off).toFixed(1)} px at most, exact in ${free} of 50 steps, rest snapped to a word; frame gap while pulling: middle ${gaps[gaps.length >> 1].toFixed(1)} ms, slowest 5% ${gaps[Math.floor(gaps.length * 0.95)].toFixed(1)} ms`);
  // The part of a frame that is ours to draw.
  await p.evaluate(() => window.desk.seek(60)); await wait(200); console.log("   script per frame:", (await p.evaluate(() => { const n = 60, a = performance.now(); for (let i = 0; i < n; i++) { window.desk.now = 60 + i / 30; window.timeline.draw(); } return (performance.now() - a) / n; })).toFixed(2), "ms for the timeline"); await t.done();
}

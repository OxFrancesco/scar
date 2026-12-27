// Opening, a new file, the panels, the agent's change while something is held, and the export.
import { open } from "./drive.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), only = process.argv[2]?.split(",") ?? ["words", "tape", "column"];
for (const f of only) for (const phone of [true, false]) {
  const k = `${f}-${phone ? "phone" : "desktop"}`, t = await open(f, { phone, theme: phone ? "light" : "dark", q: "agent=off" }), p = t.p, shot = (n) => p.screenshot({ path: `out/more-${k}-${n}.png` });
  await shot("open"); await p.getByText("Open a video").click(); await wait(1500); await shot("raw"); await wait(3000); await p.evaluate(() => window.desk.ask()); await wait(1000); await shot("work"); await wait(2600); await shot("done");
  console.log(k, await p.evaluate(() => [window.desk.agent.text, window.desk.s.clips.length, window.desk.changes.length]));
  await p.locator(".agent .btn").first().click(); await wait(500); console.log("  undone", await p.evaluate(() => [window.desk.s.clips.length, window.desk.s.layers.length]));
  await p.getByLabel("Videos").click(); await wait(200); await p.getByText("Bakery talk").click(); await wait(400);
  // The agent's change waits while a clip is held.
  await p.evaluate(() => { window.desk.seek(9); window.desk.begin(); window.desk.ask("cut"); }); await wait(2800); const held = await p.evaluate(() => window.desk.s.clips.length); await p.evaluate(() => window.desk.commit()); await wait(900); console.log("  held", held, "let go", await p.evaluate(() => window.desk.s.clips.length)); await shot("agent");
  await p.evaluate(() => { const d = window.desk; d.edit((s) => ({ ...s, music: 0.6 })); d.undo(); }); console.log("  my undo keeps Claude's", await p.evaluate(() => [window.desk.s.clips.length, window.desk.s.music]));
  await p.getByText("Sound", { exact: true }).first().click().catch(() => {}); await wait(500); await shot("sound"); await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelector(".behind")?.dispatchEvent(new PointerEvent("pointerdown"))); await wait(500);
  await p.evaluate(() => { window.desk.select(null); window.desk.seek(1.6); }); const c = await p.locator(".picture").first().boundingBox(); await p.mouse.click(c.x + c.width / 2, c.y + c.height * 0.86); await wait(600); if (phone) await p.getByText("Edit", { exact: true }).click(); await wait(500); await shot("title"); await p.evaluate(() => document.querySelector(".behind")?.dispatchEvent(new PointerEvent("pointerdown"))); await wait(500);
  await p.locator(".top .btn.default").click(); await wait(500); await shot("export"); await p.locator(".body .btn.default").click(); await wait(2200); await shot("exporting"); await wait(3600); await shot("exported"); await t.done();
}

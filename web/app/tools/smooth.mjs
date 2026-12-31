// node smooth.mjs DIST FILM.json [SECONDS]: how smoothly `scar edit` plays a timeline on a screen with 120 pictures a second. DIST is built with --dev.
// A browser without a window only has 60, so the video thread gets a clock of its own with 120. Every picture has to be drawn in the 8.3 ms until the next.
// GPU=1 takes the computer's own graphics chip.
import { spawn } from "node:child_process"
import { realpathSync } from "node:fs"
import { createRequire } from "node:module"
const root = realpathSync(new URL("../../..", import.meta.url)), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core"), [, , dist, film, seconds = "5"] = process.argv
const p = spawn(process.env.SCAR ?? `${root}/edit/scar`, ["edit", film, "--no-open", "--app", dist], { stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((r) => p.stdout.once("data", (d) => r(String(d).trim())))
const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required", "--ignore-gpu-blocklist", ...(process.env.GPU ? ["--use-angle=gl-egl"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])] })
try {
  const c = await b.newContext({ viewport: { width: 1512, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block" }), t = await c.newPage(); t.on("pageerror", (e) => console.log("page error", e.message))
  const clock = `{ let due = 0; const took = [], gl = OffscreenCanvas.prototype.getContext; self.requestAnimationFrame = (f) => { const now = performance.now(); due = Math.max(due + 1000 / 120, now); return setTimeout(() => { const a = performance.now(); f(a); took.push(performance.now() - a) }, Math.max(0, due - now)) }; self.ticks = took; let beat = performance.now(), stall = 0; setInterval(() => { const n = performance.now(); stall = Math.max(stall, n - beat); beat = n }, 4); let asked = 0, drawn = [], pics = 0; const F = WebGL2RenderingContext.prototype.fenceSync; WebGL2RenderingContext.prototype.fenceSync = function (...a) { pics++; return F.apply(this, a) }; const G = WebGL2RenderingContext.prototype, up = G.texImage2D; G.texImage2D = function (...a) { if (a.at(-1) instanceof VideoFrame) drawn.push(performance.now() - asked); return up.apply(this, a) }; self.addEventListener("message", (e) => { if (e.data?.do === "show") { asked = performance.now(); drawn = [] } if (e.data === "drawn") { e.stopImmediatePropagation(); self.postMessage({ reply: "drawn", first: drawn[0] ?? null, last: drawn.at(-1) ?? null, stall, pics }); stall = 0; pics = 0 } if (e.data === "ticks") { e.stopImmediatePropagation(); const v = took.splice(0).sort((a, b) => a - b), at = (q) => +(v[Math.min(v.length - 1, Math.floor(q * v.length))] ?? 0).toFixed(1); self.postMessage({ reply: "ticks", ticks: v.length, middle: at(.5), "95 %": at(.95), worst: at(1) }) } }) }\n`
  await t.route("**/stage.js", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: clock + await a.text() }) })
  await t.addInitScript(() => { const W = window.Worker; window.all = []; window.Worker = class extends W { constructor(...a) { super(...a); if (/stage/.test(String(a[0]))) window.all.push(this) } } })
  await t.goto(url); await t.getByRole("button", { name: /^play$/i }).waitFor({ timeout: 20000 }); await t.waitForTimeout(+(process.env.WAIT ?? 4000))
  const tell = (what) => t.evaluate((what) => new Promise((r) => { const w = window.all.at(-1), on = (e) => { if (e.data?.reply !== what) return; w.removeEventListener("message", on); r(e.data) }; w.addEventListener("message", on); w.postMessage(what) }), what), ticks = () => tell("ticks")
  for (let i = 0; i < +(process.env.TIMES ?? 2); i++) {
    await t.evaluate(() => window.scar({ seek: 0.1 })); await t.waitForTimeout(700); await ticks()
    const from = (await t.evaluate(() => window.scar())).now; await t.getByRole("button", { name: /^play$/i }).click(); await t.waitForTimeout(+seconds * 1000)
    await t.getByRole("button", { name: /^(pause|stop)$/i }).click(); await t.waitForTimeout(500); const s = await t.evaluate(() => window.scar()), fps = JSON.parse((await import("node:fs")).readFileSync(film, "utf8")).fps ?? 30, want = Math.round((s.now - from) * Math.min(fps, 120))
    console.log(film.split("/").at(-1), JSON.stringify({ wanted: want, ...s.played, "of all": `${(100 * s.played.shown / want).toFixed(0)} %` }), "ticks", JSON.stringify(await ticks()), JSON.stringify(s.light ?? null))
  }
  // Jumps: from the press until the exact picture is on its way to the screen.
  const first = [], last = [], stall = [], mid = (v) => { const s = v.filter((x) => x !== null).sort((a, b) => a - b), at = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? -1); return `middle ${at(.5)} ms, worst ${at(1)} (${s.length} of ${v.length})` }
  const long = (await t.evaluate(() => window.scar())).seconds; for (let i = 0; i < 14; i++) { await t.evaluate((x) => { window.scar({ seek: x }) }, long * ((i * 0.381 + 0.07) % 0.98)); await t.waitForTimeout(1100); const d = await tell("drawn"); first.push(d.first); last.push(d.last); stall.push(d.stall) }
  console.log(film.split("/").at(-1), "jumps: first picture", mid(first), "| last one", mid(last), "| thread busy at most", mid(stall))
  // A finger on the timeline: new pictures a second, and how evenly the page itself keeps up.
  await t.evaluate((x) => { window.scar({ seek: x }) }, long / 2); await t.waitForTimeout(1500); await tell("drawn")
  await t.evaluate(() => { const v = window.gaps = []; let l = performance.now(); const f = (n) => { v.push(n - l); l = n; if (window.gaps === v) requestAnimationFrame(f) }; requestAnimationFrame(f) })
  const line = await t.locator(".cutting .lanes").first().boundingBox().catch(() => null), x = 1058, y = (line?.y ?? 712) + 8, t0 = Date.now(); await t.mouse.move(x, y); await t.mouse.down(); for (let i = 0; Date.now() - t0 < 2500; i++) { await t.mouse.move(x - 260 * Math.sin((Date.now() - t0) / 400), y); await t.waitForTimeout(6) } const took = (Date.now() - t0) / 1000, d = await tell("drawn"); await t.mouse.up()
  const gaps = (await t.evaluate(() => { const v = window.gaps; window.gaps = null; return v })).slice(2).sort((a, b) => a - b)
  console.log(film.split("/").at(-1), `dragging: ${(d.pics / took).toFixed(0)} pictures a second, page frames late ${gaps.filter((g) => g > 25).length} of ${gaps.length}, worst ${gaps.at(-1)?.toFixed(0)} ms`)
} finally { await b.close(); p.kill("SIGINT") }

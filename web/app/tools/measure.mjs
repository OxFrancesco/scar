// node measure.mjs [wide phone]: how long things take with an hour of talk, and with a short one. Look at `uptime` first: the machine is shared.
import { open, wait } from "./drive.mjs"
import { execSync } from "node:child_process"
console.log(execSync("uptime").toString().trim())
const mid = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)], most = (l) => Math.max(...l), f = (x) => x.toFixed(1).padStart(6)
for (const size of process.argv.slice(2).length ? process.argv.slice(2) : ["wide", "phone"]) for (const files of [["Ridge walk.mp4", "ridge.json"], ["Hour.mp4", "hour.json"]]) {
  const s = await open(size), { p } = s, t0 = Date.now(); await s.choose(() => s.button("Open a video").click(), files); await p.locator(".app .doc section").first().waitFor({ timeout: 60000 }); console.log(`-- ${size}, ${files[0]}: open after ${Date.now() - t0} ms`); await wait(files[0] === "Hour.mp4" ? 25000 : 4000)
  const go = (o) => p.evaluate((o) => window.scar(o), o), a = await go(); console.log(`   ${a.words} words, ${a.seconds.toFixed(0)} s`)
  // Three hundred cuts first, as somebody who has worked on it for a while has.
  if (files[0] === "Hour.mp4") { for (let i = 0; i < 300; i++) await go({ time: "cut", row: 5 + i * 24 }); console.log(`   ${(await go()).text.length} letters of timeline after 300 cuts`) }
  for (const [what, n] of [["cut", 12], ["undo", 6], ["split", 6], ["sel", 8], ["trim", 12]]) {
    const all = []; for (let i = 0; i < n; i++) { const row = Math.floor(a.words * (0.1 + 0.8 * i / n)); if (what === "split" || what === "trim") await go({ seek: a.seconds * (0.1 + 0.7 * i / n) }); all.push(await go({ time: what, row })); await wait(60) }
    console.log(`   ${what.padEnd(6)} call ${f(mid(all.map((x) => x.call)))} (most ${f(most(all.map((x) => x.call)))}), of it core ${f(mid(all.map((x) => x.core ?? 0)))}, then the frame ${f(mid(all.map((x) => x.frame)))} ms`)
  }
  const m = await s.cdp.send("Performance.enable").then(() => s.cdp.send("Performance.getMetrics")); console.log(`   the page holds ${(m.metrics.find((x) => x.name === "JSHeapUsedSize").value / 1e6).toFixed(0)} MB; ${s.errors.slice(0, 2)}`); await s.done()
}

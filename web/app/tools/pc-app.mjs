// node pc-app.mjs: proves `scar edit` serving the real built web/app/dist.
// Opens a timeline straight from disk, edits in the browser, hears an external `scar strike` live, undoes only its own edit, reloads, and exports with the native engine.
import { execFileSync, spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright-core"
import { FILES, OUT, wait } from "./drive.mjs"

const ROOT = process.env.SCAR_ROOT ?? `${process.env.HOME}/work/app/src`
const SCAR = `${ROOT}/edit/scar`
const APP = `${ROOT}/web/app/dist`
let bad = 0, n = 0
const ok = (what, good, more = "") => { n++; if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const until = async (f, ms = 25000) => { const end = Date.now() + ms; while (Date.now() < end) { try { const x = await f(); if (x) return x } catch {} await wait(100) } return undefined }

const work = realpathSync(mkdtempSync(join(tmpdir(), "scar-pc-app-")))
const dir = `${work}/project`, home = `${work}/home`
mkdirSync(dir, { recursive: true }); mkdirSync(home, { recursive: true })
cpSync(`${FILES}/Ridge walk.mp4`, `${dir}/talk.mp4`)
cpSync(`${FILES}/ridge.json`, `${dir}/talk.json`)
writeFileSync(`${dir}/film.json`, JSON.stringify({
  clips: [{ id: "talk", src: "talk.mp4", in: 0, out: 12 }],
  words: { "talk.mp4": "talk.json" },
}, null, 2))

const env = { ...process.env, PATH: `${process.env.HOME}/.blood/toolchains/v0.0.19:${process.env.PATH ?? ""}`, HOME: home, XDG_STATE_HOME: `${home}/state`, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? `${process.env.HOME}/.cache` }
const proc = spawn(SCAR, ["edit", `${dir}/film.json`, "--no-open", "--app", APP], { env, stdio: ["ignore", "pipe", "pipe"] })
let errLog = ""
proc.stderr.on("data", (d) => { errLog += d.toString() })

const url = await new Promise((resolve, reject) => {
  let buf = ""
  const t = setTimeout(() => reject(new Error(`scar edit did not print URL. stderr: ${errLog}`)), 60000)
  proc.stdout.on("data", (d) => {
    buf += d.toString()
    const line = buf.split("\n")[0]?.trim()
    if (line && line.startsWith("http://")) { clearTimeout(t); resolve(line) }
  })
  proc.on("exit", (code) => { clearTimeout(t); reject(new Error(`scar edit exited ${code}: ${errLog}`)) })
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--force-color-profile=srgb", "--autoplay-policy=user-gesture-required"] })
const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const p = await ctx.newPage()
  p.on("pageerror", (e) => errors.push(`page: ${e.message}`))
  p.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`) })
  const button = (name) => p.getByRole("button", { name, exact: true })
  const state = () => p.evaluate(() => window.scar?.())

  await p.goto(url)
  ok("the timeline opens straight into the editor", Boolean(await until(() => p.locator(".app").count(), 20000)))
  ok("the key is cleared from the address", !p.url().includes("#key="), p.url())
  const drawn = await until(async () => (await state())?.drawn > 2000, 20000)
  const s0 = await state()
  ok("footage streams from the computer and draws", Boolean(drawn), `${s0?.words} words, ${s0?.seconds?.toFixed(1)} s`)
  await p.screenshot({ path: `${OUT}/pc-open.jpg`, type: "jpeg", quality: 80 })

  // Strike two words in the browser UI.
  await p.locator(".doc .w").nth(2).click()
  await wait(200)
  await p.keyboard.press("Delete")
  const saved1 = await until(() => {
    const doc = JSON.parse(readFileSync(`${dir}/film.json`, "utf8"))
    return doc.clips[0]?.struck?.length === 1
  }, 10000)
  ok("striking a word saves to disk", Boolean(saved1))

  // An external CLI agent strikes another word on the same file.
  const beforeSec = (await state()).seconds
  execFileSync(SCAR, ["strike", `${dir}/film.json`, "12-14"], { env, stdio: "pipe" })
  const heard = await until(async () => (await state())?.seconds < beforeSec - 0.1, 10000)
  ok("an external `scar strike` updates the open editor live", Boolean(heard), `${beforeSec.toFixed(2)} -> ${(await state()).seconds.toFixed(2)} s`)
  await p.screenshot({ path: `${OUT}/pc-external.jpg`, type: "jpeg", quality: 80 })

  // Undo in the browser undoes only the person's strike, keeping the agent's strike.
  await button("Undo").first().click()
  const undone = await until(() => {
    const doc = JSON.parse(readFileSync(`${dir}/film.json`, "utf8"))
    return doc.clips[0]?.struck?.length === 1
  }, 10000)
  ok("undo takes back only the person's own edit", Boolean(undone))
  await wait(250)

  // Reloading keeps the session key and undo/redo history.
  await p.reload()
  ok("reloading reconnects to the computer", Boolean(await until(() => p.locator(".app").count(), 20000)))
  const redoReady = await until(() => button("Redo").first().isEnabled(), 10000)
  if (redoReady) await button("Redo").first().click()
  const redone = await until(() => {
    const doc = JSON.parse(readFileSync(`${dir}/film.json`, "utf8"))
    return doc.clips[0]?.struck?.length === 2
  }, 10000)
  ok("redo still works after reload", Boolean(redoReady && redone))

  // Export through the native engine.
  await button("Export").first().click()
  await wait(300)
  const draftBtn = p.getByRole("radio", { name: "Draft" })
  if (await draftBtn.count()) await draftBtn.click()
  await wait(200)
  await button("Export").last().click()
  const finished = await until(() => p.getByText(/Saved in /).count(), 90000)
  ok("export renders with the native engine beside the timeline", Boolean(finished) && existsSync(`${dir}/film.mp4`))
  if (existsSync(`${dir}/film.mp4`)) {
    execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", `${dir}/film.mp4`, "-f", "null", "-"])
    ok("the exported file decodes cleanly", true)
  }
  await p.screenshot({ path: `${OUT}/pc-exported.jpg`, type: "jpeg", quality: 80 })
  ok("no console or page errors", errors.length === 0, errors.join(" | ").slice(0, 400))
  await ctx.close()
} finally {
  await browser.close().catch(() => {})
  proc.kill("SIGTERM")
  await new Promise((r) => proc.once("exit", r))
  rmSync(work, { recursive: true, force: true })
}
console.log(`${n} checks, ${bad} wrong`)
process.exit(bad ? 1 : 0)

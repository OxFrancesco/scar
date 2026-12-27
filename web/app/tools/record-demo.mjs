// node record-demo.mjs: records a real screen video of Scar's web editor (running under `scar edit`),
// showing word-striking, live CLI sync (`scar strike`), undo, captions, title, and native export.
import { execFileSync, spawn } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright-core"
import { FILES, OUT, wait } from "./drive.mjs"

const ROOT = process.env.SCAR_ROOT ?? `${process.env.HOME}/work/app/src`
const SCAR = `${ROOT}/edit/scar`
const APP = `${ROOT}/web/app/dist`

const work = realpathSync(mkdtempSync(join(tmpdir(), "scar-demo-")))
const dir = `${work}/project`, home = `${work}/home`, vids = `${work}/vids`
mkdirSync(dir, { recursive: true }); mkdirSync(home, { recursive: true }); mkdirSync(vids, { recursive: true })
cpSync(`${FILES}/Ridge walk.mp4`, `${dir}/talk.mp4`)
cpSync(`${FILES}/ridge.json`, `${dir}/talk.json`)
writeFileSync(`${dir}/film.json`, JSON.stringify({
  clips: [{ id: "talk", src: "talk.mp4", in: 0, out: 16 }],
  words: { "talk.mp4": "talk.json" },
}, null, 2))

const env = { ...process.env, PATH: `${process.env.HOME}/.blood/toolchains/v0.0.19:${process.env.PATH ?? ""}`, HOME: home, XDG_STATE_HOME: `${home}/state`, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? `${process.env.HOME}/.cache` }
const proc = spawn(SCAR, ["edit", `${dir}/film.json`, "--no-open", "--app", APP], { env, stdio: ["ignore", "pipe", "pipe"] })
const url = await new Promise((resolve, reject) => {
  let buf = "", err = ""
  proc.stderr.on("data", (d) => { err += d.toString() })
  const t = setTimeout(() => reject(new Error(`timeout: ${err}`)), 60000)
  proc.stdout.on("data", (d) => { buf += d.toString(); const l = buf.split("\n")[0]?.trim(); if (l?.startsWith("http://")) { clearTimeout(t); resolve(l) } })
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--force-color-profile=srgb", "--autoplay-policy=user-gesture-required"] })
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, recordVideo: { dir: vids, size: { width: 1280, height: 720 } } })
  const p = await ctx.newPage()
  const button = (name) => p.getByRole("button", { name, exact: true })

  await p.goto(url)
  await p.locator(".app .doc section").first().waitFor({ timeout: 20000 })
  await wait(1400)

  // 1. Play briefly
  await button("Play").first().click()
  await wait(1600)
  await button("Pause").first().click()
  await wait(500)

  // 2. Strike a phrase in the text ("Um,")
  await p.locator(".doc .w", { hasText: /^Um/ }).first().click()
  await wait(500)
  await p.keyboard.press("Delete")
  await wait(900)

  // 3. Toggle "Show cut words" so the struck word shows inline
  await button("Show cut words").first().click()
  await wait(900)

  // 4. External CLI `scar strike` updates the page live
  execFileSync(SCAR, ["strike", `${dir}/film.json`, "3-4"], { env, stdio: "pipe" })
  await wait(1200)

  // 5. Turn on Captions and pick Word style
  await button("Captions").first().click()
  await wait(500)
  await p.getByRole("switch", { name: "Captions" }).click()
  await wait(600)
  await p.getByRole("radio", { name: "Word" }).click()
  await wait(900)
  await p.keyboard.press("Escape")
  await wait(500)

  // 6. Add a Title
  await button("Add").first().click()
  await wait(400)
  await button("Title").first().click()
  await wait(500)
  await p.keyboard.type("Ridge walk")
  await wait(400)
  await p.keyboard.press("Enter")
  await wait(900)

  // 7. Export with the native engine
  await button("Export").first().click()
  await wait(500)
  await p.getByRole("radio", { name: "Draft" }).click()
  await wait(400)
  await button("Export").last().click()
  await p.getByText(/Saved in /).waitFor({ timeout: 90000 })
  await wait(1400)

  const videoPath = await p.video().path()
  await ctx.close()
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", videoPath, "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${OUT}/scar-editor-demo.mp4`])
  // Extract 6 key frames as a contact sheet for inspection
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", `${OUT}/scar-editor-demo.mp4`, "-vf", "fps=1/2.5,scale=640:-1,tile=3x2", "-frames:v", "1", "-q:v", "4", `${OUT}/scar-editor-demo-sheet.jpg`])
  console.log("DEMO OK:", `${OUT}/scar-editor-demo.mp4`)
} finally {
  await browser.close().catch(() => {})
  proc.kill("SIGTERM")
  await new Promise((r) => proc.once("exit", r))
  rmSync(work, { recursive: true, force: true })
}

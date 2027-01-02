// node pc-fonts.mjs [SHOTS]: proves that `scar edit` shows titles in the font the native engine exports them in, in the real page (web/app/dist, built).
// Without a font name, before and after an edit, and with each of the usual fonts this computer has named by its file, and with an emoji. Needs `playwright-core`, from
// web/prove, and Chromium.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
const root = realpathSync(new URL("../../..", import.meta.url)), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core"), scar = `${root}/edit/scar`
const work = realpathSync(mkdtempSync(`${tmpdir()}/scar-fonts-`)), shots = process.argv[2] ?? work; mkdirSync(shots, { recursive: true })
const usual = [.../const BOLD_FONTS[^=]*= \[(.*?)\]/.exec(readFileSync(`${root}/edit/files.blood`, "utf8"))[1].matchAll(/"(.*?)"/g)].map((m) => m[1]), here = usual.filter((f) => existsSync(f))
let bad = 0
/** From where to where the white title reaches, in a picture 726 wide. */
const reach = (file, crop) => {
  const b = execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-vf", `scale=726:408,crop=700:100:13:12,format=gray`, "-frames:v", "1", "-f", "rawvideo", "-"]), on = []
  for (let x = 0; x < 700; x++) for (let y = 0; y < 100; y++) if (b[y * 700 + x] > 140) { on.push(x); break }
  return [on[0] ?? -1, on.at(-1) ?? -1]
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
const look = async (name, font, edit) => {
  const dir = `${work}/${name}`, film = `${dir}/film.json`; mkdirSync(dir)
  writeFileSync(film, JSON.stringify({ size: [1920, 1080], fps: 30, clips: [{ id: "a", duration: 4, color: "#102030" }], layers: [{ id: "t", type: "text", text: "Which font is it", end: 4, at: "top", ...(font ? { font } : {}) }] }))
  const p = spawn(scar, ["edit", film, "--no-open", "--app", `${root}/web/app/dist`], { stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((done) => p.stdout.once("data", (d) => done(String(d).trim())))
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    await page.goto(url); await page.getByRole("button", { name: /^split$/i }).waitFor({ timeout: 15000 }); await page.waitForTimeout(2000)
    if (edit) { await page.keyboard.press("Shift+ArrowRight"); await page.waitForTimeout(1200)
      await page.getByRole("button", { name: /^split$/i }).click(); await page.waitForTimeout(2500); await page.keyboard.press("Escape"); await page.waitForTimeout(500) }
    await page.locator(".stage .picture").screenshot({ path: `${shots}/${name}.png` }); execFileSync(scar, ["still", film, "1", `${dir}/native.png`])
    const a = reach(`${shots}/${name}.png`, true), b = reach(`${dir}/native.png`), clips = JSON.parse(readFileSync(film, "utf8")).clips.length, good = a[0] >= 0 && Math.abs(a[0] - b[0]) <= 2 && Math.abs(a[1] - b[1]) <= 2 && (!edit || clips === 2)
    if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${name}: ${a.join(" to ")} in the page, ${b.join(" to ")} in the export${edit ? `, ${clips} clips` : ""}`)
  } catch (e) { bad++; console.log(`BAD  ${name}: ${(await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 200)} ${String(e.message).split("\n")[0]}`) } finally { await page.close(); p.kill("SIGINT") }
}
/** An emoji in a layer. The core draws a box for it, as it can't read the pictures in an emoji font yet. The rest of the picture has to be there. */
const emoji = async () => {
  const dir = `${work}/emoji`, film = `${dir}/film.json`; mkdirSync(dir); writeFileSync(film, JSON.stringify({ size: [1920, 1080], fps: 30, clips: [{ id: "a", duration: 4, color: "#102030" }], layers: [{ id: "h", type: "html", html: "<div style='font-size:300px;color:#fff'>Go 🚀</div>", end: 4 }] }))
  const p = spawn(scar, ["edit", film, "--no-open", "--app", `${root}/web/app/dist`], { stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((done) => p.stdout.once("data", (d) => done(String(d).trim()))), page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    await page.goto(url); await page.getByRole("button", { name: /^split$/i }).waitFor({ timeout: 15000 }); await page.waitForTimeout(2500); await page.locator(".stage .picture").screenshot({ path: `${shots}/emoji.png` }); execFileSync(scar, ["still", film, "1", `${dir}/native.png`])
    const px = (f) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", f, "-vf", "scale=192:108,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "-"]), a = px(`${shots}/emoji.png`), b = px(`${dir}/native.png`); let d = 0, red = 0; for (let i = 0; i < a.length; i++) { d += Math.abs(a[i] - b[i]); if (i % 3 === 0 && b[i] > b[i + 2] + 60) red++ }
    const far = d / a.length, good = far < 30 && red > 20; if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} emoji: ${far.toFixed(1)} of 255 apart, ${red} coloured pixels in the export`)
  } finally { await page.close(); p.kill("SIGINT") }
}
try { await emoji(); await look("no-name", "", false); await look("no-name-edited", "", true); for (const f of here) await look(f.split("/").at(-1).replace(/\W/g, "-"), f, false) } finally { await browser.close(); rmSync(work, { recursive: true, force: true }) }
console.log(bad ? `${bad} went wrong` : "the page shows the export's fonts"); process.exit(bad ? 1 : 0)

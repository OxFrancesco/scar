// node try-online.mjs URL FOLDER CLIP.mp4 [SPOKEN.mp4]: uses the published page the way a first visitor does, with no `scar edit` behind it: opens a video, cuts it, types a title, grades it,
// exports it, holds the file against ffprobe, loads the page again, and has the words of SPOKEN written down, which fetches the speech engine. Pictures go into FOLDER.
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(new globalThis.URL("../../prove/", import.meta.url))("playwright-core"), [, , url, dir, clip, spoken] = process.argv; mkdirSync(dir, { recursive: true }); let bad = 0
const ok = (what, good, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] })
const c = await b.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true }), t = await c.newPage(), wrong = [], asked = new Set()
t.on("pageerror", (e) => wrong.push(e.message)); t.on("console", (m) => { if (m.type() === "error") wrong.push(`${m.text()} ${m.location().url}`) }); c.on("request", (r) => asked.add(new globalThis.URL(r.url()).host))
await t.addInitScript(() => { for (const n of ["showOpenFilePicker", "showDirectoryPicker", "showSaveFilePicker"]) { delete window[n]; delete Window.prototype[n] } })
const wait = (ms) => t.waitForTimeout(ms), shot = (n) => t.screenshot({ path: `${dir}/${n}.png` }), page = (n) => t.locator(".pages button", { hasText: n }).click(), probe = (f) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).trim().split("\n").join(" ")
const open = async (file) => { const [f] = await Promise.all([t.waitForEvent("filechooser"), t.getByRole("button", { name: "Open project" }).click()]); await f.setFiles(file); await t.locator(".item").first().waitFor({ timeout: 60000 }); await wait(2500) }
const began = Date.now(); await t.goto(url); await t.getByRole("button", { name: "Open project" }).waitFor({ timeout: 15000 }); ok("the page opens", true, `${Date.now() - began} ms`); ok("it's isolated, which the sound needs", await t.evaluate(() => crossOriginIsolated)); await shot("1-start")
await open(clip); ok("a video opens", await t.getByRole("button", { name: "Play", exact: true }).first().isVisible()); await shot("2-open")
const lanes = await t.locator(".cutting .lanes").boundingBox(), undo = t.getByRole("button", { name: "Undo" })
await t.mouse.click(lanes.x + lanes.width * 0.4, lanes.y + 8); await wait(300); ok("nothing to undo yet", await undo.isDisabled()); await t.keyboard.press("Control+b"); await wait(600); ok("Ctrl+B cuts", await undo.isEnabled())
await t.keyboard.press("Space"); await wait(1500); ok("it plays", await t.getByRole("button", { name: "Pause", exact: true }).first().isVisible()); await t.keyboard.press("Space")
await t.getByRole("tab", { name: "Titles" }).or(t.locator(".tabs button", { hasText: "Titles" })).first().click(); await wait(600); await t.locator(".tile").filter({ hasText: /\S/ }).first().dblclick(); await wait(1200); await shot("3-title")
for (const n of ["Colour", "Sound", "Deliver"]) { await page(n); await wait(900); await shot(`4-${n.toLowerCase()}`) }
await t.getByRole("textbox", { name: "File name" }).fill("online"); await t.getByRole("button", { name: "Add to render queue" }).click();
const job = t.locator(".slot.side .job").first(), ended = await t.locator(".slot.side .job.done, .slot.side .job.failed").first().waitFor({ timeout: 90000 }).then(() => true, () => false); if (!ended || await t.locator(".slot.side .job.failed").count()) { await shot("5-export"); ok("it exports", false, (await t.locator(".slot.side").innerText()).replace(/\s+/g, " ")); console.log(wrong.join(" | ")); await b.close(); process.exit(1) }
 const [d] = await Promise.all([t.waitForEvent("download"), job.getByRole("button", { name: "Save" }).click()]); await d.saveAs(`${dir}/online.mp4`); ok("it exports", /h264|hevc/.test(probe(`${dir}/online.mp4`)), probe(`${dir}/online.mp4`)); await shot("5-export")
await t.reload(); await t.getByRole("button", { name: "Play", exact: true }).first().waitFor({ timeout: 60000 }); await wait(2000); ok("after a reload the video is there", await t.locator(".item").first().isVisible()); await shot("6-reload")
if (spoken) {
  await t.getByRole("button", { name: "Projects", exact: true }).click(); await open(spoken); await t.getByRole("button", { name: "Words", exact: true }).click(); await wait(500); await shot("7-text"); await t.getByRole("button", { name: "Transcribe" }).first().click()
  const words = t.locator(".text .host").first(); let said = ""; for (const end = Date.now() + 75000; Date.now() < end; await wait(1000)) { said = (await words.innerText().catch(() => "")).trim(); if (said.split(/\s+/).length > 5 && !await t.locator(".going").isVisible()) break } ok("what's said is written down", said.split(/\s+/).length > 5, said.slice(0, 160).replace(/\s+/g, " ")); await shot("8-words")
}
console.log(`asked: ${[...asked].join(", ")}`); ok("no errors in the page", !wrong.length, wrong.join(" | ")); await b.close(); process.exit(bad ? 1 : 0)

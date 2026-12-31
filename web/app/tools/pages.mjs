// node pages.mjs FILM.json SHOTS [PAGE...]: opens a timeline with `scar edit` in the real page and takes a picture of each page of the studio, and says what went
// wrong in the console. A start for a page's own test: copy `studio` from here.
import { spawn } from "node:child_process"
import { mkdirSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
const root = realpathSync(new URL("../../..", import.meta.url)), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core")
/** Opens the editor on `film`. `t` is the tab, `wrong` collects errors. `dist` is web/app/dist when left out; one built with --dev has `window.scar`. */
export const studio = async (film, { dist = `${root}/web/app/dist`, width = 1600, height = 1000, env = {}, args = [] } = {}) => {
  const p = spawn(`${root}/edit/scar`, ["edit", film, "--no-open", "--app", dist], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((r) => p.stdout.once("data", (d) => r(String(d).trim())))
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", ...args] })
  const t = await b.newPage({ viewport: { width, height } }), wrong = []; t.on("pageerror", (e) => wrong.push(e.message)); t.on("console", (m) => { if (m.type() === "error" && !/status of 4/.test(m.text())) wrong.push(m.text()) })
  await t.goto(url); await t.getByRole("button", { name: /^play$/i }).waitFor({ timeout: 30000 }); await t.waitForTimeout(2500)
  return { t, wrong, page: async (name) => { await t.locator(".pages button", { hasText: name }).click(); await t.waitForTimeout(400) }, end: async () => { await b.close(); p.kill("SIGINT") } }
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  const [, , film, shots, ...names] = process.argv; mkdirSync(shots, { recursive: true }); const s = await studio(film)
  for (const n of names.length ? names : ["Edit", "Colour", "Sound", "Deliver"]) { await s.page(n); await s.t.screenshot({ path: `${shots}/${n.toLowerCase()}.png` }) }
  // Resolve's keys go from page to page.
  await s.t.keyboard.press("Shift+6"); await s.t.waitForTimeout(300); const at = await s.t.locator(".pages [aria-current]").innerText(); if (at !== "Colour") s.wrong.push(`Shift+6 went to ${at}`)
  console.log(s.wrong.length ? `errors: ${s.wrong.join(" | ")}` : "no errors"); await s.end(); process.exit(s.wrong.length ? 1 : 0)
}

// Clicks through the test page in a browser on this machine and prints each answer, with the memory of the browser's processes meanwhile.
// bun tools/drive.ts [--browser chromium|firefox|webkit] [--headed] [--query use=10] [--shots folder] FILE,REPEAT test [test ...]
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import { chromium, firefox, webkit } from "playwright"

const args = process.argv.slice(2), flag = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1] }
const headed = args.includes("--headed") && !!args.splice(args.indexOf("--headed"), 1)
const phone = args.includes("--phone") && !!args.splice(args.indexOf("--phone"), 1)
const name = flag("browser") ?? "chromium", query = flag("query") ?? "", shots = flag("shots"), profile = flag("profile") ?? `/tmp/profile-${name}`, limit = Number(flag("limit") ?? 240)
const [what, ...wanted] = args, [file, repeat] = (what ?? "").split(",")
const options = { headless: !headed, viewport: phone ? { width: 390, height: 844 } : { width: 900, height: 1000 }, deviceScaleFactor: phone ? 2 : 1 }
const browser = name === "chromium" ? await chromium.launchPersistentContext(profile, { ...options, executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] })
  : await (name === "firefox" ? firefox : webkit).launchPersistentContext(profile, { ...options, ...(name === "firefox" ? { firefoxUserPrefs: { "media.autoplay.default": 0, "media.autoplay.blocking_policy": 0 } } : {}) })
const page = browser.pages()[0] ?? await browser.newPage()
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`  [${m.type()}] ${m.text().slice(0, 300)}`) })
page.on("pageerror", (e) => console.log("  [page]", e.message))

// Proportional memory of each process of the browser, by its role.
const weigh = () => {
  const out: Record<string, number> = {}
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8")
      if (!cmd.includes(name === "chromium" ? "chromium" : name === "firefox" ? "firefox" : "WebKit") && !cmd.includes("MiniBrowser")) continue
      const role = /--type=([a-z-]+)/.exec(cmd)?.[1] ?? /WebKit\w*Process/.exec(cmd)?.[0] ?? "browser"
      const pss = Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))?.[1] ?? 0) / 1000
      out[role] = Math.max(out[role] ?? 0, Math.round(pss))
    } catch { /* gone or not ours */ }
  }
  return out
}

await page.goto(`http://localhost:${process.env["PORT"] ?? 8787}/?repeat=${repeat ?? 8}&${query}`)
const most: Record<string, number> = {}
const watching = setInterval(() => { for (const [k, v] of Object.entries(weigh())) most[k] = Math.max(most[k] ?? 0, v) }, 1000)
const answer = async (key: string, start: () => Promise<unknown>) => {
  for (const k of Object.keys(most)) delete most[k]
  const began = Date.now()
  await start()
  const words = page.locator(`#said-${key}`)
  await page.waitForFunction((k) => { const p = document.getElementById(`said-${k}`)!; return p.className !== "" || p.textContent === "Stopped." }, key, { timeout: limit * 1000 }).catch(() => console.log(`  ${key}: no answer after ${limit} s`))
  console.log(`${key} (${((Date.now() - began) / 1000).toFixed(0)} s, ${await words.getAttribute("class")}): ${await words.textContent()}\n  ${JSON.stringify(await page.evaluate((k) => (window as unknown as { results: Record<string, { numbers?: unknown }> }).results[k]?.numbers, key))?.slice(0, 1500)}\n  memory MB ${JSON.stringify(most)}`)
}
if (file) await answer("open", () => page.locator("input[type=file]").setInputFiles(file))
for (const t of wanted) {
  if (t.startsWith("stop:")) {
    // Starts it, stops it after some seconds, and leaves it.
    const [, key, seconds] = t.split(":")
    await answer(key!, async () => { await page.locator(`#do-${key}`).click(); await page.waitForTimeout(Number(seconds) * 1000); await page.locator(`#stop-${key}`).click() })
  } else if (t.startsWith("set:")) { const [, select, value] = t.split(":"); await page.getByLabel(select!, { exact: true }).selectOption(value!) }
  else if (t.startsWith("quota:")) await (await browser.newCDPSession(page)).send("Storage.overrideQuotaForOrigin", { origin: new URL(page.url()).origin, quotaSize: Number(t.slice(6)) })
  else if (t === "reload") { await page.reload(); await answer("open", () => page.locator("input[type=file]").setInputFiles(file!)) }
  else await answer(t, () => page.locator(`#do-${t}`).click())
}
if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${name}${phone ? "-phone" : ""}.png`, fullPage: true }) }
clearInterval(watching)
await browser.close()
process.exit(0)

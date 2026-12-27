// bun tools/measure.ts URL SOUND TRUTH.json fast|better [query]: writes down the talk in Chromium and compares it with what was said and when.
// TRUTH is a list of { text, start, end } for lines with a pause between them.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { chromium } from "../../media/node_modules/playwright"

const [url, sound, truth, model = "fast", query = ""] = process.argv.slice(2) as [string, string, string, string?, string?]
const browser = await chromium.launchPersistentContext(`${process.env["HOME"]}/.cache/scar-words`, { headless: true, executablePath: "/usr/bin/chromium", args: ["--no-sandbox", ...(process.env["FLAGS"]?.split(" ") ?? [])] })
const page = browser.pages()[0]!
page.on("console", (m) => { if (m.type() === "error") console.log("  ", m.text().slice(0, 300)) })
await page.goto(`${url}/?${query}`)
await page.selectOption("select", model)
let most = 0
const weigh = setInterval(() => { for (const p of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) try { if (readFileSync(`/proc/${p}/cmdline`, "utf8").includes("--type=renderer")) most = Math.max(most, Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${p}/smaps_rollup`, "utf8"))?.[1] ?? 0) / 1000) } catch { /* gone */ } }, 1000)
await page.setInputFiles("input", sound)
type Word = { text: string; start: number; end: number }
type State = { done?: { loading: number; took: number; first: number; length: number; transcript: { words: Word[]; language: string } }; error?: string; parts: { on: string }[] }
await page.waitForFunction(() => { const s = (window as unknown as { state: State }).state; return s.done || s.error }, undefined, { timeout: 600000 })
const s = await page.evaluate(() => (window as unknown as { state: State }).state)
clearInterval(weigh)
if (!s.done) { console.log(s.error); process.exit(1) }
const { took, first, length, loading, transcript: { words, language } } = s.done
writeFileSync(`${sound}.${model}.json`, JSON.stringify(s.done.transcript))

const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9' ]/g, "").split(/\s+/).filter(Boolean)
const lines = JSON.parse(readFileSync(truth, "utf8")) as { text: string; start: number; end: number }[], said = lines.flatMap((l, i) => { const w = plain(l.text); return w.map((t, k) => ({ t, line: i, first: k === 0, last: k === w.length - 1 })) }), got = words.flatMap((w) => plain(w.text).slice(0, 1).map((t) => ({ t, w })))
// The cheapest way from what was said to what was written.
const n = said.length, m = got.length, d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => i && j ? 0 : i + j))
for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (said[i - 1]!.t === got[j - 1]!.t ? 0 : 1))
const starts: number[] = [], ends: number[] = [], missed: string[] = [], far: string[] = []
for (let i = n, j = m; i > 0 || j > 0;) {
  const x = said[i - 1], y = got[j - 1]
  if (i && j && d[i]![j] === d[i - 1]![j - 1]! + (x!.t === y!.t ? 0 : 1)) {
    if (x!.t !== y!.t) missed.push(`${x!.t}>${y!.t}`)
    if (x!.first) { starts.push(y!.w.start - lines[x!.line]!.start); if (Math.abs(starts.at(-1)!) > 0.1) far.push(`${lines[x!.line]!.start} "${lines[x!.line]!.text.slice(0, 24)}" ${starts.at(-1)!.toFixed(2)}`) }; if (x!.last) ends.push(y!.w.end - lines[x!.line]!.end)
    i--; j--
  } else if (i && d[i]![j] === d[i - 1]![j]! + 1) { missed.push(`-${x!.t}`); i-- } else { missed.push(`+${y!.t}`); j-- }
}
const show = (v: number[]) => { const way = [...v].sort((p, q) => p - q)[v.length >> 1]! > 0 ? "late" : "early", a = v.map((x) => Math.abs(x) * 1000).sort((p, q) => p - q), at = (p: number) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]!); return `${at(0.5)} ms ${way} in the middle, 90 of 100 within ${at(0.9)}, at worst ${at(1)}` }
console.log(`${model} on the ${s.parts[0]?.on}, ${language}: ${(took / 1000).toFixed(1)} s for ${length.toFixed(0)} s of sound, ${(took / 1000 / (length / 60)).toFixed(1)} s a minute. Loaded in ${(loading / 1000).toFixed(1)} s, first words ${(first / 1000).toFixed(1)} s later. ${Math.round(most)} MB at most.`)
console.log(`  ${d[n]![m]} of ${n} words wrong (${(d[n]![m]! / n * 100).toFixed(1)} %): ${missed.reverse().slice(0, 40).join(" ")}`)
console.log(`  Starts of lines ${show(starts)}. Ends ${show(ends)}.`)
if (far.length) console.log(`  Starts further off: ${far.slice(0, 12).join("; ")}`)
await browser.close(); process.exit(0)

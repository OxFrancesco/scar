import { chromium, firefox, webkit } from "playwright"
const [name = "chromium", file = "", skip = ""] = process.argv.slice(2)
const built = await Bun.build({ entrypoints: [new URL("keys.ts", import.meta.url).pathname], target: "browser", format: "iife" })
const b = name === "chromium" ? await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] }) : await (name === "firefox" ? firefox : webkit).launch()
const page = await b.newPage(); await page.goto("http://localhost:8787/style.css"); await page.setContent("<input type=file>")
await page.addScriptTag({ content: await built.outputs[0]!.text() })
await page.setInputFiles("input", file)
for (const r of await page.evaluate((skip) => (globalThis as unknown as { keys: (f: File, p: number[], s: string) => Promise<unknown[]> }).keys(document.querySelector("input")!.files![0]!, [0, 5, 11, 33, 100, 1000, 1010.5], skip), skip)) console.log(JSON.stringify(r))
await b.close(); process.exit(0)

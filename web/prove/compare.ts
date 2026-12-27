// compare.ts OUT TIMELINE.json … [--planes] [--at 0.5,2]: draws ten moments of each timeline in the page and with `blotion still`, and measures how alike they are.
// Writes both pictures side by side, with the difference made eight times as strong, into OUT.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { basename, blotion, browse, run, serve } from "./serve"

/** Compared as video stores it. A PNG of a frame has its colour planes stretched in one of several ways, and that would count as a difference. */
const STORED = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+area,format=yuv420p"
const args = process.argv.slice(2), planes = args.includes("--planes"), i = args.indexOf("--at"), asked = i >= 0 ? args.splice(i, 2)[1]!.split(",").map(Number) : undefined
const [out, ...files] = args.filter((a) => a !== "--planes") as [string, ...Array<string>]
mkdirSync(out, { recursive: true })
let worst = 1
for (const file of files) {
  const { server, url } = await serve(dirname(resolve(file))), { browser, tab } = await browse(url), name = basename(file, ".json")
  const a = await tab.evaluate(([doc, p]) => page.open(doc, p), [readFileSync(file, "utf8"), planes] as const)
  if (!a.ok) { console.log(name, a.errors); await browser.close(); server.stop(true); continue }
  const all: Array<number> = []
  for (const at of asked ?? Array.from({ length: 10 }, (_, k) => (k + 0.5) / 10 * a.seconds)) {
    const n = Math.min(Math.floor(at * a.fps + 1e-6), a.frames - 1), id = `${out}/${name}-${String(n).padStart(4, "0")}`
    const seen = await tab.evaluate(async (n) => ({ ...await page.show(n), png: page.png() }), n)
    writeFileSync(`${id}-page.png`, Buffer.from(seen.png.split(",")[1]!, "base64"))
    const still = run([blotion, "still", file, String(n / a.fps + 0.0001), `${id}-native.png`])
    if (still.code) throw new Error(still.err)
    const m = run(["ffmpeg", "-nostdin", "-hide_banner", "-i", `${id}-page.png`, "-i", `${id}-native.png`, "-lavfi", `[0]${STORED},split[a][c];[1]${STORED},split[b][d];[a][b]ssim;[c][d]psnr`, "-f", "null", "-"]).err
    const ssim = +/All:([\d.]+) \(/.exec(m)![1]!, psnr = /average:(\S+)/.exec(m)![1]
    run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", `${id}-native.png`, "-i", `${id}-page.png`, "-filter_complex", "[0]format=gbrp,split[a][b];[1]format=gbrp,split[c][d];[b][d]blend=all_mode=difference,lutrgb=r=val*8:g=val*8:b=val*8[e];[a][c][e]hstack=3,scale=-2:640", `${id}-both.png`])
    all.push(ssim)
    console.log(`${name} frame ${n}: SSIM ${ssim.toFixed(4)}, PSNR ${psnr} dB${seen.missing ? `, ${seen.missing} pictures missing` : ""}`)
  }
  worst = Math.min(worst, ...all)
  console.log(`${name}: SSIM ${(all.reduce((x, y) => x + y, 0) / all.length).toFixed(4)} on average, ${Math.min(...all).toFixed(4)} at worst`)
  await browser.close(); server.stop(true)
}
console.log(`worst ${worst.toFixed(4)}`)

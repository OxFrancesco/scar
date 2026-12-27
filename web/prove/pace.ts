// pace.ts TIMELINE.json: how long the page takes to draw, when its pictures are decoded already, at full size and at half. The graphics card here is a
// program on the processor, so this shows what costs more than what, and nothing about a real one.
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { browse, serve } from "./serve"
for (const scale of [1, 0.5]) {
  const file = process.argv[2]!, { server, url } = await serve(dirname(resolve(file))), { browser, tab } = await browse(url)
  console.log(scale, await tab.evaluate(async ([doc, scale]) => {
    const a = await page.open(doc, false, scale), told: Array<number> = [], sent: Array<number> = [], done: Array<number> = []
    for (let n = 0; n < a.frames; n += 3) { const r = await page.show(n, true); told.push(r.told); sent.push(r.sent); done.push(r.done) }
    const mid = (v: Array<number>) => { const s = [...v].sort((x, y) => x - y); return `${s[s.length >> 1]!.toFixed(1)} ms, at most ${s.at(-1)!.toFixed(1)}` }
    return { list: mid(told), calls: mid(sent), finished: mid(done), coreMB: page.core.memory / 1048576, texturesMB: +(page.draw.kept / 1048576).toFixed(1) }
  }, [readFileSync(file, "utf8"), scale] as const))
  await browser.close(); server.stop(true)
}

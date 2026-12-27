// edits.ts DIR OUT: edits the talk that edit/prove/words.py left in DIR by its words, in the page and with the command, side by side. Both have to end up
// with the same file and the same pictures. Then two people change it at once and undo only what's theirs.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { browse, run, scar, serve } from "./serve"

const [dir, out] = process.argv.slice(2) as [string, string]
mkdirSync(out, { recursive: true })
let bad = 0
const ok = (what: string, good: boolean, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more ? `: ${more}` : ""}`) }
const file = `${dir}/pair.json`
const base = JSON.parse(readFileSync(`${dir}/talk.json`, "utf8"))
writeFileSync(file, JSON.stringify({ ...base, clips: [{ id: "talk", src: "said.mp4", in: 0.2, out: 32, fadeOut: 0.3 }, { id: "end", duration: 1, color: "#203040", transition: "fade" }], layers: [{ id: "said", type: "captions", src: "said.json", of: "said.mp4" }, { id: "note", type: "text", text: "Strike", clip: "talk", start: 6, end: 8, at: "top" }] }))
run([scar, "set", file, "fps", "30"])
const start = readFileSync(file, "utf8")
const command = (...a: Array<string>) => { const r = run([scar, a[0]!, file, ...a.slice(1), "--json"]); if (r.code) throw new Error(r.err); return JSON.parse(r.out) }

const { server, url } = await serve(dir), { browser, tab } = await browse(url)
const a = await tab.evaluate(async (doc) => { const a = await page.open(doc); await page.bring("said.mp4 levels"); return a }, start)
if (!a.ok) throw new Error(JSON.stringify(a.errors))
const text = () => tab.evaluate(() => page.core.text())

// ---- the same words
const each = command("words", "--each"), mine = await tab.evaluate(() => { const t = page.core.words(); return Array.from({ length: t.length }, (_, i) => t.word(i)) })
const near = (x: number | null | undefined, y: number | null | undefined) => x == null || y == null ? x == null && y == null : Math.abs(x - y) < 0.001
ok("the same words as `scar words`", mine.length === each.words.length && mine.every((w, i) => { const n = each.words[i]; return w.word === n.word && w.text === n.text && near(w.from, n.from) && near(w.at?.start, n.start) && near(w.at?.end, n.end) }), `${mine.length}`)
const finds = await tab.evaluate(() => page.core.finds(0))
ok("the same finds", finds.length === each.found.length && finds.every((f, i) => f.kind === each.found[i].kind && f.first === each.found[i].first && f.last === each.found[i].last), finds.map((f) => f.kind).join(", "))

// ---- the same edits
type Edit = readonly ["strike" | "restore", ReadonlyArray<readonly [number, number]>] | readonly ["move", number, number, number]
const edits: ReadonlyArray<Edit> = [["strike", [[1, 1], [49, 49]]], ["strike", [[17, 19]]], ["strike", [[27, 35]]], ["restore", [[30, 33]]], ["strike", [[70, 72]]], ["move", 57, 64, 0], ["strike", [[60, 61]]], ["restore", [[1, 1]]]]
for (const e of edits) {
  if (e[0] === "move") command("move", `${e[1]}-${e[2]}`, "--before", `${e[3]}`)
  else command(e[0], ...e[1].map(([x, y]) => `${x}-${y}`))
  const r = await tab.evaluate((e) => e[0] === "move" ? page.core.move("said.mp4", e[1], e[2], { before: e[3] }) : page.core[e[0]]("said.mp4", e[1]), e)
  ok(`${e.flat(2).join(" ")} gives the same file`, r.ok && await text() === readFileSync(file, "utf8"), r.errors.map((x) => x.message).join(" "))
}
// And the same pictures, sound included.
const places = await tab.evaluate(() => page.core.places())
const native = command("check")
ok("as long as the command says", near(places.clips.at(-1)!.end, native.seconds), `${native.seconds} s in ${places.clips.length} pieces`)
let worst = 1
for (let k = 0; k < 10; k++) {
  const n = Math.floor((k + 0.5) / 10 * native.frames), id = `${out}/words-${String(n).padStart(4, "0")}`
  const png = await tab.evaluate(async (n) => { await page.show(n); return page.png() }, n)
  writeFileSync(`${id}-page.png`, Buffer.from(png.split(",")[1]!, "base64"))
  run([scar, "still", file, String(n / 30 + 0.0001), `${id}-native.png`])
  const f = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+area,format=yuv420p"
  worst = Math.min(worst, +/All:([\d.]+) \(/.exec(run(["ffmpeg", "-nostdin", "-hide_banner", "-i", `${id}-page.png`, "-i", `${id}-native.png`, "-lavfi", `[0]${f}[a];[1]${f}[b];[a][b]ssim`, "-f", "null", "-"]).err)![1]!)
  run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", `${id}-native.png`, "-i", `${id}-page.png`, "-filter_complex", "hstack", `${id}-both.png`])
}
ok("the same pictures at ten moments", worst > 0.99, `SSIM ${worst.toFixed(4)} at worst`)

// ---- undo, one person at a time
const all = await tab.evaluate(async (start) => {
  const c = page.core, o: Array<[string, boolean, string?]> = [], src = "said.mp4", is = (what: string, good: boolean, more?: string) => { o.push([what, good, more ?? ""]) }
  const say = (r: { ok: boolean; errors: ReadonlyArray<{ message: string }> }) => r.errors.map((e) => e.message).join(" ")
  const states: Array<string> = []
  for (let i = 0; i < 8; i++) { states.push(c.text()); if (!c.undo().ok) break }
  is("eight steps back is where it began", c.text() === start)
  for (let i = states.length - 1; i >= 0; i--) { c.redo(); if (c.text() !== states[i]) { is(`step ${i} again`, false); break } }
  is("eight steps forward is where it was", c.text() === states[0])
  is("and no ninth", !c.redo().ok)
  c.load(start)
  is("another timeline has no past", c.past().length === 0 && !c.undo().ok)

  // In one clip: I strike, Claude strikes, I strike. Only mine go back.
  c.strike(src, [[4, 6]]); const one = c.text()
  c.load(start); c.strike(src, [[20, 24]], { who: "Claude" }); const his = c.text()
  c.load(start); c.strike(src, [[4, 6]]); c.strike(src, [[20, 24]], { who: "Claude" }); c.strike(src, [[40, 41]]); const three = c.text()
  c.undo(); c.undo()
  is("my two strikes undone, Claude's stays", c.text() === his)
  c.redo(); c.redo()
  is("and made again", c.text() === three)
  c.undo("Claude")
  c.undo()
  is("Claude's undone, my first stays", c.text() === one)

  // In other clips, with the list getting longer and shorter in between.
  c.load(start); c.split(9.1); const cut = c.text()
  c.add("clips", { id: "card", duration: 1 }, { before: "talk" }, { who: "Claude" })
  c.set("talk.zoom", 1.2); c.set("talk.zoom", 1.3, { who: "Claude" })
  const r = c.undo()
  is("a setting that Claude changed since isn't undone over him", !r.ok && /Claude/.test(say(r)), say(r))
  c.undo("Claude"); c.undo(); c.undo("Claude")
  is("once his is undone, mine can be", c.text() === cut)
  c.undo()
  is("a split undone is one clip again", c.text() === start)

  // An agent that writes the file itself.
  c.strike(src, [[4, 6]])
  const doc = JSON.parse(c.text()); doc.layers[1].text = "Struck"; doc.clips[1].duration = 2
  c.load(JSON.stringify(doc), { who: "Claude" })
  c.undo()
  const left = JSON.parse(c.text())
  is("a file that Claude wrote counts as his change", left.layers[1].text === "Struck" && !left.clips[0].struck)
  c.undo("Claude")
  is("and can be undone", c.text() === start)

  // Dragging.
  for (let i = 0; i < 20; i++) c.set("talk.out", 31 - i / 10, { together: "trim" })
  is("twenty steps of a drag are one change", c.past().filter((x) => x.who === "me" && !x.undone).length === 1)
  c.undo()
  is("undone at once", c.text() === start)
  const wrong = c.strike(src, [[0, 77]])
  is("striking every word leaves the end card", wrong.ok)
  c.undo()
  c.remove(["end"])
  const some = c.text(), none = c.strike(src, [[0, 77]])
  is("nothing left to show is refused", !none.ok && c.text() === some, say(none))
  return o
}, start)
for (const [what, good, more] of all) ok(what, good, more)
copyFileSync(file, `${out}/words.json`)
await browser.close(); server.stop(true)
console.log(bad ? `${bad} of these are wrong` : "the page and the command agree")
process.exit(bad ? 1 : 0)

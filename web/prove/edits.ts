// edits.ts DIR OUT: edits the talk that edit/prove/words.py left in DIR by its words, in the page and with the command, side by side. Both have to end up
// with the same file and the same pictures. Then two people change it at once and undo only what's theirs.
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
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
  const r = await tab.evaluate((e) => page.core.do([e[0] === "move" ? page.step.move("said.mp4", e[1], e[2], { before: e[3] }) : page.step[e[0]]("said.mp4", e[1])]), e)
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
  const c = page.core, s = page.step, o: Array<[string, boolean, string?]> = [], src = "said.mp4", is = (what: string, good: boolean, more?: string) => { o.push([what, good, more ?? ""]) }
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
  c.do([s.strike(src, [[4, 6]])]); const one = c.text()
  c.load(start); c.do([s.strike(src, [[20, 24]])], { who: "Claude" }); const his = c.text()
  c.load(start); c.do([s.strike(src, [[4, 6]])]); c.do([s.strike(src, [[20, 24]])], { who: "Claude" }); c.do([s.strike(src, [[40, 41]])]); const three = c.text()
  c.undo(); c.undo()
  is("my two strikes undone, Claude's stays", c.text() === his)
  c.redo(); c.redo()
  is("and made again", c.text() === three)
  c.undo("Claude")
  c.undo()
  is("Claude's undone, my first stays", c.text() === one)

  // In other clips, with the list getting longer and shorter in between.
  c.load(start); c.do([s.split(9.1)]); const cut = c.text()
  c.do([s.add("clips", { id: "card", duration: 1 }, { before: "talk" })], { who: "Claude" })
  c.do([s.set("talk.zoom", 1.2)]); c.do([s.set("talk.zoom", 1.3)], { who: "Claude" })
  const r = c.undo()
  is("a setting that Claude changed since isn't undone over him", !r.ok && /Claude/.test(say(r)), say(r))
  c.undo("Claude"); c.undo(); c.undo("Claude")
  is("once his is undone, mine can be", c.text() === cut)
  c.undo()
  is("a split undone is one clip again", c.text() === start)

  // An agent that writes the file itself.
  c.do([s.strike(src, [[4, 6]])])
  const doc = JSON.parse(c.text()); doc.layers[1].text = "Struck"; doc.clips[1].duration = 2
  c.load(JSON.stringify(doc), { who: "Claude" })
  c.undo()
  const left = JSON.parse(c.text())
  is("a file that Claude wrote counts as his change", left.layers[1].text === "Struck" && !left.clips[0].struck)
  c.undo("Claude")
  is("and can be undone", c.text() === start)

  // Dragging.
  for (let i = 0; i < 20; i++) c.do([s.trim(0, "end", 31 - i / 10)], { together: "trim" })
  is("twenty steps of a drag are one change", c.past().filter((x) => x.who === "me" && !x.undone).length === 1)
  c.undo()
  is("undone at once", c.text() === start)
  const wrong = c.do([s.strike(src, [[0, 77]])])
  is("striking every word leaves the end card", wrong.ok)
  c.undo()
  c.do([s.remove("end")])
  const some = c.text(), none = c.do([s.strike(src, [[0, 77]])])
  is("nothing left to show is refused", !none.ok && c.text() === some, say(none))

  // Pauses, like words.
  c.load(start)
  const before = c.words(), i8 = 8, long = before.word(i8)
  is("a pause is struck", c.do([s.strike(src, [s.pauseAfter(8)])]).ok && c.words().word(i8).left < long.left - 0.5, `${long.left.toFixed(2)} s, then ${c.words().word(i8).left.toFixed(2)}`)
  const quiet = c.text()
  c.do([s.strike(src, [[7, 9]])]); c.do([s.restore(src, [[7, 9]])])
  is("and stays so when the words around it go and come back", c.text() === quiet)
  c.do([s.restore(src, [s.pauseAfter(8)])])
  is("it comes back too", c.text() === start)
  c.do([s.strike(src, [s.pauseAfter(-1)])]); const lead = c.words().word(0).at!.start; c.undo()
  is("the quiet before the first word goes too", lead < 0.12, `${lead.toFixed(2)} s are left`)

  // Pieces on the timeline.
  c.do([s.strike(src, [[27, 35]])]); const two = c.text(), p = c.places().clips
  c.do([s.trim(1, "start", p[1]!.from - 0.7)]); const q = c.places().clips
  is("a piece's edge brings footage back", Math.abs(q[1]!.from - p[1]!.from + 0.7) < 0.002 && q[0]!.to === p[0]!.to)
  c.do([s.trim(1, "start", -5)]); is("as far as the piece before it", c.places().clips.length === 2 && c.text() === start)
  c.undo(); c.undo(); is("and back", c.text() === two)
  c.do([s.trim(0, "start", 2)]); const cutIn = JSON.parse(c.text())
  is("trimming the first edge moves the clip's in, and what hangs on it stays at its words", cutIn.clips[0].in === 2 && Math.abs(cutIn.layers[1].start - (6 - 1.8)) < 0.002)
  c.undo()
  c.do([s.carry(1, 1, 0)]); const w = c.words(), order = Array.from({ length: w.length }, (_, i) => w.word(i)).filter((x) => x.at).map((x) => x.word)
  is("a piece goes to the front", order[0] === 36 && order.at(-1) === 26, `words ${order[0]} to ${order.at(-1)}`)
  c.undo(); is("and back", c.text() === two)
  c.do([s.drop(0)]); is("a piece is dropped", c.places().clips[0]!.from === p[1]!.from); c.undo()
  c.do([s.drop(2)]); is("a card is dropped with its clip", c.places().clips.length === 2); c.undo()
  c.do([s.leaveOut(0, 5, 6)]); c.do([s.bringBack(0, 5, 6)]); is("seconds go and come back", c.text() === two)

  // Several steps as one.
  c.load(start)
  const m = c.do([s.strike(src, [[4, 6]]), s.split(9), s.add("layers", { type: "text", text: "New" }), s.set("fps", 25)], { what: "a lot" })
  is("four steps are one change", m.ok && m.made.length === 2 && c.past().length === 1 && c.past()[0]!.what === "a lot", `made ${m.made.join(" and ")}`)
  c.undo(); is("and one undo", c.text() === start)
  const no = c.do([s.strike(src, [[4, 6]]), s.split(9), s.set("talk.speeed", 2)])
  is("a wrong one among them changes nothing", !no.ok && c.text() === start && c.past().filter((x) => !x.undone).length === 0 && Math.abs(c.places().clips.at(-1)!.end - c.answer!.seconds) < 0.04, say(no))
  const no2 = c.do([s.strike(src, [[4, 6]]), s.set("fps", 25), s.split(900)])
  is("nor does one that can't be made", !no2.ok && c.text() === start, say(no2))

  // A page that's closed and opened again.
  c.load(start)
  c.do([s.strike(src, [[4, 6]])]); c.do([s.strike(src, [[20, 24]])], { who: "Claude" }); c.do([s.set("fps", 25)]); c.undo(); for (let i = 0; i < 5; i++) c.do([s.trim(0, "end", 31 - i / 10)], { together: "trim" })
  const log = c.log(), now = c.text(), last = log.at(-1)!.n
  is("the log has each change once, in order", log.length === 5 && log.every((x, i) => x.n === i + 1) && "undo" in log[3]!, log.map((x) => `${x.n} ${x.who} ${"what" in x ? x.what : "undo" in x ? `undo ${x.undo}` : "redo" in x ? `redo ${x.redo}` : `let go of ${x.gone}`}`).join(", "))
  c.load(now, { past: JSON.parse(JSON.stringify(log)) })
  c.undo(); c.undo("Claude"); c.undo()
  is("undo goes on after opening it again", c.text() === start)
  is("and so do the numbers", c.log(last + 1).length === 3 && c.log(last + 1)[0]!.n === last + 1)
  is("a long log is small", JSON.stringify(log).length < 4000, `${JSON.stringify(log).length} bytes for ${log.length}`)
  // Footage by what it is.
  const known = await page.sum(src)
  is("footage gets its sum", c.do([s.footage(src, known)]).ok && JSON.parse(c.text()).files[src].sum === known.sum)
  c.undo()
  o.push(["sum", true, JSON.stringify(known)])
  return o
}, start)
const sum = JSON.parse(all.pop()![2]!) as { sum: string; size: number }
const files = command("files", "--note")
ok("the same sum in the page and on the PC", files.files[0].sum === sum.sum && files.files[0].size === sum.size, sum.sum)
renameSync(`${dir}/said.mp4`, `${dir}/renamed.mp4`)
try { const c = command("check"); ok("a renamed file is found by its sum", c.ok && /renamed\.mp4/.test(c.warnings[0]?.message ?? ""), c.warnings[0]?.message) } catch (e) { ok("a renamed file is found by its sum", false, String(e)) }
renameSync(`${dir}/renamed.mp4`, `${dir}/said.mp4`)
for (const [what, good, more] of all) ok(what, good, more)

// ---- boxes: a layer's box has to hold everything that changes when the layer goes, and little else
const doc = JSON.stringify({ size: [1080, 1920], fps: 30, clips: [{ src: "said.mp4", in: 0, out: 6, fit: "contain" }], layers: [
  { id: "title", type: "text", text: "Two lines of a title", at: "top", size: 90, enter: "rise" }, { id: "plate", type: "text", text: "On a plate", at: "center", background: "#d9203c", radius: 20, enter: "pop" },
  { id: "face", type: "video", src: "said.mp4", at: [250, 1700], width: 300, start: 0.5, enter: "left" }, { id: "said", type: "captions", src: "said.json", of: "said.mp4", active: "#ffd400" }] })
const b = await tab.evaluate(async (doc) => {
  const o: Array<string> = [], a = await page.open(doc)
  if (!a.ok) return [JSON.stringify(a.errors)]
  const shot = async (n: number) => { await page.show(n); const gl = page.draw.gl, p = new Uint8Array(1080 * 1920 * 4); gl.readPixels(0, 0, 1080, 1920, gl.RGBA, gl.UNSIGNED_BYTE, p); return p }
  for (const n of [4, 30, 45]) {
    const all = page.core.boxes(n), whole = await shot(n)
    for (const box of all) {
      const id = JSON.parse(doc).layers[box.layer].id as string
      const gone = page.core.do([page.step.remove(id)])
      if (!gone.ok) { o.push(`${id} can't be taken out: ${gone.errors[0]!.message}`); continue }
      const without = await shot(n)
      page.core.undo()
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1
      for (let y = 0; y < 1920; y++) for (let x = 0; x < 1080; x++) { const i = ((1919 - y) * 1080 + x) * 4; if (Math.abs(whole[i]! - without[i]!) + Math.abs(whole[i + 1]! - without[i + 1]!) + Math.abs(whole[i + 2]! - without[i + 2]!) > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1) } }
      if (x1 < 0) { if (box.opacity > 0.3) o.push(`${id} at ${n}: nothing seen in its box`); continue }
      // Letters are smaller than their lines, so the box may be larger by that, and never smaller than what's seen.
      const out = Math.max(box.x - x0, box.y - y0, x1 - box.x - box.w, y1 - box.y - box.h), spare = Math.max(x0 - box.x, box.x + box.w - x1), high = Math.max(y0 - box.y, box.y + box.h - y1)
      if (out > 3 || spare > 14 || high > 60) o.push(`${id} at ${n}: seen ${x0},${y0} to ${x1},${y1}, box ${[box.x, box.y, box.x + box.w, box.y + box.h].map((v) => v.toFixed(0)).join(",")}`)
    }
    if (all.length !== (n < 15 ? 2 : 4) && n !== 4) o.push(`${all.length} boxes on frame ${n}`)
  }
  return o
}, doc)
ok("every layer's box is where the layer is", b.length === 0, b.join("; "))
copyFileSync(file, `${out}/words.json`)
await browser.close(); server.stop(true)
console.log(bad ? `${bad} of these are wrong` : "the page and the command agree")
process.exit(bad ? 1 : 0)

// node try.mjs [wide fold phone]: a person's whole way through the editor with real files. Every line says what was done and whether it did what it should.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { FILES, open, OUT, wait } from "./drive.mjs"
let bad = 0, n = 0
const ok = (what, good, more = "") => { n++; if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const near = (a, b, d = 0.05) => Math.abs(a - b) <= d, secs = (t) => { const p = t.split(":").map(Number); return p.reduce((a, x) => a * 60 + x, 0) }
for (const size of process.argv.slice(2).length ? process.argv.slice(2) : ["wide", "fold", "phone"]) {
  console.log(`-- ${size}`); const profile = `${OUT}/profile-${size}`; rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true })
  let s = await open(size, { profile }), { p } = s; const wide = size === "wide", tap = (l) => wide ? l.click() : l.tap()
  const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const x = await f().catch(() => undefined); if (x) return x; await wait(60) } return undefined }
  const total = async () => secs(await p.locator(".clock span").innerText()), now = async () => secs(await p.locator(".clock b").innerText()), press = async (name) => { const own = name === "Sound" && wide ? p.locator("#tool-sound").getByRole("button") : p.locator(".tools").getByRole("button", { name, exact: true }); return tap(wide && await own.count() ? own.first() : s.button(name).first()) }, state = () => p.evaluate(() => window.scar?.())
  const picture = async () => { const b = await p.locator(".picture").screenshot({ type: "png" }); const { createHash } = await import("node:crypto"); return createHash("md5").update(b).digest("hex") }
  const mid = async (l) => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  /** A finger or a mouse that goes down, along the points, and up. */
  const drag = async (pts, { steps = 12, hold = 0, pause = 8, still = 0 } = {}) => {
    const go = async (type, [x, y]) => wide ? type === "touchStart" ? (await p.mouse.move(x, y), await p.mouse.down()) : type === "touchEnd" ? p.mouse.up() : p.mouse.move(x, y) : s.touch(type, x, y)
    await go("touchStart", pts[0]); if (hold) await wait(hold)
    for (let i = 1; i < pts.length; i++) for (let k = 1; k <= steps; k++) { const q = (j) => pts[i - 1][j] + (pts[i][j] - pts[i - 1][j]) * k / steps; await go("touchMove", [q(0), q(1)]); await wait(pause) }
    if (still) await wait(still); await go("touchEnd", pts[pts.length - 1])
  }
  try {
    // ---- open
    await s.choose(() => press("Open a video"), ["Ridge walk.mp4", "ridge.json"]); ok("a video and its transcript open", await until(() => p.locator(".app .doc section").count()))
    ok("as long as the file", near(await total(), 64, 1), await p.locator(".clock").innerText().then((t) => t.replace(/\s+/g, " ")))
    ok("the picture is drawn", await until(async () => (await state()).drawn > 0)); await wait(800); await s.shot(`${size}-open`)
    // ---- scrub
    const [px, py] = await mid(p.locator(".picture")), one = await picture(); await drag([[px - 60, py], [px + 60, py]], { still: 60 }); await wait(700); const t1 = await now(), two = await picture(); ok("a drag over the picture goes through the video", t1 > 1, `${t1} s`); ok("and shows another picture", one !== two)
    await press("Play"); const heard = await until(async () => { const a = await state(); return a.playing && a.sound > 0.001 && a }); ok("it plays, with sound", heard, heard && `loudness ${heard.sound.toFixed(4)}`); await wait(1500); await press("Pause"); const t2 = await now(); ok("the clock went on", t2 > t1 + 1, `${t2} s`); const played = (await state()).played; ok("pictures came while playing", played.shown > 15, JSON.stringify(played))
    // ---- words
    const word = (t, i = 0) => p.locator(".doc .w", { hasText: new RegExp(`^${t}$`) }).nth(i), before = await state()
    if (wide) { const a = await mid(word("Um,")); await p.mouse.click(...a) } else { await word("Um,").scrollIntoViewIfNeeded(); await tap(word("Um,")) } await wait(250); ok("a word is chosen", (await state()).sel === "words"); await s.shot(`${size}-word`)
    await press("Cut"); await wait(300); let a = await state(); ok("and cut out of the video", a.seconds < before.seconds - 0.1, `${(a.seconds - before.seconds).toFixed(2)} s`)
    await press("Undo"); await wait(200); ok("undo brings it back", near((await state()).seconds, before.seconds, 0.001)); await press("Redo"); await wait(200); ok("redo cuts it again", near((await state()).seconds, a.seconds, 0.001))
    // Several words at once.
    await tap(word("take", 0)); await wait(150)
    if (wide) { const x = await mid(word("take", 0)), y = await mid(word("each\\.", 0)); await drag([x, y]) } else { const g = await until(() => p.locator(".grip-drop.to.on").boundingBox()), y = await mid(word("each\\.", 0)); if (g) await drag([[g.x, g.y + 24], [y[0] + 20, y[1] + 16]]) }
    await wait(500); a = await state(); ok("a line of words is chosen", a.sel === "words" && a.range >= 3, `${a.range} words`); const s0 = a.seconds; await press("Cut"); await wait(300); a = await state(); await s.shot(`${size}-line`); ok("the line is cut", a.seconds < s0 - 0.6, `${(a.seconds - s0).toFixed(2)} s ${a.sel} ${a.range} ${a.refused}`)
    // ---- the timeline
    if (size === "phone") { await tap(p.locator(".handle")); await wait(500); ok("the timeline opens under the thumb", (await p.locator(".track").boundingBox()).height > 150) }
    // The timeline with tracks on wide screens has a test of its own, try-timeline.mjs.
    await press("Done").catch(() => {}); const track = await p.locator(".track").boundingBox(), cx = track.x + track.width / 2; await wait(300)
    const lane = async () => (await state()).lane, seek = async (t) => { await p.evaluate((t) => window.scar({ seek: t }), t); await wait(250) }
    if (!wide) { await seek(4); const tl0 = await now(); { const y = track.y + 10; await drag([[cx + 40, track.y + (await lane()) + 20], [cx - 60, track.y + (await lane()) + 20]], { still: 80 }); void y } await wait(500); ok("the timeline follows the finger", (await now()) > tl0 + 0.3, `${tl0} to ${await now()} s`) }
    await seek(8); const c0 = (await state()).clips; await press("Split"); await wait(300); a = await state(); ok("split makes two of one", a.clips === c0 + 1, `${a.clips} clips`); await s.shot(`${size}-split`)
    // Trim: choose the clip, then pull its edge.
    if (!wide) { const y = track.y + (await lane()) + 20; await p.mouse.move(0, 0).catch(() => {}); if (wide) await p.mouse.click(cx + 60, y); else { await s.touch("touchStart", cx + 60, y); await s.touch("touchEnd") } await wait(300); a = await state(); ok("a tap chooses a clip", a.sel === "clip"); const len = a.seconds, e = a.edge, x = track.x + e, go = 50; await drag([[x + (wide ? 2 : 6), y], [x + go, y]], { still: 400 }); await s.shot(`${size}-trimmed`); await wait(400); a = await state(); ok("its edge can be pulled in", a.seconds < len - 0.2, `${(a.seconds - len).toFixed(2)} s`); await press("Undo"); await wait(200); ok("one undo takes the whole pull back", near((await state()).seconds, len, 0.001)) }
    // Move the second clip to the front: hold it, then carry it.
    if (!wide) { const y = track.y + (await lane()) + 20, first = (await state()).order; await seek(8.05); await drag([[cx + 90, y], [cx + 92, y - 4], [cx - 10, y], [track.x + 14, y]], { hold: 450, still: 500 }); await wait(900); a = await state(); ok("a held clip can be carried elsewhere", a.order !== first, `${first} to ${a.order}`); await s.shot(`${size}-moved`); if (a.order !== first) { await press("Undo"); await wait(200) } }
    // ---- a title and music
    await press("Done").catch(() => {}); await seek(2); await press("Add"); await wait(400); await s.shot(`${size}-add`); await press("Title"); await wait(700); const field = p.getByRole("textbox", { name: "Title" }); await field.fill("Four days on the ridge"); await wait(300); a = await state(); ok("a title is written", a.titles.includes("Four days on the ridge"), a.titles.join(", ")); await s.shot(`${size}-title`); await field.press("Enter"); await wait(500); await press("Done").catch(() => {})
    await press("Add"); await wait(400); await s.choose(() => press("Music"), ["Evening.mp3"]); ok("music comes in under the voice", await until(async () => (await state()).music)); await wait(600)
    if (await s.button("Sound").count()) { await press("Sound"); await wait(500); await s.shot(`${size}-sound`); const k = p.getByRole("slider", { name: "Music" }); await k.focus(); for (let i = 0; i < 5; i++) await p.keyboard.press("ArrowRight"); await wait(300); ok("its loudness can be set", near((await state()).loud, 0.35, 0.011), (await state()).loud); await p.keyboard.press("Escape"); await wait(500) }
    await press("Done").catch(() => {}); if (await s.button("Captions").count()) { await press("Captions"); await wait(500); await tap(p.getByRole("switch", { name: "Captions" })); await wait(500); ok("captions come on", (await state()).captions); await s.shot(`${size}-captions`); await p.keyboard.press("Escape"); await wait(500) }
    // ---- close the page and come back
    await wait(1200); const was = await state(); await s.done(); s = await open(size, { profile }); p = s.p; ok("after closing, it's in the list", await until(() => p.locator(".video b", { hasText: "Ridge walk" }).count())); await wait(500); await s.shot(`${size}-videos`); await tap(p.locator(".video").first()); ok("and opens again", await until(() => p.locator(".app .doc section").count())); await wait(1200); a = await state()
    ok("exactly as it was", a.text === was.text && a.missing === 0, a.text === was.text ? `${a.missing} missing` : "another timeline"); ok("with the playhead where it stood", near(a.now, was.now, 0.05), `${a.now.toFixed(2)} and ${was.now.toFixed(2)}`); ok("and the picture there", await until(async () => (await state()).drawn > 0))
    await press("Undo"); await wait(300); ok("undo still works after coming back", (await state()).text !== was.text); await press("Redo"); await wait(300); ok("and redo", (await state()).text === was.text); await s.shot(`${size}-again`)
    // ---- export
    await press("Export"); await wait(500); await s.shot(`${size}-export`); const radios = p.getByRole("radio", { name: "720p" }); if (await radios.count()) await tap(radios); await tap(s.button("Export").last()); await until(() => p.getByRole("progressbar").count()); await wait(2500); await s.shot(`${size}-exporting`)
    const done = await until(() => s.button("Save").count(), 240000); ok("the export runs to its end", done); if (done) { await s.shot(`${size}-exported`); const [d] = await Promise.all([p.waitForEvent("download"), press("Save")]); const f = `${OUT}/${size}.mp4`; await d.saveAs(f); const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height,nb_frames", "-of", "json", f]).toString()); ok("a file that plays, as long as the video", near(Number(j.format.duration), a.seconds, 0.08), `${j.format.duration} s, ${j.streams.map((x) => `${x.codec_name} ${x.width ? `${x.width}x${x.height} ${x.nb_frames} pictures` : ""}`).join(", ")}`); execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", f, "-f", "null", "-"]); ok("and decodes without a mistake", true) }
  } catch (e) { ok(`${size} went through`, false, String(e.stack ?? e).slice(0, 700)); await s.shot(`${size}-stuck`).catch(() => {}) }
  ok("nothing complained", s.errors.length === 0, s.errors.slice(0, 4).join(" | ").slice(0, 900)); await s.done().catch(() => {})
}
console.log(`${n} checks, ${bad} wrong`); void FILES; void existsSync

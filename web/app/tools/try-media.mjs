// node try-media.mjs DIST SHOTS [PART...]: works the media pool, the source viewer, the Deliver page, smaller copies and projects in the real page, with the mouse
// and keys, both with `scar edit` and as a plain web page, and holds what comes out against the timeline file, `scar still`, `scar render` and ffprobe. DIST is
// built with --dev. Parts don't touch each other, so several can run at once. Footage comes from out/clips.
import { execFileSync, spawn } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
const root = realpathSync(new URL("../../..", import.meta.url)), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core"), scar = `${root}/edit/scar`, dist = realpathSync(process.argv[2]), shots = process.argv[3], only = process.argv.slice(4), clips = `${root}/out/clips`
mkdirSync(shots, { recursive: true }); const work = realpathSync(mkdtempSync(`${tmpdir()}/scar-media-`)), wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0
const ok = (what, good, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const until = async (f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > end) return false; await wait(100) } }
const ff = (...a) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a]), probe = (f, what, of = "v:0") => execFileSync("ffprobe", ["-v", "error", "-select_streams", of, "-show_entries", `stream=${what}`, "-of", "csv=p=0", f], { encoding: "utf8" }).trim(), long = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] })
/** A folder with a film of a bit of everything, and more footage beside it that the film doesn't use. */
const film = (name) => {
  const dir = `${work}/${name}`; mkdirSync(`${dir}/more/second day`, { recursive: true }); for (const x of ["a", "b", "c"]) copyFileSync(`${clips}/${x}.mp4`, `${dir}/${x}.mp4`); copyFileSync(`${clips}/tone.wav`, `${dir}/tone.wav`); copyFileSync(`${clips}/s3.png`, `${dir}/photo.png`)
  ff("-f", "lavfi", "-i", "testsrc=s=640x360:r=30:d=4", "-f", "lavfi", "-i", "sine=f=330:d=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/more/count.mp4`); ff("-f", "lavfi", "-i", "smptehdbars=s=1280x720:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", `${dir}/more/second day/bars.mp4`); writeFileSync(`${dir}/more/notes.txt`, "not footage")
  writeFileSync(`${dir}/film.json`, JSON.stringify({ size: [1280, 720], fps: 30, clips: [{ id: "one", src: "a.mp4", in: 0, out: 4 }, { id: "two", src: "b.mp4", in: 1, out: 6 }, { id: "three", src: "c.mp4", in: 0, out: 4 }], layers: [{ id: "title", type: "text", text: "Title", start: 5, end: 7, at: "top" }], audio: [{ id: "music", src: "tone.wav", volume: 0.5 }] })); return dir
}
/** Opens a page and keeps what went wrong in it. */
const tab = async (url, o = {}) => {
  const c = await browser.newContext({ viewport: { width: 1600, height: 1000 }, colorScheme: "light", acceptDownloads: true, ...o }), t = await c.newPage(), wrong = []; t.on("pageerror", (e) => wrong.push(e.stack ?? e.message)); t.on("console", (m) => { if (m.type() === "error" && !/status of 4/.test(m.text())) wrong.push(m.text()) })
  // The browser's own pickers can't be reached from here, the older ones can.
  await t.addInitScript(() => { for (const n of ["showOpenFilePicker", "showDirectoryPicker", "showSaveFilePicker"]) { delete window[n]; delete Window.prototype[n] } }); await t.goto(url)
  const tile = (name) => t.locator(".tile", { has: t.locator(".name", { hasText: new RegExp(`^${name}$`) }) }), shot = (name) => t.screenshot({ path: `${shots}/${name}.png` }), doc = async () => JSON.parse((await t.evaluate(() => window.scar())).text), now = async () => (await t.evaluate(() => window.scar())).now
  const both = async (name) => { await shot(`${name}-light`); await t.emulateMedia({ colorScheme: "dark" }); await wait(500); await shot(`${name}-dark`); await t.emulateMedia({ colorScheme: "light" }); await wait(200) }
  return { c, t, wrong, tile, shot, both, doc, now, seek: (x) => t.evaluate((x) => { window.scar({ seek: x }) }, x), key: async (...k) => { for (const x of k) { await t.keyboard.press(x); await wait(60) } }, fine: (what) => ok(`${what}: no errors in the page`, !wrong.length, wrong.join(" | ")), end: () => c.close() }
}
/** `scar edit` on a film. Its dialog for files answers with what `chosen` has. */
const pc = async (dir, { file = "film.json", env = {}, ...o } = {}) => {
  const bin = `${dir}/.bin`, chosen = `${dir}/.chosen`; mkdirSync(bin, { recursive: true }); writeFileSync(`${bin}/zenity`, `#!/bin/sh\ncat '${chosen}'\n`); chmodSync(`${bin}/zenity`, 0o755)
  const p = spawn(scar, ["edit", `${dir}/${file}`, "--no-open", "--app", dist], { env: { ...process.env, HOME: `${dir}/.home`, XDG_CACHE_HOME: `${dir}/.cache`, XDG_STATE_HOME: `${dir}/.state`, ...env, PATH: `${bin}:${process.env.PATH}` }, stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((r) => p.stdout.once("data", (d) => r(String(d).trim()))), s = await tab(url, o)
  await s.t.getByRole("button", { name: "Play", exact: true }).first().waitFor({ timeout: 30000 }); await s.t.locator(".tile").first().waitFor(); await wait(1200)
  return { ...s, url, choose: (...f) => writeFileSync(chosen, f.join("\t")), disk: () => JSON.parse(readFileSync(`${dir}/${file}`, "utf8")), end: async () => { await s.end(); p.kill("SIGINT"); await new Promise((r) => p.exitCode !== null ? r() : p.once("exit", r)) } }
}
/** The page from an ordinary web server, with files chosen in the browser. */
let ports = 4600 + process.pid % 300
const plain = async (files, o) => {
  const port = ports++, p = spawn("bun", [`${root}/web/app/serve.ts`, String(port)], { env: { ...process.env, DIST: dist }, stdio: ["ignore", "pipe", "ignore"] }); await new Promise((r) => p.stdout.once("data", r)); const s = await tab(`http://localhost:${port}/`, o)
  const pick = async (press, all) => { const [f] = await Promise.all([s.t.waitForEvent("filechooser"), press()]); await f.setFiles(all) }
  await pick(() => s.t.getByRole("button", { name: "Open a video" }).click(), files); await s.t.locator(".tile").first().waitFor({ timeout: 30000 }); await wait(1200)
  return { ...s, port, pick, end: async () => { await s.end(); p.kill() } }
}
const pixels = (f, vf = "") => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", f, "-vf", `${vf}scale=160:90,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"]), apart = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length }
/** How far an element's picture is from an image file, of 255. */
const like = async (s, where, file, name) => { await s.t.locator(where).screenshot({ path: `${shots}/${name}.png` }); return apart(pixels(`${shots}/${name}.png`), pixels(file)) }
const near = (a, b, e = 0.02) => Math.abs(a - b) < e
const names = (d) => Object.fromEntries((d.bins ?? []).map((b) => [b.name ?? b.id, Object.keys(b.files ?? {})]))

const PARTS = {
  // ---- 1. the media pool
  pool: async () => {
    const dir = film("pool"), s = await pc(dir), { t } = s
    ok("everything the film uses is in the pool", (await t.locator(".tile .name").allInnerTexts()).join() === "a.mp4,b.mp4,c.mp4,tone.wav", (await t.locator(".tile .name").allInnerTexts()).join()); ok("opening it changes nothing on the disk", !s.disk().bins)
    s.choose(`${dir}/more`); await t.getByRole("button", { name: "Import" }).click(); await t.getByRole("menuitem", { name: "Folder" }).click(); await until(() => names(s.disk()).master?.length > 5)
    ok("a chosen folder brings its footage and nothing else", names(s.disk()).master?.some((f) => f.endsWith("more/count.mp4")) && names(s.disk()).master.some((f) => f.endsWith("bars.mp4")) && !JSON.stringify(s.disk()).includes("notes.txt"), JSON.stringify(names(s.disk()))); ok("and the video stays as it was", s.disk().clips.length === 3)
    await s.key("Control+Shift+N"); await t.keyboard.type("Second day"); await s.key("Enter"); await s.tile("Second day").waitFor(); const from = await s.tile("bars.mp4").locator(".pic").boundingBox(), to = await s.tile("Second day").boundingBox()
    await t.mouse.move(from.x + 30, from.y + 30); await t.mouse.down(); await t.mouse.move(from.x + 60, from.y + 40, { steps: 4 }); await t.mouse.move(to.x + 40, to.y + 40, { steps: 6 }); await s.shot("pool-drag"); await t.mouse.up(); await wait(700)
    ok("a file dragged onto a bin lies in it", names(s.disk())["Second day"]?.length === 1, JSON.stringify(names(s.disk()))); await s.key("Control+z"); await wait(700); ok("one undo puts it back", names(s.disk())["Second day"]?.length === 0); await s.key("Control+Shift+Z"); await wait(600)
    await t.getByPlaceholder("Search").fill("bars h.264"); await wait(200); ok("search looks in every bin, also for the codec", (await t.locator(".tile .name").allInnerTexts()).join() === "bars.mp4"); await t.getByPlaceholder("Search").fill("")
    await s.tile("count.mp4").click(); await wait(200); ok("it says what a file is", /640 × 360, 30 fps/.test(await t.locator(".about").innerText()) && /H\.264/.test(await t.locator(".about").innerText()), (await t.locator(".about").innerText()).replace(/\n/g, " "))
    await s.tile("b.mp4").click(); await wait(200); ok("and where the video has it", (await t.locator(".uses button").allInnerTexts()).join() === "0:04.0"); await t.locator(".uses button").click(); await wait(200); ok("a press goes there", near(await s.now(), 4))
    await s.tile("count.mp4").click({ button: "right" }); await t.getByRole("menuitem", { name: "Rename" }).click(); await t.keyboard.type("Counting"); await s.key("Enter"); await wait(700); ok("a new name stays in the pool alone", Object.values(s.disk().bins[0].files).some((f) => f.name === "Counting") && existsSync(`${dir}/more/count.mp4`))
    const p = await s.tile("Counting").locator(".pic").boundingBox(), seen = []; for (const x of [0.1, 0.4, 0.65, 0.9]) { await t.mouse.move(p.x + p.width * x, p.y + 20); await wait(700); const f = `${work}/scrub.png`; await t.screenshot({ path: f, clip: p }); seen.push(pixels(f)) } ok("the picture follows the pointer", apart(seen[0], seen[1]) > 1 && apart(seen[1], seen[2]) > 1 && apart(seen[2], seen[3]) > 1, seen.slice(1).map((x, i) => apart(x, seen[i]).toFixed(1)).join(" ")); await t.mouse.move(900, 300)
    await t.getByRole("button", { name: "Sort" }).click(); await t.getByRole("menuitem", { name: "Length" }).click(); await wait(200); const order = await t.locator(".tile .name").allInnerTexts(); ok("sorted by length", order.indexOf("Counting") < order.indexOf("a.mp4"), order.join())
    await s.both("pool"); await t.getByRole("button", { name: "Thumbnails or list" }).click(); await wait(400); await s.both("pool-list"); await t.getByRole("button", { name: "Thumbnails or list" }).click()
    await t.reload(); await s.tile("Counting").waitFor({ timeout: 20000 }); await wait(800); ok("after a reload the pool is the same", (await t.locator(".tile .name").allInnerTexts()).sort().join() === "Counting,Second day,a.mp4,b.mp4,c.mp4,tone.wav", (await t.locator(".tile .name").allInnerTexts()).join())
    await s.tile("a.mp4").click(); await s.key("Delete"); ok("what the video uses isn't removed", /is in the video/.test(await t.locator(".notice").innerText()) && s.disk().clips.length === 3); await t.getByRole("button", { name: "Close" }).last().click(); await s.tile("Counting").click(); await s.key("Delete"); await wait(700); ok("what it doesn't use is, and the file stays", !JSON.stringify(s.disk().bins).includes("count.mp4") && existsSync(`${dir}/more/count.mp4`))
    s.fine("pool"); await s.end(); ok("the film renders as before", execFileSync(scar, ["check", `${dir}/film.json`, "--json"], { encoding: "utf8" }).includes('"ok":true'))
  },
  missing: async () => {
    const dir = film("missing"); execFileSync(scar, ["files", `${dir}/film.json`, "--note"]); mkdirSync(`${work}/elsewhere`, { recursive: true }); execFileSync("mv", [`${dir}/b.mp4`, `${work}/elsewhere/moved.mp4`]); const s = await pc(dir), { t } = s
    ok("a missing file is said to be", /Missing/.test(await s.tile("b.mp4").innerText()) && await t.locator(".lost").isVisible()); await s.shot("missing")
    s.choose(`${dir}/c.mp4`); await s.tile("b.mp4").click(); await t.locator(".about").getByRole("button", { name: "Find the file" }).click(); await t.locator(".notice").waitFor(); ok("another file doesn't pass for it", /isn't the file/.test(await t.locator(".notice").innerText()), (await t.locator(".notice b").innerText())); await t.locator(".notice").getByRole("button", { name: "Close" }).click()
    s.choose(`${work}/elsewhere/moved.mp4`); await t.locator(".about").getByRole("button", { name: "Find the file" }).click(); await until(async () => !await t.locator(".lost").isVisible()); await wait(1200); ok("the right one is found under its new name, and the film with it", s.disk().clips[1].src.endsWith("elsewhere/moved.mp4") && s.disk().clips[1].in === 1, s.disk().clips[1].src)
    ok("and the native engine finds it too", execFileSync(scar, ["check", `${dir}/film.json`, "--json"], { encoding: "utf8" }).includes('"ok":true')); s.fine("missing"); await s.end()
  },
  // ---- 2. the source viewer and the edits
  source: async () => {
    const dir = film("source"), s = await pc(dir), { t } = s, view = t.locator(".slot.source")
    await s.tile("a.mp4").dblclick(); await view.locator(".film").waitFor(); await wait(1500); const [x, y] = [await view.locator(".face").boundingBox(), await t.locator(".stage .picture").boundingBox()]; ok("two pictures of the same size stand beside each other", near(x.width, y.width, 20) && near(x.y, y.y, 12) && x.x + x.width <= y.x, `${x.width.toFixed(0)} and ${y.width.toFixed(0)}`)
    const at = async () => { const [m, r] = (await view.locator(".ctl b").innerText()).split(":"); return +m * 60 + +r }, film0 = await s.now()
    await s.key("End", "Home", "ArrowRight", "ArrowRight", "Shift+ArrowRight"); await wait(400); ok("its playhead has its own keys, and the film's stays", near(await at(), 1.07, 0.11) && near(await s.now(), film0), `${await at()} and ${await s.now()}`); await wait(900)
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-i", `${dir}/a.mp4`, "-vf", "select=eq(n\\,32)", "-frames:v", "1", `${work}/src.png`]); const d = await like(s, ".slot.source .face", `${work}/src.png`, "source-face"); ok("it shows that very picture of the file", d < 6, `${d.toFixed(2)} of 255 apart`)
    await s.key("i"); await s.key("Shift+ArrowRight", "o"); await wait(700); const m = Object.values(s.disk().bins[0].files).find((f) => f.in); ok("In and Out are kept with the file, the last picture included", near(m.in, 32 / 30, 0.002) && near(m.out, 63 / 30, 0.002), JSON.stringify(m)); await s.both("source")
    const t0 = await at(); await s.key("l"); await wait(900); const t1 = await at(); await s.key("k"); await wait(200); const t2 = await at(); await s.key("j", "j"); await wait(700); const t3 = await at(); await s.key("k"); ok("L plays, K stops, J J goes back twice as fast", t1 > t0 + 0.3 && t3 < t2 - 0.6 && near(await at(), t3, 0.5), [t0, t1, t2, t3].join(" ")); await s.key("Shift+I"); await wait(300); ok("Shift+I goes to In", near(await at(), 1.07, 0.11), await at())
    // Three-point edits, each held against what the timeline file says.
    const clip = (d) => d.clips.map((c) => `${c.src.replace(/\.\w+$/, "")} ${(c.in ?? 0).toFixed(2)}-${(c.out ?? c.duration).toFixed(2)}${c.speed ? ` x${c.speed.toFixed(3)}` : ""}`), len = 31 / 30
    const edit = async (key, at) => { await s.seek(at); await wait(100); await t.keyboard.press(key); await wait(900); return s.disk() }, undo = async () => { await t.locator(".stage .picture").click({ position: { x: 5, y: 5 } }); await wait(80); if (await t.locator(".tools").getByRole("button", { name: "Pause" }).count()) await t.locator(".tools").getByRole("button", { name: "Pause" }).click(); await s.key("Control+z"); await wait(600); return s.disk() }
    const was = clip(s.disk()).join(), whole = 13
    let e = await edit("F9", 6); ok("Insert splits the clip and pushes the rest on", clip(e).join() === `a 0.00-4.00,b 1.00-3.00,a 1.07-2.10,b 3.00-6.00,c 0.00-4.00`, clip(e).join()); ok("what starts later moves along, and what began before stays", near(e.layers[0].start, 5) && near((await t.evaluate(() => window.scar())).seconds, whole + len, 0.04)); ok("the playhead stands after it", near(await s.now(), 6 + len, 0.04), await s.now()); e = await undo(); ok("and it's one undo", clip(e).join() === was, clip(e).join())
    e = await edit("F10", 6); ok("Overwrite covers what's there, and the length stays", clip(e).join() === `a 0.00-4.00,b 1.00-3.00,a 1.07-2.10,b 4.03-6.00,c 0.00-4.00` && near((await t.evaluate(() => window.scar())).seconds, whole, 0.04), clip(e).join()); await undo()
    e = await edit("F12", 6); const l = e.layers.at(-1); ok("Place on top lays it over", l.type === "video" && near(l.start, 6) && near(l.end, 6 + len, 0.002) && near(l.in, 32 / 30, 0.002) && clip(e).join() === was, JSON.stringify(l)); await undo()
    e = await edit("Shift+F10", 6); ok("Ripple overwrite takes the whole clip's place, and the rest closes up", clip(e).join() === "a 0.00-4.00,a 1.07-2.10,c 0.00-4.00", clip(e).join()); await undo()
    e = await edit("Shift+F11", 6); ok("Fit to fill changes its speed", clip(e).join() === `a 0.00-4.00,a 1.07-2.10 x${(len / 5).toFixed(3)},c 0.00-4.00` && near((await t.evaluate(() => window.scar())).seconds, whole, 0.04), clip(e).join()); await undo()
    e = await edit("Shift+F12", 6); ok("Append goes to the end", clip(e).join() === `${was},a 1.07-2.10`, clip(e).join()); await undo()
    await view.locator(".face").click({ position: { x: 4, y: 4 } }); await s.key("k"); await s.key("Shift+I"); await wait(200); const src = await at(); void src; e = await edit("F11", 4.5); ok("Replace lines up both playheads", clip(e)[1].startsWith("a 0.57-5.57"), clip(e).join()); await undo()
    // F goes from the film to the same picture in its file.
    await s.seek(6); await t.locator(".stage .picture").click({ position: { x: 5, y: 5 } }); await s.key("Space"); await s.seek(6); await s.key("f"); await wait(1800); ok("F finds the same picture in its file", (await view.locator(".ctl .btn:not(.icon)").innerText()) === "b.mp4" && near(await at(), 3, 0.11), `${await view.locator(".ctl .btn:not(.icon)").innerText()} at ${await at()}`)
    // Dragging: onto the film's picture, and into the timeline.
    const from = await s.tile("c.mp4").locator(".pic").boundingBox(), pic = await t.locator(".stage .picture").boundingBox(); await t.mouse.move(from.x + 30, from.y + 30); await t.mouse.down(); await t.mouse.move(pic.x + pic.width * 0.75, pic.y + pic.height * 0.93, { steps: 8 }); await wait(250); await s.both("source-edits"); await t.mouse.up(); await wait(900); ok("let go over Append, it goes to the end", s.disk().clips.length === 4 && s.disk().clips[3].src === "c.mp4", clip(s.disk()).join()); await undo()
    const line = await t.locator(".timeline").boundingBox(); await s.seek(6); await wait(200); await t.mouse.move(from.x + 30, from.y + 30); await t.mouse.down(); await t.mouse.move(line.x + line.width / 2 + 4, line.y + 110, { steps: 8 }); await wait(200); await s.shot("source-timeline"); await t.mouse.up(); await wait(900); ok("let go in the timeline, it lies there", clip(s.disk())[2]?.startsWith("c 0.00") && near(s.disk().clips[1].out, 3, 0.02), clip(s.disk()).join()); await undo()
    await s.key("q"); await wait(100); ok("Q goes to the source", await view.evaluate((n) => n.classList.contains("in-use"))); await view.getByRole("button", { name: "Close" }).click(); await wait(400); ok("closed, the film has the room again", !(await view.isVisible())); s.fine("source"); await s.end()
  },
}
try { for (const [name, run] of Object.entries(PARTS)) if (!only.length || only.includes(name)) { try { await run() } catch (e) { ok(`${name} runs to its end`, false, e.stack) } } } finally { await browser.close(); if (!process.env.KEEP) rmSync(work, { recursive: true, force: true }) }
console.log(bad ? `${bad} went wrong` : "the media holds"); process.exit(bad ? 1 : 0)

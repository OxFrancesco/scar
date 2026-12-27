// node wrong.mjs: what isn't the usual way. Other kinds of footage, a timeline opened as a file, words stopped and gone on with, and everything that can go wrong.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { FILES, open, OUT, wait } from "./drive.mjs"
let bad = 0, n = 0; const ok = (what, good, more = "") => { n++; if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const until = async (f, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const x = await f().catch(() => undefined); if (x) return x; await wait(80) } return undefined }
const part = async (name, size, o, f) => {
  if (process.argv[2] && !name.includes(process.argv[2])) return; console.log(`-- ${name}`); const s = await open(size, o), { p } = s, tap = (l) => size === "wide" ? l.click() : l.tap()
  const h = { ...s, state: () => p.evaluate(() => window.scar?.()), press: (x) => tap(s.button(x).first()), tap, up: () => until(() => p.locator(".app").count()), notice: async () => (await until(() => p.locator(".notice").innerText({ timeout: 500 }), 15000))?.replace(/\s+/g, " ").trim() }
  try { await f(h) } catch (e) { ok(`${name} went through`, false, String(e.stack ?? e).slice(0, 600)); await s.shot("wrong-stuck").catch(() => {}) } finally { const e = s.errors.filter((x) => !/Broken|Old tape/.test(x)); if (e.length) console.log("     said:", e.slice(0, 3).join(" | ").slice(0, 500)); await s.done().catch(() => {}) }
}
const doc = { clips: [{ id: "a", src: "Ridge walk.mp4", in: 1, out: 6 }, { id: "b", src: "Lake 4K.mp4", in: 2, out: 5 }], layers: [{ type: "text", text: "The lake", start: 5.2, end: 7.5, at: "top" }], words: { "Ridge walk.mp4": "ridge.json" } }; writeFileSync(`${FILES}/walk.json`, JSON.stringify(doc))

await part("portrait", "phone", {}, async ({ choose, press, up, state, shot, p }) => {
  await choose(() => press("Open a video"), ["Swim.mp4"]); ok("a tall video without sound opens", await up()); await wait(900); const b = await p.locator(".picture").boundingBox(), a = await state(); ok("and stands upright, whole", b.height > b.width && b.y + b.height < 520, `${b.width.toFixed(0)} by ${b.height.toFixed(0)}`); ok("it offers no words", !(await p.getByRole("button", { name: "Words" }).count())); ok("the picture is there", a.drawn > 2000); await shot("portrait-phone")
  await p.locator(".track").waitFor(); await press("Play"); await wait(1500); const q = await state(); ok("it plays without sound", q.playing && q.now > 0.6, `${q.now.toFixed(2)} s`)
})
await part("portrait", "wide", { theme: "dark" }, async ({ choose, press, up, shot, state, p }) => {
  await choose(() => press("Open a video"), ["Swim.mp4", "Lake 4K.mp4", "Map.png"]); ok("three files open one after the other", await up()); await wait(900); const a = await state(); ok("as three clips", a.clips === 3, `${a.seconds.toFixed(1)} s`); await shot("portrait-wide")
  await press("Add"); await wait(400); await choose(() => press("Picture"), ["Map.png"]); await until(async () => (await state()).sel === "layer"); await wait(800); ok("a picture lies over the video", (await state()).text.includes('"image"')); await shot("picture-over"); void p
})
await part("project file", "wide", {}, async ({ choose, press, state, p, shot }) => {
  await choose(() => press("Open a video"), ["walk.json"]); ok("a timeline says which files it needs", await until(() => p.getByText("Lake 4K.mp4").count()), (await p.locator(".gather ul").innerText()).replace(/\s+/g, ", ")); await shot("gathering"); await choose(() => press("Choose the files"), ["Ridge walk.mp4", "Lake 4K.mp4", "ridge.json"]); await until(() => p.locator(".app").count()); await wait(1200); const a = await state()
  ok("and opens with them", a?.clips === 2 && a.titles[0] === "The lake" && a.words > 0, a && `${a.seconds.toFixed(2)} s, ${a.words} words`); await p.evaluate(() => window.scar({ seek: 6.4 })); await wait(1200); await shot("project-file")
})
await part("drop", "wide", { profile: undefined }, async ({ drop, state, up, errors, p }) => {
  await drop(["Ridge walk.mp4"]); ok("a video dropped on the page opens", await up()); await wait(700); ok("and can be cut", (await state()).seconds > 60); await drop(["Evening.mp3"]); ok("music dropped into it comes in", await until(async () => (await state()).music)); void errors; void p
})
await part("handles", "wide", {}, async (h) => {
  const profile = `${OUT}/profile-handles`; rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true }); let s = await open("wide", { profile }); await s.drop(["Lake 4K.mp4"]); await until(() => s.p.locator(".app").count()); await wait(1500); await s.done()
  s = await open("wide", { profile }); await until(() => s.p.locator(".video").count()); await s.p.locator(".video").first().click(); await until(() => s.p.locator(".app").count()); await wait(1200); const text = await s.p.locator(".lost").innerText().catch(() => ""); const a = await s.p.evaluate(() => window.scar()); ok("a dropped video is found again after the browser was closed", a.missing === 0 || /asks/.test(text), a.missing ? text.replace(/\s+/g, " ") : "without a question"); await s.shot("handles"); await s.done(); void h
})
await part("moved", "phone", {}, async ({ choose, press, up, state, p, shot, notice, tap }) => {
  await choose(() => press("Open a video"), ["Ridge walk.mp4", "ridge.json"]); await up(); await wait(1500); const was = await state()
  // The browser lost the file: its row and its copy go.
  await p.evaluate(() => new Promise((done) => { const r = indexedDB.open("scar"); r.onsuccess = () => { const t = r.result.transaction("footage", "readwrite"); t.objectStore("footage").clear(); t.oncomplete = () => { r.result.close(); done() } } })); await p.reload(); ok("the page comes back to the same video by itself", await up()); await wait(900); await shot("moved")
  const said = (await p.locator(".lost").innerText()).replace(/\s+/g, " "); ok("it says that the file is gone", /isn't where it was/.test(said), said); ok("the cuts and words are still there", (await state()).text === was.text && (await state()).words === was.words)
  await choose(() => press("Choose the file"), ["Swim.mp4"]); const no = await notice(); ok("another file is refused, in words", /isn't the file/.test(no ?? ""), no); await shot("moved-other"); await tap(p.locator(".notice button").last()); await wait(300); await choose(() => press("Choose the file"), ["Ridge walk.mp4"]); ok("the right one is taken, whatever happened before", await until(async () => (await state()).missing === 0 && (await state()).drawn > 0)); await wait(600); await shot("moved-found")
})
await part("unreadable", "phone", {}, async ({ choose, press, notice, shot, p }) => {
  await choose(() => press("Open a video"), ["Broken.mp4"]); const a = await notice(); ok("a broken file is explained", a, a); await shot("broken")
  await choose(() => press("Open a video"), ["Old tape.mkv"]); await wait(1200); const b = await notice(); ok("an unknown codec is explained", /H\.264/.test(b ?? ""), b); await shot("codec"); ok("and the page is still usable", await p.getByRole("button", { name: "Open a video" }).isEnabled())
})
await part("export", "wide", {}, async ({ choose, press, up, p, state, shot, notice, button }) => {
  await choose(() => press("Open a video"), ["Ridge walk.mp4", "ridge.json"]); await up(); await wait(1500); await press("Export"); await wait(400); await button("Export").last().click(); await until(async () => Number(await p.getByRole("progressbar").getAttribute("aria-valuenow")) > 20, 120000); await shot("export-going"); await press("Stop"); await wait(700); ok("a stopped export leaves the editor as it was", (await state()).seconds > 60)
  const size = () => p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("exports"); let n = 0; for await (const [k, f] of d) n += (await f.getFile()).size; return n }); const kept = await size(); ok("what's finished is kept", kept > 1e5, `${(kept / 1e6).toFixed(1)} MB`)
  if (!(await button("Export").count() > 1)) { await press("Export"); await wait(300) } await button("Export").last().click(); const first = await until(async () => Number(await p.getByRole("progressbar").getAttribute("aria-valuenow")), 20000); ok("it goes on from there, not from the start", first >= 10, `${first}%`); ok("and finishes", await until(() => button("Save").count(), 180000)); await shot("export-done")
  // No room: the browser says there's nothing left.
  await p.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 1e6, usage: 9.9e5 }) }); await p.keyboard.press("Escape"); await wait(400); await press("Export"); await wait(300); await button("Export").last().click(); const no = await notice(); ok("no room is said before it starts", /room/.test(no ?? ""), no); await shot("no-room")
})
await part("words", "phone", {}, async ({ choose, press, up, p, state, shot, button }) => {
  await choose(() => press("Open a video"), ["Ridge walk.mp4"]); await up(); await wait(1200); await press("Words"); await wait(700); await shot("words-phone"); await press("Write down the words"); await wait(500); await shot("words-phone-going"); ok("the first words come", await until(async () => (await state()).words > 0, 90000)); await wait(300); await shot("words-phone-half"); await press("Stop"); await wait(900); const a = await state(); ok("and can be stopped", await button("Go on").count(), `${a.words} words`); await shot("words-phone-stopped")
  await p.reload(); await up(); await wait(1200); ok("after a reload they're there", (await state()).words === a.words); await press("Go on"); ok("and it goes on to the end", await until(async () => !(await button("Go on").count()) && !(await button("Stop").count()) && (await state()).words > a.words + 20, 120000), `${(await state()).words} words`); await shot("words-phone-done")
})
await part("two tabs", "wide", {}, async ({ choose, press, up, c, p }) => {
  await choose(() => press("Open a video"), ["Swim.mp4"]); await up(); await wait(1000); const q = await c.newPage(); await q.goto(p.url()); const said = await until(() => q.locator(".notice").innerText({ timeout: 500 })); ok("the same video in a second tab is refused, in words", /open in another tab/.test(said ?? ""), said?.replace(/\s+/g, " "))
})
await part("delete", "phone", {}, async ({ choose, press, up, p, state, tap }) => {
  await choose(() => press("Open a video"), ["Swim.mp4"]); await up(); await wait(1000); void state; await press("Videos"); await until(() => p.locator(".video").count()); await tap(p.getByRole("button", { name: "Delete Swim" })); await wait(500); ok("a video can be deleted", !(await p.locator(".video").count())); await press("Undo"); await wait(200); await p.reload(); ok("and brought back", await until(() => p.locator(".video").count()))
})
console.log(`${n} checks, ${bad} wrong`); void readFileSync

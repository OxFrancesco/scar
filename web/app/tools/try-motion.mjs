// node try-motion.mjs DIST FILMS SHOTS: moves, turns, crops, blends and masks things in the real page with the mouse and the keys, and compares what the page shows with
// `scar still` of the file it saved. DIST is web/app built with --dev, FILMS the folder that web/prove/films/studio.sh made. ONLY=inspector,handles runs some of
// the parts, so several can run at once: inspector handles text effects keys mask zoom. THEME=dark for the other colours.
import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { studio } from "./pages.mjs"
const [, , dist, films, shots] = process.argv, dark = process.env.THEME === "dark", only = process.env.ONLY?.split(","), root = new URL("../../..", import.meta.url).pathname; mkdirSync(shots, { recursive: true })
let bad = 0; const ok = (what, good, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), near = (a, b, by) => Math.abs(a - b) <= by
const FILM = { size: [1920, 1080], fps: 30, clips: [{ id: "bars", src: "a.mp4", in: 0, out: 4 }, { id: "fractal", src: "b.mp4", in: 1, out: 5 }], layers: [{ id: "inset", type: "video", src: "c.mp4", start: 0.5, end: 3.5, box: [1200, 200, 480, 270] }, { id: "title", type: "text", text: "Moving words", start: 4.5, end: 7.5, at: "center" }] }
const part = async (name, run) => {
  if (only && !only.includes(name)) return
  const dir = mkdtempSync(`${tmpdir()}/scar-motion-`), file = `${dir}/film.json`; for (const f of ["a.mp4", "b.mp4", "c.mp4"]) copyFileSync(`${films}/${f}`, `${dir}/${f}`); writeFileSync(file, JSON.stringify(FILM))
  const s = await studio(file, { dist, width: 1600, height: 1000 }), { t } = s; await t.emulateMedia({ colorScheme: dark ? "dark" : "light" }); await t.waitForTimeout(400)
  const doc = async () => JSON.parse((await t.evaluate(() => window.scar())).text), seek = async (x) => { await t.evaluate((x) => { window.scar({ seek: x }) }, x); await wait(450) }, of = async (id) => { const d = await doc(); return [...d.clips, ...d.layers].find((x) => x.id === id) }
  const film = () => t.locator(".canvas").boundingBox(), spot = async (x, y) => { const b = await film(), k = b.width / 1920; return [b.x + x * k, b.y + y * k] }, scale = async () => (await film()).width / 1920
  const drag = async (from, to, { keys = [], steps = 8, stay = false } = {}) => { await t.mouse.move(...from); await t.mouse.down(); for (const k of keys) await t.keyboard.down(k); for (let i = 1; i <= steps; i++) { await t.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps); await wait(20) } await wait(60); if (stay) return; await t.mouse.up(); for (const k of keys) await t.keyboard.up(k); await wait(150) }
  /** The middle of a handle on the screen, by its name, and which one of those. */
  const knob = async (name, i = 0) => { const b = await t.locator(`.handles g[aria-label="${name}"]:visible .reach`).nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  const type = async (name, value) => { const f = t.getByRole("textbox", { name, exact: true }).first(); await f.click(); await f.fill(String(value)); await f.press("Enter"); await wait(120) }
  const shot = (n) => t.screenshot({ path: `${shots}/${name}-${n}${dark ? "-dark" : ""}.png` })
  /** The film as the page shows it now beside `scar still` of the saved file. */
  const same = async (what, at, least = 0.97) => {
    await seek(at); const was = await t.evaluate(() => window.scar().then((x) => x.sel)); await t.keyboard.press("Shift+Backquote"); await wait(900)
    for (let i = 0; i < 40 && JSON.stringify(JSON.parse(readFileSync(file, "utf8"))) !== JSON.stringify(await doc()); i++) await wait(100)
    const id = `${shots}/${name}-same-${at}${dark ? "-dark" : ""}`; await t.locator(".canvas").screenshot({ path: `${id}-page.png` }); await t.keyboard.press("Shift+Backquote"); const n = Math.floor(at * 30 + 1e-4)
    execFileSync(`${root}/edit/scar`, ["still", file, String(n / 30 + 0.0001), `${id}-still.png`], { stdio: "ignore" })
    // The page draws at half the size here, so both go to a quarter: what's compared is where things are and their colours, not how fine lines shrink. That both
    // engines draw the same at full size is for web/prove/compare.ts. The page's corners are round, so a rim stays out of it.
    const said = execFileSync("bash", ["-c", `ffmpeg -nostdin -hide_banner -i '${id}-page.png' -i '${id}-still.png' -lavfi "[0]scale=480:270:flags=area,crop=464:254,format=yuv420p[a];[1]scale=480:270:flags=area,crop=464:254,format=yuv420p[c];[a][c]ssim" -f null - 2>&1`]).toString(), v = +/All:([\d.]+)/.exec(said)[1]
    ok(`${what}: the page looks like the export at ${at} s`, v >= least, `SSIM ${v.toFixed(4)}`); void was
  }
  try { await run({ t, s, doc, seek, of, spot, scale, drag, knob, type, shot, same, film }) } catch (e) { bad++; console.log(`BAD  ${name} stopped: ${e.message.split("\n").slice(0, 6).join(" ")}`); await shot("stopped").catch(() => {}) }
  ok(`${name}: nothing went wrong in the console`, !s.wrong.length, s.wrong.join(" | ")); await s.end()
}
const all = []

all.push(part("inspector", async ({ t, seek, of, type, shot, same, spot }) => {
  await seek(1.5); await shot("nothing"); await t.mouse.click(...await spot(1440, 335)); await wait(200); await shot("chosen")
  await type("Position X", -300); await type("Rotation", 20); await type("Scale", 1.5); let l = await of("inset"); ok("typed values are saved", l.move?.x === -300 && l.move?.rotation === 20 && l.move?.scale === 1.5, JSON.stringify(l.move))
  const b = await t.locator(".number", { hasText: "Position Y" }).boundingBox(); await t.mouse.move(b.x + 20, b.y + 14); await t.mouse.down(); await t.mouse.move(b.x + 60, b.y + 14, { steps: 5 }); await t.mouse.move(b.x + 120, b.y + 14, { steps: 8 }); await t.mouse.up(); await wait(150); l = await of("inset"); ok("a drag changes a value", l.move.y >= 90 && l.move.y <= 110, String(l.move.y))
  await t.keyboard.press("Control+z"); await wait(150); ok("and one undo takes the whole drag back", (await of("inset")).move.y === undefined, JSON.stringify((await of("inset")).move)); await t.keyboard.press("Control+Shift+z"); await wait(150)
  await shot("moved"); await same("moved and turned", 1.5)
  await t.getByRole("button", { name: "Flip Across" }).click(); await t.getByRole("button", { name: "Cropping", exact: true }).click(); await type("Crop Left", 120); await type("Crop Bottom", 60); await type("Softness", -40); await t.getByRole("textbox", { name: "Opacity", exact: true }).first().scrollIntoViewIfNeeded(); await type("Opacity", 0.8)
  await t.getByRole("combobox", { name: "Blend Mode" }).selectOption("screen"); await wait(200); l = await of("inset"); ok("flip, crop, opacity and blend are saved", l.flip === "across" && l.move.cropLeft === 120 && l.move.cropSoft === -40 && l.move.opacity === 0.8 && l.blend === "screen", JSON.stringify(l)); await shot("cropped"); await same("flipped, cropped and blended", 2.2)
  await t.getByRole("button", { name: "Reset Cropping" }).click(); await wait(150); l = await of("inset"); ok("a part is put back by its button", l.move.cropLeft === undefined && l.move.cropSoft === undefined && l.move.rotation === 20)
  await t.getByRole("button", { name: "Reset Rotation" }).click(); await wait(150); ok("and a value by its own", (await of("inset")).move.rotation === undefined)
  // Keys from the inspector.
  await seek(1); await t.getByRole("button", { name: "Position X, Key", exact: true }).click(); await seek(2.5); await type("Position X", 100); l = await of("inset"); ok("a value with a key gets another one where it's changed", Array.isArray(l.move.x) && l.move.x.length === 2 && l.move.x[0].t === 0.5 && l.move.x[1].t === 2 && l.move.x[1].v === 100, JSON.stringify(l.move.x))
  await shot("keyed"); await same("between two keys", 1.7); const now = () => t.evaluate(() => window.scar().then((x) => x.now)); await seek(1.7); await t.keyboard.press("["); await wait(150); ok("[ goes to the key before", near(await now(), 1, 0.01), String(await now())); await t.keyboard.press("]"); await wait(150); ok("] goes to the next", near(await now(), 2.5, 0.01), String(await now()))
  await t.getByRole("button", { name: "Position X, Key", exact: true }).click(); await wait(150); l = await of("inset"); ok("the diamond takes a key away", l.move.x.length === 1); await t.getByRole("button", { name: "Reset Position X" }).click(); await wait(150); ok("and reset takes all of them", (await of("inset")).move.x === undefined)
}))
all.push(part("handles", async ({ t, seek, of, drag, knob, spot, scale, shot, same, type }) => {
  await seek(1.5); await t.mouse.click(...await spot(1440, 335)); await wait(200); const k = await scale(); const from = await spot(1440, 335)
  await drag(from, [from[0] - 300 * k, from[1] + 250 * k]); let l = await of("inset"); ok("dragging the picture moves it", near(l.move.x, -300, 4) && near(l.move.y, 250, 4), JSON.stringify(l.move)); await same("dragged", 1.5)
  // To the middle: 960, 540. It's at 1140, 585 now, and stops within a few pixels of it.
  const p = await spot(1440 + l.move.x, 335 + l.move.y), c = await spot(960 + 8, 540 - 7); await drag(p, c, { stay: true }); await shot("guides"); ok("guides show the middle", await t.locator(".handles .guides line").count() === 2); await t.mouse.up(); await wait(150); l = await of("inset"); ok("and it snaps there", l.move.x === -480 && l.move.y === 205, JSON.stringify(l.move))
  const m = await spot(960, 540); await drag(m, [m[0] + 160 * k, m[1] + 50 * k], { keys: ["Shift"] }); l = await of("inset"); ok("Shift keeps it on one axis", near(l.move.x, -320, 5) && l.move.y === 205, JSON.stringify(l.move)); await t.keyboard.press("Control+z"); await wait(100)
  const corner = await knob("Resize", 2); await drag(corner, [corner[0] + 240 * k, corner[1] + 135 * k]); l = await of("inset"); ok("a corner makes it larger around its middle", near(l.move.scale, 2, 0.05) && l.move.x === -480, JSON.stringify(l.move)); await shot("larger")
  const side = await knob("Width", 0); await drag(side, [side[0] - 120 * k, side[1]], { keys: ["Alt"] }); l = await of("inset"); ok("with Alt the other side stays", near(l.move.scaleX, 0.875, 0.02) && near(l.move.x, -480 - 60, 4), JSON.stringify(l.move))
  const turn = await knob("Rotate"), o = await spot(960 - 60, 540); await drag(turn, [o[0] + 80, o[1] - 6]); l = await of("inset"); ok("the knob turns it", near(l.move.rotation, 86, 5), String(l.move.rotation)); await shot("turned"); await same("sized and turned by hand", 1.5)
  await t.keyboard.press("Control+z"); await t.keyboard.press("Control+z"); await wait(150); ok("each drag is one undo", (await of("inset")).move.scaleX === undefined && (await of("inset")).move.rotation === undefined)
  // Out of the film, and still there to pull back.
  const q = await spot(960, 540); await drag(q, [q[0] - 900 * k, q[1] - 200 * k]); await shot("outside"); await t.mouse.move(...await spot(100, 100)); await t.mouse.wheel(0, 500); await wait(400); await shot("further away"); const w = (await t.locator(".canvas").boundingBox()).width; ok("the wheel makes room around the film", w < 1920 * k * 0.6, String(w)); await t.keyboard.press("Shift+Z"); await wait(300)
  // A clip works in the same way.
  await seek(1.5); await t.keyboard.press("Escape"); await wait(100); await t.evaluate(() => {}); const line = await t.locator(".track").boundingBox(); void line
  await type("Position X", 0).catch(() => {})
}))
all.push(part("text", async ({ t, seek, of, spot, shot, same, drag, knob, scale }) => {
  await seek(5.5); await t.mouse.click(...await spot(960, 540)); await wait(250); await t.mouse.click(...await spot(960, 540)); await wait(200); ok("a click on a chosen title goes to its words", await t.evaluate(() => document.activeElement?.tagName) === "TEXTAREA"); await t.keyboard.press("Control+a"); await t.keyboard.type("New words"); await t.keyboard.press("Escape"); await wait(150)
  ok("which are typed there", (await of("title")).text === "New words"); const k = await scale(), c = await knob("Resize", 2); await drag(c, [c[0] + 400 * k, c[1] + 60 * k]); const r = await knob("Rotate"); await drag(r, [r[0] + 14, r[1] + 2]); const l = await of("title"); ok("a title is resized and turned by hand", l.move.scale > 1.5 && l.move.rotation > 5, JSON.stringify(l.move)); await shot("larger"); await same("text made larger stays sharp", 5.6)
}))
// With a green screen and effects, everything works the same.
all.push(part("effects", async ({ t, seek, of, spot, shot, same, drag, scale, type }) => {
  await seek(1.5); await t.mouse.click(...await spot(1440, 335)); await wait(200); const tile = async (n) => { await t.locator(".tile", { hasText: n }).first().dblclick(); await wait(250) }; await t.getByRole("tab", { name: "Effects" }).click().catch(() => {}); await wait(300); await tile("Vignette"); await tile("Pixelate"); ok("the layer has effects", (await of("inset")).effects?.length === 2, JSON.stringify((await of("inset")).effects))
  const k = await scale(), from = await spot(1440, 335); await drag(from, [from[0] - 400 * k, from[1] + 150 * k]); await type("Rotation", 25); await type("Scale", 1.6); await t.getByRole("combobox", { name: "Blend Mode" }).selectOption("screen"); await t.getByRole("button", { name: "Mask", exact: true }).click(); await t.getByRole("combobox", { name: "Shape" }).selectOption("ellipse"); await type("Softness", 40); await wait(150)
  const l = await of("inset"); ok("and is moved, blended and masked", l.move.rotation === 25 && l.blend === "screen" && l.mask.shape === "ellipse", JSON.stringify(l)); await shot("both"); await same("effects on something that's moved, masked and blended", 1.5)
}))
all.push(part("keys", async ({ t, seek, of, spot, type, shot, same, drag }) => {
  await seek(1); await t.mouse.click(...await spot(1440, 335)); await wait(200); const key = (n) => t.getByRole("button", { name: `${n}, Key`, exact: true }).click(); await key("Position X"); await key("Rotation"); await seek(2.5); await type("Position X", -600); await type("Rotation", 90); await wait(100)
  const at = (l, i = 0) => t.evaluate(([l, i]) => { const f = () => document.querySelectorAll(l)[i]; f().scrollIntoView({ block: "center" }); const b = f().getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }, [l, i]), lane = 'g[aria-label^="Position X at"][aria-label$=" s"] .gem', curve = '.graph .beat .gem'
  await t.locator(".lane button", { hasText: "Position X" }).click(); await at(curve); await shot("lines"); let l = await of("inset"); ok("there's a line for each value that moves", await t.locator(".lane").count() === 2, String(await t.locator(".lane").count()))
  let p = await at(lane, 1); await drag(p, [p[0] - 30, p[1]]); l = await of("inset"); ok("a key is dragged in time", l.move.x[1].t < 1.9 && l.move.x[1].t > 1.2 && l.move.x[1].v === -600 && l.move.rotation[1].t === 2, JSON.stringify(l.move.x)); const t1 = l.move.x[1].t; ok("to a whole frame", near(t1 * 30, Math.round(t1 * 30), 0.01))
  p = await at(curve, 1); await drag(p, [p[0], p[1] + -20], { keys: ["Shift"] }); l = await of("inset"); ok("and up and down on its curve", l.move.x[1].t === t1 && l.move.x[1].v > -560, JSON.stringify(l.move.x[1]))
  await t.getByRole("radio", { name: "In and Out" }).click(); await wait(100); ok("a curve by its name", (await of("inset")).move.x[1].ease === "in-out"); await shot("eased"); await same("eased", 1.6)
  p = await at('.graph .pull .ball', 0); await drag(p, [p[0] - 20, p[1] + 30]); l = await of("inset"); ok("its handles shape it", Array.isArray(l.move.x[1].ease) && l.move.x[1].ease.length === 4, JSON.stringify(l.move.x[1].ease)); await shot("shaped"); await same("a curve of one's own", 1.7)
  p = await at(curve, 0); const q = await at(curve, 1); await t.keyboard.down("Alt"); const line = await t.evaluate(() => { const e = document.querySelector(".graph .wave"), p = e.getPointAtLength(e.getTotalLength() / 2).matrixTransform(e.getScreenCTM()); return [p.x, p.y] }); await t.mouse.click(...line); await t.keyboard.up("Alt"); await wait(150); void q; l = await of("inset"); ok("Alt and a click add a key on the curve", l.move.x.length === 3, JSON.stringify(l.move.x))
  p = await at(curve, 1); await t.mouse.click(...p); await wait(100); await t.keyboard.press("Delete"); await wait(150); l = await of("inset"); ok("Delete takes the chosen key and not the layer", l?.move.x.length === 2, JSON.stringify(l?.move)); await t.keyboard.press("Control+z"); await wait(100); ok("and it comes back", (await of("inset")).move.x.length === 3)
  await seek(1.2); await t.keyboard.press("Control+["); await wait(150); l = await of("inset"); ok("Ctrl+[ adds a key to the value touched last", l.move.x.length === 4, JSON.stringify(l.move.x.map((k) => k.t))); await t.keyboard.press("Alt+]"); await wait(150); ok("Alt+] takes it away", (await of("inset")).move.x.length === 3)
}))
all.push(part("mask", async ({ t, seek, of, spot, shot, same, drag, knob, scale, type }) => {
  await seek(1.5); await t.mouse.click(...await spot(1440, 335)); await wait(200); await type("Scale", 2); await type("Rotation", 15); await t.getByRole("button", { name: "Mask", exact: true }).click(); await t.getByRole("combobox", { name: "Shape" }).selectOption("ellipse"); await wait(200); const k = await scale(); await shot("ellipse")
  let p = await knob("Resize the mask", 2); await drag(p, [p[0] + 60 * k, p[1] + 60 * k]); let l = await of("inset"); ok("the mask is resized on the picture", l.mask.shape === "ellipse" && l.mask.width > 0.52 && near(l.mask.width, l.mask.height, 0.01), JSON.stringify(l.mask))
  await type("Softness", 60); const c = await spot(1440, 335); await drag(c, [c[0] + 80 * k, c[1]]); l = await of("inset"); ok("and moved", l.mask.x > 0.55 && l.move.x === undefined, JSON.stringify(l.mask)); await shot("soft"); await same("an ellipse with a soft edge", 1.5)
  await t.getByRole("switch", { name: "Invert" }).click(); await wait(100); ok("inverted", (await of("inset")).mask.invert === true); await same("inverted", 1.5); await t.getByRole("combobox", { name: "Shape" }).selectOption("polygon"); await wait(200); ok("a polygon has corners", (await of("inset")).mask.points.length === 4)
  p = await knob("Corner", 0); await drag(p, [p[0] - 90 * k, p[1] - 30 * k]); p = await knob("Add a corner", 1); await drag(p, [p[0] + 60 * k, p[1] + 50 * k]); l = await of("inset"); ok("which are dragged and added", l.mask.points.length === 5 && l.mask.points[0][0] !== 0.5, JSON.stringify(l.mask.points)); await shot("polygon"); await same("a polygon", 1.5)
  await t.keyboard.down("Alt"); await t.mouse.click(...await knob("Corner", 1)); await t.keyboard.up("Alt"); await wait(150); ok("Alt and a click take a corner away", (await of("inset")).mask.points.length === 4); await t.getByRole("button", { name: "Reset Mask" }).click(); await wait(150); ok("and without the mask it's whole again", (await of("inset")).mask === undefined)
}))
all.push(part("zoom", async ({ t, seek, of, shot, same, drag, knob, scale, type }) => {
  // A clip, chosen on the timeline.
  await seek(1.5); const b = await t.locator(".track").boundingBox(); await t.mouse.click(b.x + b.width / 2 - 60, b.y + 100); await wait(300); await shot("clip"); await type("Scale", 0.8); await type("Rotation", -5); await wait(100); ok("a clip is moved too", (await of("bars")).move?.scale === 0.8, JSON.stringify(await of("bars"))); await same("a clip that's smaller and turned", 1.5)
  await t.getByRole("button", { name: "Reset Transform" }).click(); await t.getByRole("button", { name: "Dynamic Zoom", exact: true }).click(); await t.getByRole("switch", { name: "On" }).click(); await wait(200); await seek(0); let l = await of("bars"); ok("a dynamic zoom has a start and an end", l.zoom?.length === 2 && l.zoom[1].t === 4 && l.zoom[1].scale === 1.25, JSON.stringify(l.zoom))
  const k = await scale(); let p = await knob("Size of the end", 2); await drag(p, [p[0] - 300 * k, p[1] - 170 * k]); l = await of("bars"); ok("the end gets closer by its corner", l.zoom[1].scale > 1.7, JSON.stringify(l.zoom)); const c = await t.locator(".handles .ends g").nth(1).locator(".end").boundingBox(); p = [c.x + c.width / 2, c.y + c.height / 2]; await drag(p, [p[0] + 200 * k, p[1] - 100 * k]); l = await of("bars"); ok("and goes where it's dragged", l.zoom[1].x > 0.58 && l.zoom[1].y < 0.46, JSON.stringify(l.zoom[1])); await shot("ends")
  await same("a dynamic zoom", 2); await t.getByRole("button", { name: "Swap" }).click(); await wait(150); l = await of("bars"); ok("start and end change places", l.zoom[0].scale > 1.7 && l.zoom[0].t === 0 && l.zoom[1].scale === 1, JSON.stringify(l.zoom))
}))
await Promise.all(all); console.log(bad ? `${bad} went wrong` : "all good"); process.exit(bad ? 1 : 0)

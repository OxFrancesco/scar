// node try-effects.mjs CLIPS SHOTS [PART...]: tries effects, transitions, the green screen and titles in the real page with the mouse and the keys, and compares the
// page's picture with `scar still` for every one of them. CLIPS is what web/prove/films/effects.sh made. PART is some of effects, more, key, transitions,
// transitions2, titles, titles2, hands, alone and speed. Left out, all but speed run side by side: that one wants the computer to itself. Needs a page built with --dev.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { studio } from "./pages.mjs"
const root = resolve(new URL("../../..", import.meta.url).pathname), SCAR = `${root}/edit/scar`, [, , clips, shots, ...parts] = process.argv, PARTS = ["effects", "more", "key", "transitions", "transitions2", "titles", "titles2", "hands", "alone"]
if (parts.length !== 1) {
  mkdirSync(shots, { recursive: true }); let bad = 0
  await Promise.all((parts.length ? parts : PARTS).map(async (p, i) => { await new Promise((r) => setTimeout(r, i * 700)); await new Promise((done) => { let said = ""; const x = spawn(process.execPath, [new URL(import.meta.url).pathname, clips, shots, p]); x.stdout.on("data", (d) => { said += d }); x.stderr.on("data", (d) => { said += d }); x.on("exit", (c) => { bad += c ? 1 : 0; console.log(`== ${p}\n${said.trim()}`); done() }) }) }))
  console.log(bad ? `${bad} parts went wrong` : "everything in the page works and looks like the render"); process.exit(bad ? 1 : 0)
}
const part = parts[0], dir = `${tmpdir()}/try-effects-${process.pid}`; mkdirSync(dir, { recursive: true }); process.on("exit", () => rmSync(dir, { recursive: true, force: true })); for (const f of ["a.mp4", "b.mp4", "green.mp4"]) cpSync(`${clips}/${f}`, `${dir}/${f}`)
const film = `${dir}/film.json`, start = { size: [1280, 720], fps: 30, clips: [{ id: "one", src: "b.mp4", in: 1, out: 6 }, { id: "two", src: "a.mp4", in: 0, out: 5 }, { id: "three", src: "b.mp4", in: 6, out: 9 }] }
if (part === "key") start.layers = [{ id: "person", type: "video", src: "green.mp4", start: 0, end: 4 }]
writeFileSync(film, JSON.stringify(start))
let bad = 0, own; const ok = (what, good, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more ? `: ${more}` : ""}`) }
/** The page in a browser by itself, handed out like any web site: nobody runs `scar edit`, and the browser makes the export. */
const alone = async () => {
  const port = 4800 + process.pid % 900; own = spawn("bun", [`${root}/web/app/serve.ts`, String(port)], { stdio: "ignore" }); execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-i", `${dir}/b.mp4`, "-t", "3", "-c", "copy", `${dir}/trip.mp4`]); await new Promise((r) => setTimeout(r, 900))
  const { createRequire } = await import("node:module"), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core"), b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }), t = await b.newPage({ viewport: { width: 1600, height: 1200 }, acceptDownloads: true }), wrong = []
  t.on("pageerror", (e) => wrong.push(e.message)); await t.addInitScript(() => { delete window.showOpenFilePicker; delete Window.prototype.showOpenFilePicker; delete window.showSaveFilePicker; delete Window.prototype.showSaveFilePicker })
  await t.goto(`http://localhost:${port}/`); const [f] = await Promise.all([t.waitForEvent("filechooser"), t.getByRole("button", { name: "Open project", exact: true }).first().click()]); await f.setFiles(`${dir}/trip.mp4`); await t.getByRole("button", { name: /^play$/i }).waitFor({ timeout: 20000 }); await t.waitForTimeout(1500)
  return { t, wrong, end: async () => { await b.close(); own.kill() } }
}
const s = part === "alone" ? await alone() : await studio(film, part === "speed" ? { width: 2400, height: 1400 } : {}), { t } = s, doc = () => JSON.parse(readFileSync(film, "utf8")), sleep = (ms) => t.waitForTimeout(ms), shot = (n) => t.screenshot({ path: `${shots}/${n}.png` })
const until = async (f, ms = 6000) => { for (let i = 0; i < ms / 40; i++) { if (await f()) return true; await sleep(40) } return false }
/** The pixels the worker drew, as they are. */
const page = async () => Buffer.from((await t.evaluate(() => { const c = document.querySelector("canvas.film"), o = document.createElement("canvas"); o.width = c.width; o.height = c.height; o.getContext("2d").drawImage(c, 0, 0); return o.toDataURL("image/png") })).split(",")[1], "base64")
const still = async () => { let last = ""; await until(async () => { const x = (await page()).toString("base64"), same = x === last; last = x; if (!same) await sleep(160); return same }); return Buffer.from(last, "base64") }
const alike = (a, b) => +/All:([\d.]+)/.exec(spawnSync("ffmpeg", ["-nostdin", "-hide_banner", "-i", a, "-i", b, "-lavfi", "[0]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+area,format=yuv420p[a];[1]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+area,format=yuv420p[b];[a][b]ssim", "-f", "null", "-"], { encoding: "utf8" }).stderr)?.[1]
const saved = async (test) => ok("it's saved", await until(() => test(doc())), "")
/** What the page shows now beside what the engine draws from the saved file at `at`. */
const compare = async (name, at, least, before) => {
  const file = `${shots}/${part}-${name.toLowerCase().replace(/\W+/g, "-")}`; let png = await still(); writeFileSync(`${file}.png`, png); const w = png.readUInt32BE(16)
  execFileSync(SCAR, ["still", film, String(at + 0.0001), `${file}-render.png`, "--scale", String(w / 1280)], { stdio: "pipe" }); let a = alike(`${file}.png`, `${file}-render.png`)
  // Many of these run at once, and then a picture may still be on its way.
  for (let i = 0; i < 4 && a < least; i++) { await sleep(900); png = await still(); writeFileSync(`${file}.png`, png); a = alike(`${file}.png`, `${file}-render.png`) }
  const b = before ? alike(`${file}.png`, before) : 0
  ok(`${name} looks like the render`, a >= least, `SSIM ${a.toFixed(4)}${before ? `, and ${b.toFixed(3)} beside the picture without it` : ""}`); if (before) ok(`${name} does something`, b < 0.9995)
}
/** A picture to compare others with, once the page shows the same as the engine does. */
const settled = async (file, at) => { execFileSync(SCAR, ["still", film, String(at + 0.0001), `${file}-render.png`, "--scale", String((await page()).readUInt32BE(16) / 1280)], { stdio: "pipe" }); await until(async () => { writeFileSync(file, await still()); return alike(file, `${file}-render.png`) > 0.985 }, 12000) }
const tile = (name) => t.locator(".tile").filter({ has: t.locator(`span:text-is("${name}")`) }), tab = (name) => t.locator(".tabs button", { hasText: name }).click(), now = () => t.evaluate(() => window.scar()).then((x) => x.now), seek = (x) => t.evaluate((x) => window.scar({ seek: x }), x)
const undo = async () => { await t.keyboard.press("Control+z") }, chosen = (id) => doc().clips.find((c) => c.id === id) ?? doc().layers?.find((c) => c.id === id)
/** Nothing is chosen, and the timeline is as close as it usually is: it moves away to show both ends of a chosen clip. */
const release = async () => { const b = t.getByRole("button", { name: "Done", exact: true }); if (await b.isVisible()) await b.click(); await sleep(450) }
/** Where a clip or a layer is on the screen's timeline: V1 has the clips, and V2 the first layers. */
const spot = async (sec, lane) => { const s = await t.evaluate(() => window.scar({ tracks: true })), r = s.rows.find((r) => r.id === (lane === "layer" ? "V2" : "V1")); return { x: s.x + (sec - s.left) * s.pps, y: r.y + r.h * 0.4 } }
const drag = async (name, to, look) => { await tile(name).scrollIntoViewIfNeeded(); await sleep(150); const b = await tile(name).locator("canvas").boundingBox(); await t.mouse.move(b.x + 40, b.y + 30); await t.mouse.down(); await t.mouse.move(b.x + 60, b.y + 50, { steps: 3 }); await t.mouse.move(to.x, to.y, { steps: 8 }); if (look) await look(); await t.mouse.up() }
try {
  if (part === "effects" || part === "more") {
    await tab("Effects"); await seek(2); const none = `${shots}/${part}-none.png`; await settled(none, 2)
    const all = [["Blur", "blur"], ["Sharpen", "sharpen"], ["Glow", "glow"], ["Vignette", "vignette"], ["Film grain", "grain"], ["Chromatic aberration", "chromatic-aberration"], ["Pixelate", "pixelate"], ["Mirror", "mirror"], ["Posterize", "posterize"], ["Edge glow", "edge-glow"], ["Light leak", "light-leak"], ["Lens distortion", "lens-distortion"]]
    for (const [name, type] of part === "effects" ? all.slice(0, 6) : all.slice(6)) {
      await tile(name).scrollIntoViewIfNeeded(); await tile(name).dblclick(); if (!await until(() => doc().clips[0].effects?.[0]?.type === type)) { ok(`${name} is put on the clip at the playhead`, false, JSON.stringify(doc().clips[0])); continue }
      await compare(name, 2, type === "posterize" || type === "edge-glow" || type === "grain" ? 0.95 : 0.975, none); await t.getByRole("button", { name: `Remove ${name}` }).click(); await until(() => !doc().clips[0].effects)
    }
    ok("without them the clip looks as it did", await until(async () => { writeFileSync(`${none}2.png`, await still()); return alike(none, `${none}2.png`) > 0.9999 }))
  }
  if (part === "key") {
    await tab("Effects"); await seek(1); const none = `${shots}/key-none.png`; await settled(none, 1); const at = await spot(1, "layer"); await t.mouse.click(at.x + 30, at.y); await sleep(300); await seek(1)
    await tile("Green screen").scrollIntoViewIfNeeded(); await tile("Green screen").dblclick(); await until(() => chosen("person").key); const c = chosen("person").key.color; ok("it finds the screen's colour by itself", /^#[0-4]\w[89ab]\w[2-5]\w$/.test(c), c)
    await compare("Green Screen", 1, 0.985, none); await shot("key-page")
    // Another colour, picked from the middle of the screen in the picture as it was filmed.
    await t.getByRole("button", { name: "Pick from viewer" }).click(); ok("while picking, the picture is as it was filmed", await until(async () => { writeFileSync(`${shots}/key-bare.png`, await still()); return alike(none, `${shots}/key-bare.png`) > 0.999 }))
    const p = await t.locator(".picture").boundingBox(); await t.mouse.move(p.x + p.width * 0.2, p.y + p.height * 0.3, { steps: 4 }); await sleep(400); await shot("key-picking"); await t.mouse.down(); await t.mouse.up(); ok("a click on the picture picks its colour", await until(() => chosen("person").key.color !== c), chosen("person").key.color); await compare("Picked", 1, 0.985)
    const slide = async (name, by) => { const b = await t.getByRole("slider", { name, exact: true }).boundingBox(), v = +(await t.getByRole("slider", { name, exact: true }).inputValue()), r = await t.getByRole("slider", { name, exact: true }).evaluate((e) => [+e.min, +e.max]), x = b.x + 7 + (b.width - 14) * (v - r[0]) / (r[1] - r[0]); await t.mouse.move(x, b.y + b.height / 2); await t.mouse.down(); await t.mouse.move(x + by, b.y + b.height / 2, { steps: 6 }); await t.mouse.up() }
    await slide("Shrink", 24); await slide("Feather", 30); ok("edges are drawn in and softened", await until(() => chosen("person").key.shrink > 0 && chosen("person").key.feather > 0), JSON.stringify(chosen("person").key)); await compare("Clean Edges", 1, 0.98)
    await t.getByRole("switch", { name: "Show mask" }).click(); await until(() => chosen("person").key.view === "mask"); await compare("Mask", 1, 0.98); await t.getByRole("switch", { name: "Show mask" }).click()
    await t.getByRole("switch", { name: "Enable green screen" }).click(); await until(() => chosen("person").key.on === false); ok("switched off, the screen is back", await until(async () => { writeFileSync(`${shots}/key-off.png`, await still()); return alike(none, `${shots}/key-off.png`) > 0.9999 }))
    await t.keyboard.press("Control+z"); ok("one undo switches it on again", await until(() => chosen("person").key.on === undefined))
  }
  if (part === "transitions" || part === "transitions2") {
    await tab("Effects"); const names = await t.locator(".part").filter({ hasText: "Transitions" }).locator(".tile span").allInnerTexts(); ok("all 20 are there", names.length === 20); await seek(4.7)
    for (const name of part === "transitions" ? names.slice(0, 10) : names.slice(10)) {
      await tile(name).scrollIntoViewIfNeeded(); const was = JSON.stringify(doc().clips[1].transition); await tile(name).dblclick(); await until(() => JSON.stringify(doc().clips[1].transition) !== was); const at = 4 + 0.4; await seek(at); await compare(name, at, name === "Film burn" || name === "Zoom blur" || name === "Cross zoom" ? 0.93 : 0.96)
    }
    if (part === "transitions") {
      await t.getByRole("combobox", { name: "Type" }).selectOption("wipe"); await until(() => doc().clips[1].transition.type === "wipe"); await t.getByRole("combobox", { name: "Direction" }).selectOption("from-bottom-right"); await t.getByRole("combobox", { name: "Ease" }).selectOption("linear"); const b = await t.getByRole("slider", { name: "Duration" }).boundingBox(); await t.mouse.click(b.x + b.width * 0.5, b.y + b.height / 2)
      ok("length, direction and easing are set", await until(() => { const x = doc().clips[1].transition; return x.direction === "from-bottom-right" && x.ease === "linear" && x.duration > 1.5 }), JSON.stringify(doc().clips[1].transition)); const long = doc().clips[1].transition.duration, at = Math.floor((5 - long * 0.6) * 30) / 30; await seek(at); await compare("Wipe from a Corner", at, 0.97); await shot("transitions-page")
      await t.getByRole("button", { name: "Remove transition" }).click(); await until(() => !doc().clips[1].transition); await t.locator(".pages button", { hasText: "Edit" }).focus(); await seek(9.8); await t.keyboard.press("Control+t"); ok("Ctrl+T puts the last one on the nearest cut, a second long", await until(() => { const x = doc().clips.find((c) => c.transition)?.transition; return x?.type === "wipe" && x.duration === 1 }), JSON.stringify(doc().clips.map((c) => c.transition ?? null)))
    }
  }
  if (part === "titles" || part === "titles2") {
    await tab("Titles"); await until(async () => await t.locator(".tile.on").count() >= 8, 15000); if (part === "titles") await shot("titles-page"); const names = await t.locator(".tile span").allInnerTexts(); ok("there are at least twelve", names.length >= 12, String(names.length))
    for (const name of part === "titles" ? names.slice(0, 8) : names.slice(8)) {
      await seek(2); await tile(name).scrollIntoViewIfNeeded(); await tile(name).dblclick(); if (!await until(() => doc().layers?.length === 1)) { ok(`${name} is put in`, false, (await t.locator(".notice").allInnerTexts()).join()); continue }
      const at = name === "Credits" ? 7 : name === "Typewriter" ? 5 : 4; for (const m of [2.3, at]) { await sleep(350); await seek(m); await compare(m === at ? name : `${name} coming in`, m, 0.985) }
      const l = () => doc().layers[0], field = t.locator(".inspect textarea, .inspect .field-in input:not([list])").first(); await field.fill("Changed & <tried>"); await field.blur(); ok(`${name}: its words change`, await until(() => /Changed/.test(l().text ?? l().html.replace(/<[^>]*>/g, "")) || /data-text="Changed &amp; &lt;tried&gt;"/.test(l().html ?? "") || /data-text="Changed &amp; <tried>"/.test(l().html ?? "")))
      const c = t.locator(".inspect .well").first(); await c.evaluate((e) => { e.value = "#33ddaa"; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")) }); ok(`${name}: its colour changes`, await until(() => /#33ddaa/.test(JSON.stringify(l())))); await compare(`${name} changed`, at, 0.985)
      await t.locator(".pages button", { hasText: "Edit" }).focus(); for (let i = 0; i < 4 && doc().layers?.length; i++) { await undo(); await sleep(250) } if (!await until(() => !doc().layers?.length)) ok(`${name} goes with undo`, false)
    }
    if (part === "titles") {
      // An installed font by its name, on the computer.
      const font = execFileSync("fc-list", [":scalable=true", "family"], { encoding: "utf8" }).split("\n").map((x) => x.split(",")[0].trim()).find((x) => /serif|mono/i.test(x) && !/emoji|inter/i.test(x))
      for (const name of ["Name and role", "Title"]) {
        await seek(2); await tile(name).dblclick(); await until(() => doc().layers?.length); await t.locator('.inspect input[list]').fill(font); await t.keyboard.press("Enter"); ok(`${name} takes ${font}`, await until(() => doc().layers[0].font === font)); await seek(4); await compare(`${name} in ${font}`, 4, 0.985)
        await t.locator('.inspect input[list]').fill("No Such Font"); await t.keyboard.press("Enter"); ok("a font that isn't there is refused, and the old one stays", await until(async () => /No Such Font/.test((await t.locator(".notice").allInnerTexts()).join())) && doc().layers[0].font === font && await t.locator('.inspect input[list]').inputValue() === font); await t.locator(".notice").getByRole("button", { name: "Close" }).click(); await t.locator(".pages button", { hasText: "Edit" }).focus(); await undo(); await sleep(200); await undo(); await until(() => !doc().layers?.length)
      }
    }
  }
  if (part === "alone") {
    // It has words nobody wrote down yet when it has sound, and then the text stands where the tabs are. This one is silent.
    const text = async () => JSON.parse((await t.evaluate(() => window.scar())).text); await tab("Effects"); await seek(1); await tile("Vignette").dblclick(); await tile("Pixelate").dblclick(); ok("effects go on the clip", await until(async () => (await text()).clips[0].effects?.length === 2)); await tab("Titles"); await tile("Big title").dblclick(); ok("and a title over it", await until(async () => (await text()).layers?.length === 1, 15000)); await sleep(800); await seek(2); await sleep(800)
    writeFileSync(`${shots}/alone.png`, await still()); await shot("alone-page"); writeFileSync(`${dir}/alone.json`, JSON.stringify(await text(), (k, v) => k === "layers" ? v.map((l) => ({ ...l, font: `${root}/web/app/dist/inter.ttf` })) : v)); execFileSync(SCAR, ["still", `${dir}/alone.json`, "2.0001", `${shots}/alone-render.png`, "--scale", String(readFileSync(`${shots}/alone.png`).readUInt32BE(16) / 1920)], { stdio: "pipe" }); let like = 0; await until(async () => { writeFileSync(`${shots}/alone.png`, await still()); like = alike(`${shots}/alone.png`, `${shots}/alone-render.png`); return like > 0.97 }, 12000); ok("it looks like the render", like > 0.97, `SSIM ${like.toFixed(4)}`)
    await t.getByRole("button", { name: "Export", exact: true }).click(); await sleep(500); const small = t.getByRole("radio", { name: "720p" }); if (await small.count()) await small.click(); await t.getByRole("button", { name: "Export", exact: true }).last().click(); await t.getByRole("button", { name: "Save", exact: true }).waitFor({ timeout: 80000 }); const [d] = await Promise.all([t.waitForEvent("download"), t.getByRole("button", { name: "Save", exact: true }).click()]); await d.saveAs(`${shots}/alone.mp4`)
    const w = readFileSync(`${shots}/alone.png`).readUInt32BE(16); execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-ss", "2", "-i", `${shots}/alone.mp4`, "-frames:v", "1", "-vf", `scale=${w}:-2:in_color_matrix=bt709`, `${shots}/alone-export.png`]); const same = alike(`${shots}/alone.png`, `${shots}/alone-export.png`); ok("the browser's own export has the effects and the title", same > 0.93, `SSIM ${same.toFixed(4)}`)
  }
  if (part === "speed") {
    // What a hand turns: how long the page's own thread is busy with one step, in Full HD, with the picture as large as the film.
    const fast = async (name, get) => { const all = await get(), v = all.sort((a, b) => a - b); ok(`${name}: the page is free again within 8 ms`, v[Math.floor(v.length * 0.95)] < 8, `${v[v.length >> 1].toFixed(1)} ms usually, ${v[Math.floor(v.length * 0.95)].toFixed(1)} ms at most in 95 of 100, ${v.at(-1).toFixed(1)} ms once`) }
    const turn = (label) => t.getByRole("slider", { name: label, exact: true }).first().evaluate(async (e) => { const o = []; for (let i = 0; i < 40; i++) { e.value = String(+e.min + (+e.max - +e.min) * (0.2 + 0.6 * (i % 20) / 20)); const a = performance.now(); e.dispatchEvent(new Event("input", { bubbles: true })); o.push(performance.now() - a); await new Promise((r) => setTimeout(r, 16)) } e.dispatchEvent(new Event("change")); return o })
    await tab("Effects"); await seek(2); for (const [name, label] of [["Blur", "Radius"], ["Glow", "Strength"], ["Vignette", "Amount"]]) { await tile(name).dblclick(); await until(() => doc().clips[0].effects?.at(-1)); await fast(`${name}'s ${label.toLowerCase()}`, () => turn(label)); await t.getByRole("button", { name: `Remove ${name}` }).click(); await until(() => !doc().clips[0].effects) }
    await tile("Green screen").scrollIntoViewIfNeeded(); await tile("Green screen").dblclick(); await fast("The green screen's reach", () => turn("Tolerance")); await tab("Titles"); await tile("Name and role").dblclick(); await until(() => doc().layers?.length)
    await fast("A title's words", () => t.locator(".inspect .field-in input").first().evaluate(async (e) => { const o = []; for (let i = 0; i < 40; i++) { e.value = "Ada Moreau".slice(0, 1 + i % 10); const a = performance.now(); e.dispatchEvent(new Event("input", { bubbles: true })); o.push(performance.now() - a); await new Promise((r) => setTimeout(r, 16)) } e.blur(); return o })); await fast("A title's size", () => turn("Size"))
  }
  if (part === "hands") {
    await tab("Effects"); await seek(2); await until(async () => await t.locator(".tile.on").count() >= 8, 15000); await shot("hands-light")
    const c0 = tile("Blur").locator("canvas"), look = () => c0.evaluate((c) => c.toDataURL()); const rest = await look(); await c0.hover(); ok("a sample moves under the pointer", await until(async () => await look() !== rest, 8000)); await t.mouse.move(800, 20)
    await t.getByRole("searchbox").fill("neon"); ok("the search finds by other words too", (await t.locator(".tile:visible span").allInnerTexts()).join() === "Edge glow"); await t.getByRole("searchbox").fill("zzz"); ok("and says when there's nothing", await t.getByText("Nothing matches.").isVisible()); await t.getByRole("searchbox").fill(""); await t.getByRole("searchbox").blur()
    // Dragged onto a clip that isn't chosen, then a cut, then a layer.
    await drag("Vignette", await spot(4), async () => { ok("the clip it would go to is outlined", await t.locator(".drop").isVisible()); await shot("hands-drag") }); ok("dragged onto a clip", await until(() => chosen("one").effects?.[0]?.type === "vignette"))
    await drag("Blur", await spot(4)); await drag("Posterize", await spot(4)); ok("more go after it", await until(() => chosen("one").effects?.map((e) => e.type).join() === "vignette,blur,posterize"), chosen("one").effects?.map((e) => e.type).join())
    await shot("hands-three"); const g = await t.getByRole("button", { name: "Move Posterize", exact: true }).boundingBox(), to = await t.getByRole("button", { name: "Move Vignette", exact: true }).boundingBox(); await t.mouse.move(g.x + 12, g.y + 12); await t.mouse.down(); await t.mouse.move(g.x + 12, (g.y + to.y) / 2, { steps: 6 }); await shot("hands-order"); await t.mouse.move(g.x + 12, to.y - 4, { steps: 6 }); await t.mouse.up()
    ok("dragged to another place in the list", await until(() => chosen("one").effects.map((e) => e.type).join() === "posterize,vignette,blur"), chosen("one").effects.map((e) => e.type).join()); await compare("Three in a Row", 2, 0.95)
    const past = (await t.evaluate(() => window.scar())).past, b = await t.getByRole("slider", { name: "Amount", exact: true }).boundingBox(); await t.mouse.move(b.x + b.width * 0.6, b.y + 8); await t.mouse.down(); await t.mouse.move(b.x + b.width * 0.95, b.y + 8, { steps: 12 }); await t.mouse.up(); await until(() => chosen("one").effects[1].amount > 0.8); ok("one drag of a slider is one change", (await t.evaluate(() => window.scar())).past === past + 1, String(chosen("one").effects[1].amount))
    await t.getByRole("button", { name: "Reset Vignette" }).click(); ok("reset puts its settings back", await until(() => chosen("one").effects[1].amount === undefined)); await t.getByRole("switch", { name: "Enable Vignette" }).click(); ok("switched off", await until(() => chosen("one").effects[1].on === false)); await compare("One Switched Off", 2, 0.95)
    await release(); await drag("Slide", await spot(4.9), () => shot("hands-cut")); ok("a transition dragged onto a cut", await until(() => chosen("two").transition?.type === "slide" && chosen("two").transition.duration === 1), JSON.stringify(chosen("two").transition)); await undo()
    await until(() => !chosen("two").transition); await seek(2); await release(); await drag("Adjustment clip", await spot(1)); ok("an adjustment clip dragged onto the timeline", await until(() => doc().layers?.[0]?.type === "adjustment"), JSON.stringify(doc().layers)); await release(); await seek(2); await sleep(200); await drag("Pixelate", await spot(3, "layer")); ok("and an effect onto it", await until(() => doc().layers[0].effects[0]?.type === "pixelate")); await seek(2); await compare("Adjustment Clip", 2, 0.95)
    await t.keyboard.press("Escape"); await tile("Glow").scrollIntoViewIfNeeded(); await sleep(200); const before = JSON.stringify(doc()), f = await tile("Glow").locator("canvas").boundingBox(); await t.mouse.move(f.x + 20, f.y + 20); await t.mouse.down(); const w = await spot(4); await t.mouse.move(w.x, w.y, { steps: 5 }); await t.keyboard.press("Escape"); await t.mouse.up(); await sleep(400); ok("Escape lets go of it without a change", JSON.stringify(doc()) === before && await t.locator(".carried").count() === 0)
    await t.emulateMedia({ colorScheme: "dark" }); await sleep(400); await shot("hands-dark"); await tab("Titles"); await until(async () => await t.locator(".tile.on").count() >= 8, 15000); await shot("titles-dark")
  }
} catch (e) { ok("it goes to the end", false, e.stack?.split("\n").slice(0, 4).join(" ")); await shot(`${part}-stopped`).catch(() => {}) }
ok("no errors in the page", s.wrong.length === 0, s.wrong.join(" | ")); await s.end(); process.exit(bad ? 1 : 0)

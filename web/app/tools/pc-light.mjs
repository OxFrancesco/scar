// node pc-light.mjs DIST [SHOTS]: proves the smaller copies that `scar edit` shows large videos from. DIST is built with --dev. In the real page: the copy is made,
// a jump shows the same picture from it that the video has, the video itself follows at rest, turned and uneven videos and HDR come out right, a broken copy
// or none leaves everything working, also one that goes while it's shown, an export reads the video, nothing stays behind when the editor ends halfway, and
// odd names lead nowhere else. ONLY=plain,gone runs some of the parts, so several can run at once: plain turned uneven little export broken room halfway hdr
// gone cut names.
import { execFileSync, spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
const root = realpathSync(new URL("../../..", import.meta.url)), { chromium } = createRequire(`${root}/web/prove/`)("playwright-core"), scar = `${root}/edit/scar`, dist = realpathSync(process.argv[2])
const work = realpathSync(mkdtempSync(`${tmpdir()}/scar-light-`)), dir = `${work}/films`, cache = `${work}/cache`, copies = `${cache}/scar/light`, shots = process.argv[3] ?? work; mkdirSync(dir); mkdirSync(shots, { recursive: true })
const env = { ...process.env, XDG_CACHE_HOME: cache }, wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0
const only = process.env.ONLY?.split(","), part = (name) => !only || only.includes(name)
const ok = (what, good, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }
const ff = (...a) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a]), X = ["-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20", "-g", "250"], TAGS = "-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv".split(" ")
// Bars of black and white under the picture tell its number, so a neighbour can't pass for it.
const bars = Array.from({ length: 8 }, (_, i) => `drawbox=x=iw*${i}/8:y=ih*3/4:w=iw/8:h=ih/4:color=white:t=fill:enable='mod(floor(n/${2 ** i}),2)'`).join(",")
ff("-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=30:d=5", "-vf", bars, ...X, ...TAGS, `${dir}/plain.mp4`)
if (part("turned")) ff("-display_rotation", "90", "-i", `${dir}/plain.mp4`, "-c", "copy", `${dir}/turned.mp4`)
if (part("uneven")) ff("-f", "lavfi", "-i", "testsrc2=s=2560x1440:r=30:d=5", "-vf", `${bars},setpts='PTS+0.008*sin(N)/TB'`, "-fps_mode", "passthrough", "-enc_time_base", "1:90000", "-video_track_timescale", "90000", ...X, ...TAGS, `${dir}/uneven.mp4`)
if (part("little")) ff("-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=3", ...X, ...TAGS, `${dir}/little.mp4`)
const film = (name, size = [1920, 1080]) => { const f = `${dir}/${name}.json`; writeFileSync(f, JSON.stringify({ size, fps: 30, clips: [{ id: "a", src: `${name}.mp4`, in: 0.2, out: name === "little" ? 2.8 : 4.6 }] })); return f }
// Notes every picture that goes to the graphics chip: how large it was and its moment.
const spy = `{ const G = WebGL2RenderingContext.prototype, up = G.texImage2D; let seen = []; G.texImage2D = function (...a) { const f = a.at(-1); if (f instanceof VideoFrame) seen.push({ w: Math.max(f.displayWidth, f.displayHeight), at: f.timestamp }); return up.apply(this, a) }; self.addEventListener("message", (e) => { if (e.data === "seen") { e.stopImmediatePropagation(); self.postMessage({ seen }); seen = [] } }) }\n`
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
const open = async (file, cwd = work) => {
  const p = spawn(scar, ["edit", file, "--no-open", "--app", dist], { env, cwd, stdio: ["ignore", "pipe", "ignore"] }), url = await new Promise((r) => p.stdout.once("data", (d) => r(String(d).trim())))
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), t = await c.newPage(), wrong = []; t.on("pageerror", (e) => wrong.push(e.message))
  await t.route("**/stage.js", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: spy + await a.text() }) })
  await t.addInitScript(() => { const W = window.Worker; window.all = []; window.Worker = class extends W { constructor(...a) { super(...a); if (/stage/.test(String(a[0]))) window.all.push(this) } } })
  await t.goto(url); await t.getByRole("button", { name: /^play$/i }).waitFor({ timeout: 20000 })
  const seen = () => t.evaluate(() => new Promise((r) => { const w = window.all.at(-1), on = (e) => { if (!e.data?.seen) return; w.removeEventListener("message", on); r(e.data.seen) }; w.addEventListener("message", on); w.postMessage("seen") }))
  const jump = async (x, ms) => { await seen(); await t.evaluate((x) => { window.scar({ seek: x }) }, x); await wait(ms); return seen() }
  return { p, t, wrong, seen, jump, end: async () => { await c.close(); p.kill("SIGINT"); await new Promise((r) => p.exitCode !== null ? r() : p.once("exit", r)) } }
}
const made = () => existsSync(copies) ? readdirSync(copies).filter((f) => f.endsWith(".mp4") && !f.startsWith(".")) : []
/** Opens a film until its copy is there. */
const copyOf = async (f) => { const n = made().length, s = await open(f), got = await until(() => made().length > n || n > 0); await s.end(); return got }
const until = async (f, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(150) } return false }
/** How far two pictures of the stage are apart, on average, and the bars that tell the number. */
const pixels = (file) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-vf", "scale=160:90,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "-"])
const apart = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length }
try {
  for (const name of ["plain", "turned", "uneven"].filter(part)) {
    const s = await open(film(name)), before = made().length, came = await until(() => made().length > before)
    // The moment it opened at is shown from the copy once, and then from the video again.
    let had = []; await until(async () => { had.push(...await s.seen()); const k = had.findIndex((q) => q.w === 1920); return k >= 0 && had.slice(k).some((q) => q.w > 1920) }, 15000); await wait(300)
    ok(`${name}: a copy is made`, came, made().map((f) => `${(statSync(`${copies}/${f}`).size / 1e6).toFixed(1)} MB`).join(", "))
    let same = 0, first = 0, sharp = 0; const said = []
    for (const x of [0.4, 2.9, 1.37, 3.71, 2.03]) { const v = await s.jump(x, 2500); if (v[0]?.w === 1920) first++; if (v.length > 1 && v.at(-1).w > 1920) sharp++; if (v.length > 1 && v.every((q) => q.at === v[0].at)) same++; said.push(v.map((q) => `${q.w}@${q.at}`).join(">")) }
    ok(`${name}: the copy comes first, the video itself at rest, and both have the same moment`, first === 5 && sharp === 5 && same === 5, first + sharp + same === 15 ? "" : said.join(" "))
    // The copy's picture, taken in the moment before the video's own comes in, against that one.
    // On a busy computer the screenshot can come too late for the copy. Then another moment has to do.
    const a = `${shots}/light-${name}-copy.png`, b = `${shots}/light-${name}-video.png`; let early = []
    for (const x of [1.1, 2.6, 0.7, 3.3, 1.8]) { await s.seen(); await s.t.evaluate((x) => { window.scar({ seek: x }) }, x); await wait(200); await s.t.locator(".stage .picture").screenshot({ path: a }); early = await s.seen(); await wait(2500); if (early.length && early.every((q) => q.w === 1920)) break }
    await s.t.locator(".stage .picture").screenshot({ path: b })
    const d = apart(pixels(a), pixels(b)); ok(`${name}: they look the same`, d < 4 && early.every((q) => q.w === 1920), `${d.toFixed(2)} of 255 apart`)
    await s.seen(); await s.t.getByRole("button", { name: /^play$/i }).click(); await wait(1500); await s.t.getByRole("button", { name: /^(pause|stop)$/i }).click(); const v = await s.seen(); ok(`${name}: playing reads the copy alone`, v.length > 2 && v.slice(0, -1).every((q) => q.w === 1920), `${v.length} pictures`)
    ok(`${name}: no errors in the page`, !s.wrong.length, s.wrong.join(" ")); await s.end()
  }
  if (part("little")) { const n = made().length, s = await open(film("little")); await wait(3000); const v = await s.jump(1, 1200); ok("a small video gets none and is shown itself", made().length === n && v.length > 0 && v.every((q) => q.w === 1280)); await s.end() }
  // An export has to be the same with and without a copy.
  if (part("export")) { const f = film("plain", [3840, 2160]), sum = (o, e) => { execFileSync(scar, ["render", f, o, "--no-cache", "--threads", "4", "--encoders", "1", "--jobs", "2"], { env: { ...env, ...e }, stdio: "ignore" }); return execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", o, "-map", "0:v", "-f", "md5", "-"], { encoding: "utf8" }) }
    ok("an export reads the video", (await copyOf(film("plain", [3840, 2160]))) && sum(`${work}/a.mp4`, {}) === sum(`${work}/b.mp4`, { XDG_CACHE_HOME: `${work}/none` })) }
  // A broken copy: it stays unused, and the video is shown.
  if (part("broken")) { await copyOf(film("plain")); for (const f of made()) writeFileSync(`${copies}/${f}`, readFileSync(`${copies}/${f}`).subarray(0, 5000)); const s = await open(`${dir}/plain.json`); await wait(3000); const v = await s.jump(2, 2500); ok("a broken copy leaves the video", v.length > 0 && v.every((q) => q.w === 3840) && !s.wrong.length, s.wrong.join(" ")); await s.end() }
  // No room for one.
  if (part("room")) { film("plain"); rmSync(copies, { recursive: true, force: true }); env.SCAR_LIGHT_SIZE = "10"; const s = await open(`${dir}/plain.json`); await wait(3000); const v = await s.jump(2, 2500); ok("no room for a copy leaves the video", made().length === 0 && v.length > 0 && v.every((q) => q.w === 3840)); await s.end(); delete env.SCAR_LIGHT_SIZE }
  // Making room: those in use stay, also when the folder is reached through a link, and so does everything with another name.
  if (part("room")) { const real = `${work}/real/light`, link = `${work}/link`, id = (k) => `${String(k).repeat(32)}-1.mp4`; mkdirSync(real, { recursive: true }); symlinkSync(`${work}/real`, link); for (const k of [1, 2]) { writeFileSync(`${real}/${id(k)}`, Buffer.alloc(40e6)); utimesSync(`${real}/${id(k)}`, k, k) } writeFileSync(`${real}/holiday.mp4`, "mine")
    execFileSync("bash", [`${root}/tools/light.sh`, `${dir}/plain.mp4`, `${link}/light/${id(3)}`, `${real}/${id(1)}`], { env: { ...env, SCAR_LIGHT_SIZE: "120" } }); ok("making room keeps what's in use", readdirSync(real).filter((f) => f !== ".lock").sort().join() === [id(1), id(3), "holiday.mp4"].join(), readdirSync(real).join(" ")) }
  // Ended while a copy is being made.
  if (part("halfway")) { rmSync(copies, { recursive: true, force: true }); ff("-stream_loop", "20", "-i", `${dir}/plain.mp4`, "-c", "copy", `${dir}/long.mp4`); const s = await open(film("long")), began = await until(() => existsSync(copies) && readdirSync(copies).some((f) => f.startsWith(".part")), 15000); await s.end(); await wait(700)
    const left = readdirSync(copies).filter((f) => f !== ".lock"); let on = ""; try { on = execFileSync("pgrep", ["-f", copies], { encoding: "utf8" }).trim() } catch { /* none */ } ok("nothing stays behind when the editor ends halfway", began && !left.length && !on, `${left.join(" ")} ${on}`) }
  // HDR: the copy has to look like what the native engine makes of it.
  if (part("hdr")) { ff("-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=30:d=2", "-vf", "zscale=tin=bt709:min=bt709:pin=bt709:rin=tv:t=smpte2084:m=bt2020nc:p=bt2020:r=tv:npl=100,format=yuv420p10le", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-colorspace", "bt2020nc", "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-color_range", "tv", `${dir}/hdr.mp4`)
    writeFileSync(`${dir}/hdr.json`, JSON.stringify({ size: [1920, 1080], fps: 30, clips: [{ id: "a", src: "hdr.mp4", in: 0, out: 2 }] })); execFileSync("bash", [`${root}/tools/light.sh`, `${dir}/hdr.mp4`, `${work}/${"0".repeat(32)}-1.mp4`]); execFileSync(scar, ["still", `${dir}/hdr.json`, "1", `${work}/n.png`])
    ff("-ss", "1", "-i", `${work}/${"0".repeat(32)}-1.mp4`, "-frames:v", "1", `${work}/c.png`); const px = (f) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", f, "-vf", "scale=160:90,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "-"]), d = apart(px(`${work}/n.png`), px(`${work}/c.png`)); ok("HDR looks like the export", d < 5, `${d.toFixed(2)} of 255 apart`) }
  // The copy goes while it's shown, as when somebody empties the folder. Sixty seconds of it are more than the page keeps of a file.
  if (part("gone")) { ff("-stream_loop", "11", "-i", `${dir}/plain.mp4`, "-c", "copy", `${dir}/minute.mp4`); const f = film("minute"); writeFileSync(f, readFileSync(f, "utf8").replace("4.6", "59"))
    const s = await open(f); await until(() => made().length > 0, 60000); await wait(4000); const a = await s.jump(5, 2500); rmSync(copies, { recursive: true }); const b = await s.jump(41, 4000), c = await s.jump(43, 2500)
    ok("a copy that goes away gives way to the video", a[0]?.w === 1920 && b.length > 0 && b.at(-1).w === 3840 && c.length > 0 && c.every((q) => q.w === 3840), [a, b, c].map((v) => v.map((q) => `${q.w}@${q.at}`).join(">")).join(" | ")); await s.end()
    const t = await open(f); await until(() => made().length > 0, 60000); await wait(4000); await t.jump(2, 1500); rmSync(copies, { recursive: true }); await t.t.evaluate(() => { window.scar({ seek: 30 }) }); await t.t.getByRole("button", { name: /^play$/i }).click(); await wait(9000); const v = await t.seen(); await t.t.getByRole("button", { name: /^(pause|stop)$/i }).click()
    ok("also when it's played", v.filter((q) => q.w === 3840).length > 5 && !t.wrong.length, `${v.length} pictures ${t.wrong.join(" ")}`); await t.end() }
  // A video that starts in the middle of a group: ffmpeg leaves out what it can't decode, so its copy would tell other moments.
  if (part("cut")) { ff("-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=30:d=4", ...X.slice(0, -1), "30", ...TAGS, `${dir}/whole.mp4`); ff("-i", `${dir}/whole.mp4`, "-c", "copy", "-bsf:v", "noise=drop='lt(n,25)'", `${dir}/cut.mp4`); const f = film("cut"); writeFileSync(f, readFileSync(f, "utf8").replace("4.6", "3"))
    const s = await open(f); await until(() => made().length > 0, 15000); await wait(3000); let good = 0; for (const x of [0.7, 1.9, 1.2]) { const v = await s.jump(x, 2500); if (v.length && v.every((q) => q.at === v[0].at)) good++ } ok("a video cut without care keeps its moments", good === 3); await s.end() }
  // A line break in a folder's name once split it into two names. Then the copy went somewhere else, and videos there made room for it.
  if (part("names")) { const at = `${work}/odd`, here = `${at}/a\nVideos`; mkdirSync(here, { recursive: true }); mkdirSync(`${at}/Videos`); writeFileSync(`${at}/a`, "x"); for (const k of [1, 2, 3]) copyFileSync(`${dir}/plain.mp4`, `${at}/Videos/${k}.mp4`); copyFileSync(`${dir}/plain.mp4`, `${here}/x.mp4`)
    writeFileSync(`${at}/f.json`, JSON.stringify({ size: [1920, 1080], fps: 30, clips: [{ id: "a", src: "a\nVideos/x.mp4", in: 0, out: 3 }] })); env.SCAR_LIGHT_SIZE = "70"; const n = made().length, s = await open(`${at}/f.json`, at), came = await until(() => made().length > n, 20000); await wait(1000); await s.end(); delete env.SCAR_LIGHT_SIZE
    ok("a line break in a name leads nowhere else", came && readdirSync(`${at}/Videos`).sort().join() === "1.mp4,2.mp4,3.mp4", readdirSync(`${at}/Videos`).join(" ")) }
} finally { await browser.close(); rmSync(work, { recursive: true, force: true }) }
console.log(bad ? `${bad} went wrong` : "the smaller copies hold"); process.exit(bad ? 1 : 0)

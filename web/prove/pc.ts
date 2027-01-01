// pc.ts DIR: proves `scar edit`. It serves this folder's proof page as the app. First everybody who shouldn't get anything, then a page that opens a
// timeline, reads footage in parts, saves, meets somebody else's change, finds a file by its content and exports with the native engine.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { run, scar } from "./serve"
import { chromium } from "playwright-core"

const from = process.argv[2]!, root = realpathSync(mkdtempSync(join(tmpdir(), "scar-pc-"))), dir = `${root}/project`, app = `${root}/app`, home = `${root}/home`
let bad = 0
const ok = (what: string, good: boolean, more = "") => { if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more ? `: ${more}` : ""}`) }
for (const d of [dir, app, `${home}/Videos/trip`]) mkdirSync(d, { recursive: true })
for (const f of ["said.mp4", "said.json"]) cpSync(`${from}/${f}`, `${dir}/${f}`)
cpSync(`${from}/a.mp4`, `${home}/Videos/trip/holiday.mp4`)
writeFileSync(`${root}/secret.txt`, "nobody's business"); writeFileSync(`${dir}/diary.txt`, "nobody's business"); symlinkSync(`${root}/secret.txt`, `${app}/leak.txt`)
writeFileSync(`${dir}/film.json`, JSON.stringify({ size: [640, 360], fps: 30, clips: [{ id: "talk", src: "said.mp4", in: 0, out: 6 }], layers: [{ id: "said", type: "captions", src: "said.json", of: "said.mp4" }] }))
writeFileSync(`${dir}/notes.json`, '{"not": "a timeline"}')
const built = await Bun.build({ entrypoints: [`${import.meta.dir}/pcpage.ts`], target: "browser" })
if (!built.success) throw new AggregateError(built.logs, "the page doesn't build")
writeFileSync(`${app}/page.js`, await built.outputs[0]!.text()); cpSync(process.env.CORE ?? `${import.meta.dir}/../build/core.wasm`, `${app}/core.wasm`)
writeFileSync(`${app}/index.html`, "<!doctype html><meta charset=utf-8><title>Scar proof</title><canvas></canvas><script type=module src=/page.js></script>")

const env = { ...process.env, HOME: home, XDG_STATE_HOME: `${home}/state`, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? `${process.env.HOME}/.cache` }
const p = Bun.spawn([scar, "edit", dir, "--no-open", "--app", app], { env, stdout: "pipe", stderr: "inherit" })
const first = await p.stdout.getReader().read(), url = new TextDecoder().decode(first.value).trim(), port = +new URL(url).port, key = url.split("#key=")[1]!
const host = `127.0.0.1:${port}`
/** A request with exactly these headers, which browsers and fetch wouldn't send. */
const raw = (path: string, headers: Record<string, string> = {}, method = "GET", body = "") => new Promise<{ status: number; text: string; headers: Record<string, string | string[] | undefined> }>((done, fail) => {
  const r = request({ host: "127.0.0.1", port, path, method, headers: { host, ...(body ? { "content-length": String(Buffer.byteLength(body)) } : {}), ...headers } }, (a) => { const b: Array<Buffer> = []; a.on("data", (x) => b.push(x)); a.on("end", () => done({ status: a.statusCode!, text: Buffer.concat(b).toString("latin1"), headers: a.headers })) })
  r.on("error", fail); r.end(body)
})
const mine = { "x-scar-key": key }
try {
  // ---- who stays out
  ok("the address holds a key of 130 bits behind the #", /^[a-z2-7]{26}$/.test(key))
  const listening = run(["ss", "-Hltn", `sport = :${port}`]).out
  ok("only this computer can reach it", listening.includes(`127.0.0.1:${port}`) && !/0\.0\.0\.0:|\*:|\[::\]/.test(listening.split(/\s+/)[3] ?? ""), listening.split(/\s+/)[3])
  const no = async (what: string, r: Promise<{ status: number; text: string; headers: Record<string, unknown> }>, status = 403) => { const a = await r; ok(what, a.status === status && !a.text.includes("nobody's business") && !a.text.includes("said.mp4"), String(a.status)) }
  await no("no key, no answer", raw("/api/projects"))
  await no("nor with a wrong one", raw("/api/projects", { "x-scar-key": key.slice(0, 25) + (key[25] === "a" ? "b" : "a") }))
  await no("nor with the key in the address", raw(`/api/projects?key=${key}`))
  await no("a web site that points its name here gets nothing", raw("/api/projects", { ...mine, host: `evil.example:${port}` }))
  await no("not even the page", raw("/", { host: `evil.example:${port}` }))
  await no("another origin gets nothing", raw("/api/projects", { ...mine, origin: "https://evil.example" }))
  await no("nor another port of this computer", raw("/api/projects", { ...mine, origin: "http://127.0.0.1:1" }))
  await no("nor a page in between", raw("/api/projects", { ...mine, "sec-fetch-site": "cross-site" }))
  const pre = await raw("/api/projects", { origin: "https://evil.example", "access-control-request-method": "PUT", "access-control-request-headers": "x-scar-key" }, "OPTIONS")
  ok("nobody is told they may ask from elsewhere", pre.status === 403 && !Object.keys(pre.headers).some((h) => h.startsWith("access-control")))
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/leak.txt", "/.git/config", "/nothing.js"]) await no(`${path} isn't there`, raw(path), 404)
  await no("names of timelines are only names", raw("/api/projects/..%2F..%2Fsecret.json", mine), 422)
  await no("a file the timeline doesn't name isn't given", raw("/api/find", mine, "POST", JSON.stringify({ project: "film.json", name: "diary.txt" })), 404)
  await no("nor one by its path", raw("/api/find", mine, "POST", JSON.stringify({ project: "film.json", name: `${root}/secret.txt` })), 404)
  await no("nor a number nobody was given", raw("/api/bytes/99", mine), 404)
  const film = JSON.parse((await raw("/api/projects/film.json", mine)).text) as { mark: string; text: string }
  for (const src of ["diary.txt", `${root}/secret.txt`, "../secret.txt"]) {
    const v = JSON.parse(film.text); v.layers[0].src = src
    await no(`a page can't write ${src.replace(root, "")} into a timeline to read it then`, raw("/api/projects/film.json", { ...mine, "if-match": film.mark }, "PUT", JSON.stringify(v)), 422)
    const w = JSON.parse(film.text); w.layers.push({ type: "html", box: "full", html: `<img src="${src}">` })
    const b = JSON.parse(film.text); b.bins = [{ id: "master", files: { [src]: {} } }]
    await no("nor into the media pool", raw("/api/projects/film.json", { ...mine, "if-match": film.mark }, "PUT", JSON.stringify(b)), 422)
    await no("nor inside of HTML", raw("/api/projects/film.json", { ...mine, "if-match": film.mark }, "PUT", JSON.stringify(w)), 422)
  }
  for (const name of ["../out", "a/b", ".out", "-out", "a\nb"]) await no(`${JSON.stringify(name)} is no name for an export`, raw("/api/export", mine, "POST", JSON.stringify({ project: "film.json", name })), 422)
  for (const src of ["diary.txt", `${root}/secret.txt`, "../secret.txt"]) { const v = JSON.parse(film.text); v.layers[0].src = src; await no(`a timeline that's sent along can't name ${src.replace(root, "")}`, raw("/api/export", mine, "POST", JSON.stringify({ project: "film.json", text: JSON.stringify(v) })), 422) }
  for (const text of ["not JSON", "[]"]) await no(`${text} is no timeline to export`, raw("/api/export", mine, "POST", JSON.stringify({ project: "film.json", text })), 422)
  for (const how of [{ codec: "copy" }, { profile: "x --audio /etc/passwd" }, { crf: "1 2" , bitrate: 1 }, { width: 1e9, height: 2 }, { kind: "sh" }]) await no(`${JSON.stringify(how)} is no way to export`, raw("/api/export", mine, "POST", JSON.stringify({ project: "film.json", ...how })), 422)
  ok("the timeline is as it was", readFileSync(`${dir}/film.json`, "utf8") === film.text)
  const odd = await new Promise<string>((done) => { const s = connect(port, "127.0.0.1", () => s.write(`GET / HTTP/1.1\r\nHost: ${host}\r\nHost: evil.example\r\n\r\n`)); let t = ""; s.on("data", (d) => { t += d }); s.on("close", () => done(t)) })
  ok("two hosts in one request are none", odd.startsWith("HTTP/1.1 400"))
  const slow = Array.from({ length: 30 }, () => { const s = connect(port, "127.0.0.1"); s.on("error", () => {}); s.write("GET / HT"); return s }), t0 = performance.now(), quick = await raw("/", {})
  ok("slow callers hold nobody up", quick.status === 200 && performance.now() - t0 < 300, `${(performance.now() - t0).toFixed(0)} ms beside 30 of them`); for (const s of slow) s.destroy()
  const rules = String(quick.headers["content-security-policy"])
  ok("the page may load nothing from elsewhere", /default-src 'none'/.test(rules) && /frame-ancestors 'none'/.test(rules) && !/https?:/.test(rules) && quick.headers["referrer-policy"] === "no-referrer")

  // ---- the page
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }), tab = await browser.newPage()
  tab.on("pageerror", (e) => ok("no errors in the page", false, e.message)); tab.on("console", (m) => { if (m.type() === "error" && !/status of 4/.test(m.text())) ok("no errors in the page", false, m.text()) })
  await tab.goto(url); await tab.waitForFunction(() => "pc" in globalThis)
  ok("the key is gone from the address", tab.url() === `http://${host}/`)
  await tab.reload(); await tab.waitForFunction(() => "pc" in globalThis)
  const seen = await tab.evaluate(async () => { const l = await pc.line.projects(); return { l, o: await pc.open("film.json") } })
  ok("it lists the timelines and nothing else", seen.l.projects.map((x) => x.name).join() === "film.json", seen.l.projects.map((x) => x.name).join())
  ok("it opens one with its footage, transcript and font", seen.o.ok && seen.o.words === 78, `${seen.o.words} words, ${seen.o.errors}`)
  const whole = readFileSync(`${dir}/said.mp4`), part = await tab.evaluate(() => pc.part("said.mp4", 1000, 2999))
  ok("footage comes in parts", part.status === 206 && part.range === `bytes 1000-2999/${whole.length}` && part.sum === Bun.hash.crc32(whole.subarray(1000, 3000)))
  const end = await tab.evaluate(() => pc.part("said.mp4", -500)), all = await tab.evaluate(() => pc.part("said.mp4"))
  ok("its end and all of it too", end.sum === Bun.hash.crc32(whole.subarray(-500)) && all.sum === Bun.hash.crc32(whole))

  await tab.evaluate(() => pc.edit((s) => [s.strike("said.mp4", [[4, 6]])]))
  ok("an edit is saved", JSON.parse(readFileSync(`${dir}/film.json`, "utf8")).clips[0].struck?.length === 1)
  // An agent changes the same file with the command.
  const heard = tab.evaluate(() => pc.next())
  run([scar, "strike", `${dir}/film.json`, "10-11"])
  const told = await Promise.race([heard, Bun.sleep(5000).then(() => "nothing")])
  ok("the page hears of a command's change", told === "Claude", String(told))
  await tab.evaluate(() => pc.undo())
  ok("and undoes only its own", JSON.parse(readFileSync(`${dir}/film.json`, "utf8")).clips[0].struck?.length === 1 && run([scar, "words", `${dir}/film.json`]).out.includes("[know the]") , run([scar, "words", `${dir}/film.json`]).out.split("\n")[1])
  const late = await tab.evaluate(async () => pc.line.save("film.json", "{}", "123"))
  ok("a page that missed a change can't write over it", "conflict" in late && late.conflict.text === readFileSync(`${dir}/film.json`, "utf8"))
  const wrong = await tab.evaluate(() => pc.wrong())
  ok("a mistake isn't saved, and is said", /speeed/.test(wrong), wrong)
  await tab.reload(); await tab.waitForFunction(() => "pc" in globalThis)
  const again = await tab.evaluate(async () => { await pc.open("film.json"); return pc.redo() })
  ok("undo and redo go on after closing the page", again && JSON.parse(readFileSync(`${dir}/film.json`, "utf8")).clips[0].struck.length === 2)

  // A file from the browser's own dialog, which tells no path.
  const chosen = readFileSync(`${home}/Videos/trip/holiday.mp4`).toString("base64"), found = await tab.evaluate((b) => pc.chosen(b, "holiday.mp4"), chosen)
  ok("a chosen file is found on the computer by its content", found.src.endsWith("/home/Videos/trip/holiday.mp4") && found.facts?.kind === "video", found.src)
  const added = await tab.evaluate((src) => pc.edit((s) => [s.add("clips", { id: "trip", src, in: 1, out: 2 }), s.footage(src, pc.known!)]), found.src)
  ok("and becomes a clip", added.ok && run([scar, "check", `${dir}/film.json`]).code === 0, added.errors)
  const none = await tab.evaluate(() => pc.chosen(btoa("not here"), "x.mp4").catch((e) => String(e)))
  ok("one that isn't there is said to be missing", none === undefined || none === null)

  // ---- words, with somebody's voice in VOICE. Takes whisper.cpp and one of its models, which are fetched the first time.
  if (process.env.VOICE) {
    run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30", "-i", process.env.VOICE, "-shortest", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", `${dir}/voice.mp4`])
    writeFileSync(`${dir}/voice.json`, JSON.stringify({ clips: [{ id: "v", src: "voice.mp4" }] }))
    const t0 = performance.now(), w = await tab.evaluate(async () => { await pc.open("voice.json"); return pc.writeDown("voice.mp4", "base.en") })
    ok("whisper writes down what's said", w.job.state === "done" && w.words > 30, `${JSON.stringify(w.job).slice(0, 120)}, ${w.parts} steps of progress, ${((performance.now() - t0) / 1000).toFixed(0)} s`)
    ok("and says who made it", /"madeBy": "whisper.cpp, base.en"/.test(readFileSync(`${dir}/voice.words.json`, "utf8")))
    console.log(run([scar, "words", `${dir}/voice.json`]).out)
    // Every second line goes. What whisper hears in the finished video has to be the words that are left.
    const lines = JSON.parse(run([scar, "words", `${dir}/voice.json`, "--json"]).out).lines as Array<{ first: number; last: number; text: string }>
    const cut = run([scar, "strike", `${dir}/voice.json`, ...lines.filter((_, i) => i % 2 === 1).map((l) => `${l.first}-${l.last}`), "um", "--pauses", "0.6"])
    console.log(cut.out, cut.err)
    run([scar, "render", `${dir}/voice.json`, `${dir}/voice-cut.mp4`]); run(["cp", `${dir}/voice-cut.mp4`, `${process.argv[3] ?? root}/`])
    run(["bash", `${import.meta.dir}/../../tools/whisper.sh`, `${dir}/voice-cut.mp4`, `${dir}/heard.json`, "base.en"])
    const plain = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, "").split(/\s+/).filter((x) => x && !["um", "uh"].includes(x))
    const heard = plain((JSON.parse(readFileSync(`${dir}/heard.json`, "utf8")) as Array<{ text: string }>).map((x) => x.text).join(" ")), want = plain((JSON.parse(run([scar, "words", `${dir}/voice.json`, "--each", "--json"]).out).words as Array<{ text: string; start: number | null }>).filter((x) => x.start !== null).map((x) => x.text).join(" "))
    ok("the cut video says exactly the words that are left", heard.join(" ") === want.join(" "), `\n     wanted ${want.join(" ")}\n     heard  ${heard.join(" ")}`)
    await tab.evaluate(() => pc.open("film.json"))
  }

  // ---- export
  const film2 = await tab.evaluate(() => pc.export())
  ok("the native engine exports it beside the timeline", film2.state === "done" && film2.file === "film.mp4", JSON.stringify(film2).slice(0, 160))
  const long = +run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${dir}/film.mp4`]).out
  const said = JSON.parse(run([scar, "check", `${dir}/film.json`, "--json"]).out).seconds
  ok("as long as the timeline", Math.abs(long - said) < 0.05, `${long} s`)
  ok("a second one gets a name of its own", (await tab.evaluate(() => pc.export())).file === "film-2.mp4")
  const disk = readFileSync(`${dir}/film.json`, "utf8"), older = await tab.evaluate(() => pc.older()), lasts = +run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${dir}/older.mp4`]).out
  ok("an export is the timeline as it was ordered, and the one on the disk stays", older.state === "done" && Math.abs(lasts - 2) < 0.05 && readFileSync(`${dir}/film.json`, "utf8") === disk, `${lasts} s`)
  ok("nothing of that is left beside it", !/\.scar-/.test(run(["ls", "-A", dir]).out))
  const stopped = await tab.evaluate(() => pc.stopped())
  // Whoever tidies up after a render needs a moment.
  for (let i = 0; i < 20 && /\.scar/.test(run(["ls", "-A", dir]).out); i++) await Bun.sleep(100)
  ok("a stopped one leaves nothing", stopped === "stopped" && !/webm|film-3|\.scar/.test(run(["ls", "-A", dir]).out), run(["ls", "-A", dir]).out.split("\n").join(" "))
  await tab.screenshot({ path: `${process.argv[3] ?? root}/pc.png` })
  await browser.close()

  // ---- the end
  const still = Bun.spawn([scar, "edit", `${dir}/film.json`, "--no-open", "--app", app], { env, stdout: "pipe", stderr: "ignore" }), line = new TextDecoder().decode((await still.stdout.getReader().read()).value)
  ok("a second editor gets a port and a key of its own", !line.includes(`:${port}/`) && !line.includes(key) && line.includes("?project=film.json"))
  still.kill("SIGINT"); ok("Ctrl-C ends it", (await still.exited) === 0)
} finally { p.kill("SIGTERM"); const code = await p.exited; ok("nothing goes on when it ends", code === 0 && !run(["pgrep", "-f", root]).out.trim().split("\n").some((x) => x && +x !== process.pid)); rmSync(root, { recursive: true, force: true }) }
console.log(bad ? `${bad} of these are wrong` : "the editor on the PC holds")
process.exit(bad ? 1 : 0)

// Opens the built page in a real Chromium and works it like a person: real files, touches, mouse and keys. Runs on the cloud machine, beside web/app/serve.ts.
import { createRequire } from "node:module"
const { chromium } = createRequire(new globalThis.URL("../../prove/", import.meta.url))("playwright-core")
export const SIZES = { wide: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, fold: { viewport: { width: 720, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }
export const FILES = `${process.env.HOME}/work/app/files`, OUT = `${process.env.HOME}/work/app/out`, URL = process.env.SCAR ?? "http://localhost:4710/"
/** `profile` keeps what the page saved from one run to the next, like a person's browser. `picker` leaves the browser's own file picker, which a test can't reach. */
export async function open(size, { theme = "light", profile, picker = false, o = {} } = {}) {
  const args = ["--no-sandbox", "--force-color-profile=srgb", "--autoplay-policy=user-gesture-required"], opts = { ...SIZES[size], colorScheme: theme, acceptDownloads: true, ...o }
  let b, c; if (profile) c = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args, ...opts }); else { b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args }); c = await b.newContext(opts) }
  const p = c.pages()[0] ?? await c.newPage(), errors = []; p.on("pageerror", (e) => errors.push(`page: ${e.stack ?? e}`)); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()} ${m.location().url}`) })
  if (!picker) await p.addInitScript(() => { delete window.showOpenFilePicker; delete Window.prototype.showOpenFilePicker; delete window.showSaveFilePicker; delete Window.prototype.showSaveFilePicker })
  await p.goto(URL); const cdp = await c.newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] })
  const choose = async (press, files) => { const [f] = await Promise.all([p.waitForEvent("filechooser", { timeout: 8000 }), press()]); await f.setFiles(files.map((n) => n.includes("/") ? n : `${FILES}/${n}`)) }
  const shot = (name) => p.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 72 }), button = (name) => p.getByRole("button", { name, exact: true })
  /** Files let go over the page by the browser itself, so they come with the handles a real drop has. */
  const drop = async (files) => { const data = { items: [], files: files.map((n) => `${FILES}/${n}`), dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await cdp.send("Input.dispatchDragEvent", { type, x: 300, y: 300, data }) }
  return { b, c, p, cdp, errors, touch, choose, shot, button, drop, done: async () => { await c.close(); await b?.close() } }
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Opens the pages in a real Chromium and works them with real touches and mouse events. Runs on the cloud machine.
import { chromium } from "playwright-core";
export const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, FOLD = { viewport: { width: 720, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, FONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
export const SIZES = { wide: DESK, fold: FOLD, phone: FONE };
export async function open(size, { theme = "light", q = "video=talk&agent=off", o = {}, before } = {}) {
  const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--force-color-profile=srgb"] });
  const c = await b.newContext({ ...SIZES[size], colorScheme: theme, ...o }), p = await c.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e))); p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (before) await p.addInitScript(before);
  await p.goto(`file://${process.cwd()}/pages/index.html?${q}`); await p.waitForTimeout(500);
  const cdp = await c.newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  return { b, c, p, cdp, errors, touch, done: async () => { if (errors.length) console.log(size, "ERRORS", errors.slice(0, 3)); await b.close(); } };
}

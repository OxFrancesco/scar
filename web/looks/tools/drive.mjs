// Opens the pages in a real Chromium and works them with real touches and mouse events. Runs on the cloud machine.
import { chromium } from "playwright-core";
export const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, FONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
export async function open(file, { phone = false, theme = "light", q = "at=edit&agent=off", o = {}, before } = {}) {
  const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--force-color-profile=srgb"] });
  const c = await b.newContext({ ...(phone ? FONE : DESK), colorScheme: theme, ...o }), p = await c.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e))); p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (before) await p.addInitScript(before);
  await p.goto(`file://${process.cwd()}/pages/${file}.html?${q}`); await p.waitForTimeout(500);
  const cdp = await c.newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  return { b, c, p, cdp, errors, touch, done: async () => { if (errors.length) console.log(file, "ERRORS", errors.slice(0, 3)); await b.close(); } };
}

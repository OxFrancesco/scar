// node bit.mjs SIZE 'js': opens the talk and runs a few lines, for looking into one thing.
import { open, wait } from "./drive.mjs"
const s = await open(process.argv[2]), { p } = s, press = (n) => s.button(n).first()[process.argv[2] === "wide" ? "click" : "tap"](), state = () => p.evaluate(() => window.scar?.()), files = (process.env.FILES_ ?? "Ridge walk.mp4,ridge.json").split(",")
await s.choose(() => press("Open a video"), files); await p.locator(".app").waitFor({ timeout: 20000 }).catch(() => {}); await wait(900)
try { await new (Object.getPrototypeOf(async function () {}).constructor)("s", "p", "press", "state", "wait", process.argv[3])(s, p, press, state, wait) } catch (e) { console.log(String(e).slice(0, 500)) }
await s.shot("bit"); console.log(s.errors.slice(0, 24).join("\n")); await s.done()

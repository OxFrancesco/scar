#!/usr/bin/env node
// prove.mjs URL [PICTURES_DIR]: uses everything on the page once in Chromium, on six kinds of screen, two at a time, and says what didn't work.
// ONLY=desk,phone picks screens.
//   ./build.sh && bunx wrangler dev --port 8799 & node prove.mjs http://127.0.0.1:8799/ /tmp/pictures
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const [, , address, dir = "../out/site/prove"] = process.argv; mkdirSync(dir, { recursive: true });
const SCREENS = { desk: { w: 1440, h: 900 }, phone: { w: 390, h: 844, touch: true, scale: 2 }, dark: { w: 1280, h: 800, dark: true }, calm: { w: 1440, h: 900, calm: true }, tablet: { w: 820, h: 1180 }, wide: { w: 2200, h: 1200 } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function browser({ w, h, touch = false, dark = false, calm = false, scale = 1 }) {
  const home = mkdtempSync(`${tmpdir()}/scar-prove-`), p = spawn("chromium", ["--headless=new", "--no-sandbox", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=0", `--user-data-dir=${home}`, `--window-size=${w},${h}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const port = await new Promise((done) => p.stderr.on("data", (d) => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) done(m[1]); }));
  let page; for (let i = 0; i < 50 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); if (!page) await wait(100); }
  const s = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { s.onopen = r; });
  let id = 0; const waiting = new Map(), errors = [];
  s.onmessage = ({ data }) => { const d = JSON.parse(data); waiting.get(d.id)?.(d.result);
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text);
    if (d.method === "Runtime.consoleAPICalled" && /error|warning/.test(d.params.type)) errors.push(d.params.args.map((a) => a.description ?? a.value).join(" ")); };
  const c = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); s.send(JSON.stringify({ id, method, params })); });
  await Promise.all([c("Page.enable"), c("Runtime.enable"), c("Log.enable"), c("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: touch }), c("Emulation.setTouchEmulationEnabled", { enabled: touch }),
    c("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: calm ? "reduce" : "no-preference" }] })]);
  const js = async (expression) => { const r = await c("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const hand = (what, x, y) => touch ? c("Input.dispatchTouchEvent", { type: { down: "touchStart", move: "touchMove", up: "touchEnd" }[what], touchPoints: what === "up" ? [] : [{ x, y }] })
    : c("Input.dispatchMouseEvent", { type: { down: "mousePressed", move: "mouseMoved", up: "mouseReleased" }[what], x, y, button: "left", buttons: what === "up" ? 0 : 1, clickCount: 1 });
  return { c, js, errors, async drag(from, to, halfway) { await hand("down", ...from); for (let i = 1; i <= 10; i++) { await hand("move", from[0] + (to[0] - from[0]) * i / 10, from[1] + (to[1] - from[1]) * i / 10); await wait(12); } await halfway?.(); await hand("up", ...to); },
    shot: async (f) => writeFileSync(f, Buffer.from((await c("Page.captureScreenshot")).data, "base64")), async close() { p.kill(); await new Promise((r) => p.once("exit", r)); rmSync(home, { recursive: true, force: true }); } };
}

async function use(kind) {
  const b = await browser(SCREENS[kind]);
  try { return await through(kind, SCREENS[kind], b); } catch (e) { console.log(`${kind}: ${e.message}`); return 1; } finally { await b.close(); }
}

async function through(kind, k, b) {
  const { js } = b, bad = []; let n = 0;
  const is = (what, ok) => { if (!ok) bad.push(what); }, shot = (name) => b.shot(`${dir}/${kind}-${++n}-${name}.png`);
  const at = async (q, block = "center") => { await js(`document.querySelector(${JSON.stringify(q)}).scrollIntoView({ block: "${block}", behavior: "instant" })`); await wait(600); };
  const film = () => js(`document.querySelector(".made .on a").textContent`), said = () => js(`document.querySelector("[data-said]").textContent`), click = (q) => js(`document.querySelector(${JSON.stringify(q)}).click()`);
  await b.c("Page.navigate", { url: address }); for (let i = 0; i < 200 && !(await js(`!!document.querySelector("html.cuts .films .on")`)); i++) await wait(50);
  await wait(700); is("the cutting starts", await js(`document.documentElement.classList.contains("cuts")`)); is("the first video plays, or stays still when asked", await js(`document.querySelector(".films .on").paused`) === !!k.calm); await shot("first");
  const one = await film(), [w, h] = [k.w, k.h];
  await b.drag([w * 0.8, h * 0.12], [w * 0.78, h * 0.14]); await wait(500); is("a short drag heals", await film() === one);
  await b.drag([w * 0.8, h * 0.12], k.touch ? [w * 0.2, h * 0.3] : [w * 0.5, h * 0.62], () => shot("line")); await wait(560); await shot("parting"); await wait(800);
  const two = await film(); is("a drag cuts to the next video", two !== one);
  await click("[data-cut]"); await wait(150); await click("[data-cut]"); await wait(1900); is("two quick cuts go on by two", ![one, two].includes(await film()));
  if (!k.calm) {
    await click("[data-cut]"); await wait(150); await click("[data-pause]"); await wait(150); await click("[data-pause]"); await wait(1900); is("a video paused and played again during a cut goes on", !(await js(`document.querySelector(".films .on").paused`)));
    await click("[data-pause]"); await wait(150); is("no other video runs", await js(`document.querySelectorAll(".films video:not(.on)").length === 4 && [...document.querySelectorAll(".films video:not(.on)")].every((v) => v.paused)`)); is("the pause button stops the videos", await js(`[...document.querySelectorAll(".films video")].every((v) => v.paused)`));
  }
  if (k.touch) {
    const before = await film(), touch = (type, ...points) => b.c("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await touch("touchStart", [300, 100]); for (let i = 1; i < 9; i++) await touch("touchMove", [300 - i * 25, 100 + i * 4]); await touch("touchCancel"); await wait(1700); is("a drag that turns into scrolling cuts nothing", await film() === before);
    await touch("touchStart", [300, 100]); await touch("touchMove", [270, 104]); await touch("touchStart", [262, 104], [60, 300]); await touch("touchMove", [255, 106], [60, 300]); await touch("touchEnd"); await wait(1700); is("a second finger doesn't take over", await film() === before);
  }
  await at("[data-same] .film"); const [x, y, fw, fh] = await js(`(() => { const r = document.querySelector("[data-same] .film").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
  await b.drag([x + fw * 0.5, y + fh / 2], [x + fw * 0.3, y + fh / 2]); await wait(200); is("the comparison follows the hand", Math.abs(await js(`+document.querySelector("[data-where]").value`) - 30) <= 1); await shot("same");
  if (k.touch) { await b.drag([x + fw * 0.8, y + fh * 0.7], [x + fw * 0.8, y + fh * 0.2]); await wait(200); is("scrolling past the comparison leaves it alone", Math.abs(await js(`+document.querySelector("[data-where]").value`) - 30) <= 1); }
  await at(".race h2", "start"); await click("[data-go]"); await wait(2500); const t = await js(`[...document.querySelector("tr[data-scar]").querySelectorAll(".t")].map((e) => parseFloat(e.textContent))`); is(`the race runs in real time (${t})`, t[1] > 2 && t[1] < 3.2); await shot("race");
  await at(".sheet"); await shot("frame"); is("the frame's number counts", k.calm || await js(`document.querySelector("output").textContent !== "n = 0"`));
  await at("[data-edit]"); await click("[data-change]"); await wait(1700); is(`the edit shows its new video (${await said()})`, /again/.test(await said()) && await js(`getComputedStyle(document.querySelectorAll("[data-edit] video")[1]).visibility === "visible"`));
  is("the changed word is in sight", await js(`(() => { const w = document.querySelector("[data-word]").getBoundingClientRect(), p = document.querySelector("[data-word]").closest("pre").getBoundingClientRect(); return w.right <= p.right && w.left >= p.left; })()`)); await shot("edit");
  await js(`document.querySelector("[data-change]").focus()`); await click("[data-change]"); await wait(1700); is("the edit button keeps the focus", await js(`document.activeElement === document.querySelector("[data-change]")`));
  if (!k.calm) { await at(".sheet"); for (let i = 0; i < 3; i++) { await click(".sheet [data-play]"); await wait(370); } await wait(200); await shot("number"); }
  await js(`scrollTo({ top: 0, behavior: "instant" })`); await wait(300); await click("[data-cut]"); await js(`document.querySelector(".made .on a").focus()`); await wait(900); is("the film's link keeps the focus", await js(`document.activeElement === document.querySelector(".made .on a")`));
  await at("#install"); await shot("install"); is("nothing scrolls sideways", await js(`document.documentElement.scrollWidth <= innerWidth`)); is(`no errors (${b.errors.slice(0, 3)})`, !b.errors.length);
  console.log(bad.length ? `${kind}: ${bad.map((x) => `NOT ${x}`).join(", ")}` : `${kind}: all good`); return bad.length;
}

/** The same page with one file that never comes. */
async function without(what, check) {
  const b = await browser(SCREENS.desk);
  try {
    await b.c("Network.enable"); await b.c("Network.setBlockedURLs", { urls: [`*${what}*`] }); await b.c("Page.navigate", { url: address }); await wait(1800);
    const ok = await check(b.js); console.log(`without ${what}: ${ok ? "all good" : "NOT usable"}`); return ok ? 0 : 1;
  } catch (e) { console.log(`without ${what}: ${e.message}`); return 1; } finally { await b.close(); }
}

const only = process.env.ONLY, jobs = [...Object.keys(SCREENS).filter((k) => !only || only.split(",").includes(k)).map((k) => () => use(k)),
  () => without("later.mp4", async (js) => { await js(`document.querySelector("[data-edit]").scrollIntoView()`); await wait(400); await js(`document.querySelector("[data-change]").click()`); await wait(1500);
    return js(`document.querySelector("[data-change]").ariaDisabled !== "true" && document.querySelector("[data-word]").textContent === "Out at six" && /first render/.test(document.querySelector("[data-said]").textContent)`); }),
  () => without("space.mp4", async (js) => { const now = () => js(`[...document.querySelectorAll(".films video")].findIndex((v) => v.classList.contains("on")) + " " + document.querySelector("[data-pause]").textContent + " " + !!document.querySelector(".films .on").poster + " " + document.querySelector(".films .on").paused`);
    await js(`document.querySelector("[data-cut]").click()`); await wait(3600); const broke = await now(); await js(`document.querySelector("[data-cut]").click()`); await wait(2200); const next = await now(); if (broke !== "1 Play true true" || next !== "2 Pause true false") console.log(broke, "|", next); return broke === "1 Play true true" && next === "2 Pause true false"; }),
  () => without("hello.mp4", async (js) => { await js(`document.querySelector(".sheet").scrollIntoView({ block: "center", behavior: "instant" })`); await wait(3200); return js(`(() => { const p = document.querySelector(".sheet [data-player]"); return !p.classList.contains("playing") && p.querySelector("[data-play]").getAttribute("aria-label") === "Play" && !!p.querySelector("video").poster; })()`); }),
  () => without(".wasm", (js) => js(`(async () => { const v = document.querySelector(".films video"), b = document.querySelector("[data-pause]"); if (v.paused || b.textContent !== "Pause") return false; b.click(); await new Promise((r) => setTimeout(r, 200)); return v.paused && b.textContent === "Play"; })()`))];
let failed = 0;
await Promise.all([0, 1].map(async () => { for (let job; (job = jobs.shift());) failed += await job(); }));
process.exit(failed ? 1 : 0);

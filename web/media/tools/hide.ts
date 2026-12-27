// Puts another tab in front while the page exports, then comes back. Playwright can't: it makes every page believe it's in front.
// xvfb-run -a bun tools/hide.ts FILE,REPEAT SECONDS
const [what = "", seconds = "100"] = process.argv.slice(2), [file, repeat] = what.split(","), port = 9333, wait = (n: number) => new Promise((r) => setTimeout(r, n))
const browser = Bun.spawn(["/usr/bin/chromium", "--no-sandbox", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${process.env["HOME"]}/.cache/scar-media/hide`, "--autoplay-policy=no-user-gesture-required", `http://localhost:${process.env["PORT"] ?? 8787}/?repeat=${repeat}`], { stdout: "ignore", stderr: "ignore" })
let page: { webSocketDebuggerUrl: string } | undefined
for (let i = 0; i < 40 && !page; i++) { await wait(500); page = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json() as Promise<{ type: string; url: string; webSocketDebuggerUrl: string }[]>).catch(() => [])).find((t) => t.type === "page" && t.url.includes("repeat")) }
const socket = new WebSocket(page!.webSocketDebuggerUrl), waiting = new Map<number, (v: { result: never }) => void>()
await new Promise((r) => { socket.onopen = r })
socket.onmessage = (m) => { const d = JSON.parse(String(m.data)); waiting.get(d.id)?.(d) }
let id = 0
const send = <A>(method: string, params = {}) => new Promise<A>((done) => { waiting.set(++id, (v) => done(v.result as A)); socket.send(JSON.stringify({ id, method, params })) })
const run = async (js: string) => (await send<{ result: { value: unknown } }>("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true })).result.value
const said = (k: string) => run(`document.getElementById("said-${k}").className + ": " + document.getElementById("said-${k}").textContent`)
const until = async (k: string, limit: number) => { for (let i = 0; i < limit * 2; i++) { if (/^(good|bad)/.test(String(await said(k)))) break; await wait(500) } console.log(k, await said(k), String(JSON.stringify(await run(`results[${JSON.stringify(k)}]?.numbers`))).slice(0, 900)) }
await wait(1000)
const { root } = await send<{ root: { nodeId: number } }>("DOM.getDocument"), { nodeId } = await send<{ nodeId: number }>("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" })
await send("DOM.setFileInputFiles", { files: [file], nodeId }); await until("open", 20)
await run(`document.getElementById("do-support").click()`); await until("support", 10)
await run(`document.getElementById("do-away").click()`); await wait(6000)
const other = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json() as Promise<{ id: string }>)
await wait(2000); console.log("hidden:", await run("document.hidden")); for (let i = 0; i < Number(seconds); i += 10) { await wait(10000); console.log(i + 10, await said("away")) }
await fetch(`http://127.0.0.1:${port}/json/close/${other.id}`); await wait(1000); console.log("hidden:", await run("document.hidden"))
await until("away", 60)
await run(`document.getElementById("do-exact").click()`); await until("exact", 90)
browser.kill(); process.exit(0)
export {}

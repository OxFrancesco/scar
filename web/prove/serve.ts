// Serves the proof page, the core, and the files beside a timeline. `scar` tells what's in them.
import { basename, resolve } from "node:path"
import { type Browser, chromium } from "playwright-core"
import type { Page } from "./page"

export const scar = process.env.SCAR_COMMAND ?? "scar"
export const run = (cmd: ReadonlyArray<string>) => { const r = Bun.spawnSync([...cmd]); return { out: r.stdout.toString(), err: r.stderr.toString(), code: r.exitCode } }

export const serve = async (dir: string) => {
  const built = await Bun.build({ entrypoints: [`${import.meta.dir}/page.ts`], target: "browser" })
  if (!built.success) throw new AggregateError(built.logs, "the page doesn't build")
  const script = await built.outputs[0]!.text()
  const server = Bun.serve({
    port: 0, idleTimeout: 60,
    async fetch(q) {
      const u = new URL(q.url), name = decodeURIComponent(u.search.slice(1))
      const path = name === "scar/Inter-Variable.ttf" ? `${import.meta.dir}/../app/fonts/Inter-Variable.ttf` : name.startsWith("/") ? name : resolve(dir, name)
      if (u.pathname === "/") return new Response(`<!doctype html><meta charset=utf-8><title>Scar proof</title><style>body{margin:0;background:#222}canvas{display:block;max-width:100vw;max-height:100vh}</style><canvas></canvas><script type=module src=/page.js></script>`, { headers: { "content-type": "text/html" } })
      if (u.pathname === "/page.js") return new Response(script, { headers: { "content-type": "text/javascript" } })
      if (u.pathname === "/core.wasm") return new Response(Bun.file(process.env.CORE ?? `${import.meta.dir}/../build/core.wasm`), { headers: { "content-type": "application/wasm" } })
      if (u.pathname === "/probe") { const a = JSON.parse(run([scar, "probe", path, "--json"]).out); return Response.json(a.ok ? a.files[0] : a.errors[0].message) }
      if (u.pathname === "/levels") {
        // The mean square of both sides for every 10 ms, as the editor works it out when it opens a file.
        const s = new Float32Array(Bun.spawnSync(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-ac", "2", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 1 << 30 }).stdout.buffer), o = new Float32Array(Math.ceil(s.length / 960))
        for (let i = 0; i < o.length; i++) { let a = 0; const end = Math.min((i + 1) * 960, s.length); for (let k = i * 960; k < end; k++) a += s[k]! * s[k]!; o[i] = a / 960 }
        return new Response(o)
      }
      if (u.pathname === "/file") {
        const f = Bun.file(path)
        if (!await f.exists()) return new Response(null, { status: 404 })
        const r = /bytes=(\d+)-(\d*)/.exec(q.headers.get("range") ?? "")
        if (!r) return new Response(f, { headers: { "accept-ranges": "bytes" } })
        const from = +r[1]!, to = Math.min(r[2] ? +r[2] : f.size - 1, f.size - 1)
        return new Response(f.slice(from, to + 1), { status: 206, headers: { "content-range": `bytes ${from}-${to}/${f.size}`, "accept-ranges": "bytes" } })
      }
      return new Response(null, { status: 404 })
    },
  })
  return { server, url: `http://localhost:${server.port}/` }
}

export const browse = async (url: string): Promise<{ browser: Browser; tab: Awaited<ReturnType<Browser["newPage"]>> }> => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--js-flags=--expose-gc"] })
  const tab = await browser.newPage()
  tab.on("pageerror", (e) => console.error("page:", e.message))
  tab.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.error("page:", m.text()) })
  await tab.goto(url)
  await tab.waitForFunction(() => "page" in globalThis)
  return { browser, tab }
}
declare global { var page: Page }
export { basename }

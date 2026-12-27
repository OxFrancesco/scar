// Hands out dist/. The two headers let the page measure its own memory in Chrome.
const root = process.env["ROOT"] ?? new URL("../dist/", import.meta.url).pathname
const server = Bun.serve({
  port: Number(process.env["PORT"] ?? 8787),
  async fetch(request) {
    const path = new URL(request.url).pathname
    // Footage in parts for whoever has the key, as `scar edit` hands it out. FILES is the folder.
    if (path.startsWith("/files/") && process.env["FILES"]) {
      if (request.headers.get("x-scar-key") !== "test") return new Response(null, { status: 403 })
      const f = Bun.file(`${process.env["FILES"]}/${path.slice(7).replaceAll("/", "")}`), r = /bytes=(\d+)-(\d*)/.exec(request.headers.get("range") ?? "")
      if (!await f.exists()) return new Response(null, { status: 404 })
      if (!r) return new Response(f)
      const from = +r[1]!, to = Math.min(r[2] ? +r[2] : f.size - 1, f.size - 1)
      return new Response(f.slice(from, to + 1), { status: 206, headers: { "content-range": `bytes ${from}-${to}/${f.size}`, "accept-ranges": "bytes" } })
    }
    const file = Bun.file(root + (path === "/" ? "index.html" : path.slice(1).replaceAll("..", "")))
    if (!await file.exists()) return new Response("Not found", { status: 404 })
    return new Response(file, { headers: process.env["PLAIN"] ? { "cache-control": "no-store" } : { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cache-control": "no-store" } })
  }
})
console.log(`http://localhost:${server.port}`)

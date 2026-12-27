// Hands out dist/. The two headers let the page measure its own memory in Chrome.
const root = process.env["ROOT"] ?? new URL("../dist/", import.meta.url).pathname
const server = Bun.serve({
  port: Number(process.env["PORT"] ?? 8787),
  async fetch(request) {
    const path = new URL(request.url).pathname
    const file = Bun.file(root + (path === "/" ? "index.html" : path.slice(1).replaceAll("..", "")))
    if (!await file.exists()) return new Response("Not found", { status: 404 })
    return new Response(file, { headers: { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cache-control": "no-store" } })
  }
})
console.log(`http://localhost:${server.port}`)

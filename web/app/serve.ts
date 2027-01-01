// bun web/app/serve.ts [port]: hands out web/app/dist with the headers the page needs, for trying it here.
const dist = process.env.DIST ?? `${import.meta.dir}/dist`, lines = async () => (await Bun.file(`${dist}/_headers`).text()).split("\n").filter((l) => l.startsWith("  ")).map((l) => { const [k, ...v] = l.trim().split(": "); return [k!, v.join(": ")] as [string, string] })
const s = Bun.serve({ port: Number(process.argv[2] ?? 4600), hostname: "127.0.0.1", async fetch(q) { const p = decodeURIComponent(new URL(q.url).pathname), f = Bun.file(`${dist}${p === "/" ? "/index.html" : p}`); if (p.includes("..") || !await f.exists()) return new Response("There's nothing here", { status: 404 }); return new Response(f, { headers: await lines() }) } })
console.log(`http://localhost:${s.port}`)

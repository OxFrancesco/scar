// Bundles the test page into dist/, with the engine's files beside it, so that nothing but the model comes from elsewhere.
import { cp, mkdir, readdir, rm } from "node:fs/promises"
import { gzipSync } from "node:zlib"

process.chdir(new URL("..", import.meta.url).pathname)
await rm("dist", { recursive: true, force: true }); await mkdir("dist/ort", { recursive: true })
const built = await Bun.build({ entrypoints: ["page/main.ts", "page/worker.ts"], outdir: "dist", target: "browser", format: "esm", minify: true, naming: "[name].js" })
if (!built.success) throw new AggregateError(built.logs, "bundle failed")
await cp("page/index.html", "dist/index.html")
const ort = "node_modules/onnxruntime-web/dist"
for (const f of await readdir(ort)) if (/^ort-wasm-simd-threaded(\.asyncify|\.jsep)?\.(wasm|mjs)$/.test(f)) await cp(`${ort}/${f}`, `dist/ort/${f}`)
for (const f of (await readdir("dist", { recursive: true })).filter((f) => /\.(js|mjs|wasm)$/.test(f))) { const b = await Bun.file(`dist/${f}`).bytes(); console.log(f, b.length, "gzip", gzipSync(b).length) }

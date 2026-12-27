// Bundles the test page into dist/. Any web server can hand it out; tools/serve.ts adds the headers that let the page measure its memory.
import { cp, mkdir, rm } from "node:fs/promises"
import { gzipSync } from "node:zlib"

process.chdir(new URL("..", import.meta.url).pathname)
await rm("dist", { recursive: true, force: true }); await mkdir("dist")
const built = await Bun.build({ entrypoints: ["page/main.ts", "page/worker.ts"], outdir: "dist", target: "browser", format: "esm", minify: !process.argv.includes("--plain"), naming: "[name].js" })
if (!built.success) throw new AggregateError(built.logs, "bundle failed")
await cp("page/index.html", "dist/index.html")
// Test timelines have no HTML layers, so the small core will do. web/core/build.sh makes it.
await cp("../build/core-small.wasm", "dist/core.wasm").catch(() => console.log("no core yet: run web/core/build.sh --no-html"))
await Bun.write("dist/style.css", (await Bun.file("page/page.css").text()).replace('@import "./ttheme.tokens.css";', await Bun.file("page/ttheme.tokens.css").text()))
for (const f of ["main.js", "worker.js", "style.css"]) { const b = await Bun.file(`dist/${f}`).bytes(); console.log(f, b.length, "gzip", gzipSync(b).length) }

// bun web/app/build.ts: writes the page into web/app/dist, as files any web server can hand out. The cores come from web/core/build.sh.
import { cp, mkdir, readdir, rm } from "node:fs/promises"
import { gzipSync } from "node:zlib"
const here = import.meta.dir, dist = `${here}/dist`, cores = `${here}/../build`, dev = process.argv.includes("--dev")
await rm(dist, { recursive: true, force: true }); await mkdir(dist, { recursive: true })
// web/media and web/draw have no packages of their own here: they use this folder's, so there is one copy of each.
const ours = { name: "ours", setup(b: import("bun").PluginBuilder) { b.onResolve({ filter: /^(effect|mediabunny|@mediabunny|@huggingface)(\/|$)/ }, (a) => ({ path: a.path.startsWith("@huggingface") ? `${here}/node_modules/@huggingface/transformers/dist/transformers.web.js` : Bun.resolveSync(a.path, here) })) } }
// The page, its workers and what plays the sound, in one go: what they share is written once, and the export's encoder and the like come only when they're needed.
const built = await Bun.build({ entrypoints: ["main.ts", "stage/stage.ts", "stage/ears.ts", "stage/scribe.ts", "stage/speaker.ts", "stage/copier.ts"].map((f) => `${here}/src/${f}`), outdir: dist, naming: { entry: "[name].js", chunk: "part-[hash].js" }, splitting: true, minify: !dev, sourcemap: dev ? "linked" : "none", target: "browser", plugins: [ours], define: { DEV: String(dev), __dirname: '"/"', "process.env.NODE_ENV": '"production"' } }); if (!built.success) { console.error(...built.logs); process.exit(1) }
// What runs the speech model. It's fetched when somebody has words written down, and never before.
const ort = `${here}/node_modules/onnxruntime-web/dist`; await mkdir(`${dist}/ort`); for (const f of await readdir(ort)) if (/^ort-wasm-simd-threaded(\.asyncify|\.jsep)?\.(wasm|mjs)$/.test(f)) await cp(`${ort}/${f}`, `${dist}/ort/${f}`)
const tokens = await Bun.file(`${here}/src/ui/ttheme.tokens.css`).text(), paper = [...tokens.matchAll(/--background: ([^;]+);/g)].map((m) => m[1]!)
// A page of the studio can have a style sheet beside it.
const own = (await Array.fromAsync(new Bun.Glob("pages/**/*.css").scan(`${here}/src`))).sort()
await Bun.write(`${dist}/style.css`, tokens + (await Promise.all(["ui/style.css", "ui/scenes.css", ...own].map((f) => Bun.file(`${here}/src/${f}`).text()))).join("\n"))
await Bun.write(`${dist}/index.html`, (await Bun.file(`${here}/index.html`).text()).replace("LIGHT", paper[0]!).replace("DARK", paper[1]!))
for (const f of ["inter.woff2", "plex-mono.woff2"]) await cp(`${here}/fonts/${f}`, `${dist}/${f}`)
await cp(`${here}/fonts/Inter-Variable.ttf`, `${dist}/inter.ttf`); await cp(`${here}/fonts/Inter-OFL.txt`, `${dist}/inter-license.txt`)
// Emoji, for videos that have any. It's large, so it isn't kept here but fetched once, and it has to be the one this was made with.
const EMOJI = { url: "https://raw.githubusercontent.com/googlefonts/noto-emoji/v2026-09-24-unicode18_0/2D/fonts/NotoColorEmoji.ttf", sum: "15671215ab769fdc7162a045d56fd7d7e477c51b04e6b3c761d914d8fdd6cc44", at: `${process.env.SCAR_WASM ?? `${process.env.HOME}/.cache/scar-wasm`}/NotoColorEmoji-2026-09-24.ttf` }
if (!await Bun.file(EMOJI.at).exists()) { console.error("fetching the emoji font"); const r = await fetch(EMOJI.url); if (!r.ok) throw new Error(`the emoji font can't be fetched: ${r.status}`); await Bun.write(EMOJI.at, await r.arrayBuffer()) }
if (new Bun.CryptoHasher("sha256").update(await Bun.file(EMOJI.at).bytes()).digest("hex") !== EMOJI.sum) throw new Error(`${EMOJI.at} isn't the emoji font this was made with. Delete it and build again`)
await cp(EMOJI.at, `${dist}/emoji.ttf`)
// The licences of what goes out with the page, in one file.
const LIBRARIES = ["effect", "mediabunny", "@mediabunny/aac-encoder", "@huggingface/transformers", "@huggingface/jinja", "@huggingface/tokenizers"]
const terms = await Promise.all(LIBRARIES.map(async (l) => { const files = (await Promise.all(["LICENSE*", "licenses/**/*"].map((g) => Array.fromAsync(new Bun.Glob(g).scan(`${here}/node_modules/${l}`))))).flat(); if (!files.length) throw new Error(`${l} has no licence file`); return `${l}\n\n${(await Promise.all(files.map((f) => Bun.file(`${here}/node_modules/${l}/${f}`).text()))).join("\n\n")}` }))
const beside = await Promise.all((await Array.fromAsync(new Bun.Glob("*.txt").scan(`${here}/licences`))).sort().map((f) => Bun.file(`${here}/licences/${f}`).text()))
await Bun.write(`${dist}/licences.txt`, [await Bun.file(`${here}/../../LICENSE`).text(), ...terms, ...beside].join(`\n\n${"-".repeat(80)}\n\n`))
// Scar's icon, as it is, for the tab, the home screen and the start page. Phones cut their own corners out of the full one.
await cp(`${here}/../../docs/icon.svg`, `${dist}/icon.svg`); await cp(`${here}/icons`, dist, { recursive: true })
await Bun.write(`${dist}/scar.webmanifest`, JSON.stringify({ name: "Scar", short_name: "Scar", start_url: "./", scope: "./", display: "standalone", background_color: paper[0], theme_color: paper[0], icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml" }, { src: "icon-192.png", sizes: "192x192", type: "image/png" }, { src: "icon-512.png", sizes: "512x512", type: "image/png" }, { src: "icon-full-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] }))
for (const f of ["core-small.wasm", "core.wasm", "mixer.wasm"]) await cp(`${cores}/${f}`, `${dist}/${f}`)
// The page needs nothing from anywhere else but the speech model, which comes from huggingface.co, so it isn't allowed to ask. Static hosts read this file; others need the same lines.
export const HEADERS = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; manifest-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob: data: https://huggingface.co https://*.hf.co; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" }
await Bun.write(`${dist}/_headers`, `/*\n${Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}`).join("\n")}\n  Cache-Control: no-cache\n`)
// What a first visit fetches: the page, both workers that are always there, and what they start with.
const seen = new Set<string>(), start = async (f: string) => { if (seen.has(f)) return; seen.add(f); if (f.endsWith(".js")) for (const m of (await Bun.file(`${dist}/${f}`).text()).matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) await start(m[1]!) }
for (const f of ["index.html", "style.css", "icon.svg", "main.js", "stage.js", "ears.js", "speaker.js", "mixer.wasm", "inter.woff2", "plex-mono.woff2", "core-small.wasm", "inter.ttf"]) await start(f)
let all = 0; for (const f of seen) { const b = await Bun.file(`${dist}/${f}`).bytes(), z = /woff2$/.test(f) ? b.length : gzipSync(b).length; all += z; console.log(f.padEnd(24), String(b.length).padStart(9), String(z).padStart(9)) } console.log("the first load, sent small".padEnd(34), String(all).padStart(9))

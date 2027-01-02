// words.ts TIMELINE.json …: the core and `scar check --json` have to say the same about each file, word for word.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, dirname } from "node:path"
import { Core, type Facts } from "../core/core"

const scar = process.env.SCAR_COMMAND ?? "scar"
const ask = (dir: string, ...words: ReadonlyArray<string>) => JSON.parse(Bun.spawnSync([scar, ...words, "--json"], { cwd: dir }).stdout.toString())
const module = await WebAssembly.compile(readFileSync(new URL("../build/core.wasm", import.meta.url)))
let bad = 0
for (const file of process.argv.slice(2)) {
  const dir = dirname(file), core = new Core(await WebAssembly.instantiate(module, {})), doc = readFileSync(file, "utf8"), done = new Set<string>()
  core.nearby(readdirSync(dir))
  let a = core.load(doc)
  for (let i = 0; i < 8 && a.wants.length; i++) {
    for (const w of a.wants) {
      const p = w === "scar/Inter-Variable.ttf" ? new URL("../app/fonts/Inter-Variable.ttf", import.meta.url).pathname : w.startsWith("/") ? w : `${dir}/${w}`
      if (done.has(w)) continue
      done.add(w)
      if (w.startsWith("fc-match ")) { const r = Bun.spawnSync(["fc-match", "-f", "%{family}\n%{file}", w.slice(9)]).stdout.toString().split("\n"); core.font(w, r[0]!, r[1]!); continue }
      if (!existsSync(p)) continue
      if (/\.(mp4|mkv|mov|mp3|wav|png|jpe?g|webp|txt)$/.test(w)) { const f = ask(dir, "probe", w); core.facts(w, f.ok ? f.files[0] as Facts : (f.errors[0].message as string).replace(/^.*?can't be read as video, sound or a picture: /, "")) }
      else core.file(w, readFileSync(p))
    }
    a = core.load(doc)
  }
  const n = ask(dir, "check", basename(file)), mine = JSON.stringify([a.ok, a.errors, a.warnings]), theirs = JSON.stringify([n.ok, n.errors, n.warnings]).replace(`${basename(file)} isn't JSON`, "the timeline isn't JSON")
  console.log(`${mine === theirs ? "same" : "OTHER"}  ${basename(file)}: ${n.errors.length} errors, ${n.warnings.length} warnings`)
  if (mine !== theirs) { bad++; const m = [...a.errors, ...a.warnings], t = [...n.errors, ...n.warnings]; for (let i = 0; i < Math.max(m.length, t.length); i++) if (JSON.stringify(m[i]) !== JSON.stringify(t[i])) console.log("  page  ", m[i]?.message, "\n  native", t[i]?.message) }
}
process.exit(bad ? 1 : 0)

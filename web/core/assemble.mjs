// assemble.mjs ROOT OUT [--no-html]: Blotion and its editor as packages without ffmpeg, for the core. The source stays where it is and is shared. Only the lines
// below differ, and each has to be found exactly once, so a change in Blotion that moves one of them stops the build instead of passing unseen.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
const [root, out, less] = process.argv.slice(2)
const changes = {
  "blotion/frame.blood": [
    ["pub struct Frame {\n", "pub struct Frame {\n    tape: Vec<f64> = []\n    telling: bool = false\n"],
    ["    if !f.plan { return false }\n    let m = std.hash.wymix(f.mark", "    if !f.plan { return false }\n    if f.telling { f.tell(what, n) }\n    let m = std.hash.wymix(f.mark"],
  ],
  "blotion/layer.blood": [
    ["    g.plan = f.plan\n", "    g.plan = f.plan\n    g.telling = f.telling\n    g.tape.clear()\n"],
    ["fn Frame.take_back(mut f: Frame, mut g: Frame) {\n", "fn Frame.take_back(mut f: Frame, mut g: Frame) {\n    f.tell_group(g)\n"],
  ],
  "blotion/web.blood": [["if new { f.html_full(mut w, src, to)?; f.mark = was }", "if new { let told = f.tape.len(); f.html_full(mut w, src, to)?; f.tape.truncate(told); f.mark = was }"]],
  "blotion/caption.blood": [
    ["pub struct Captions { pages: Vec<SetPage>, style: CaptionStyle }", "pub struct Captions { pages: Vec<SetPage>, style: CaptionStyle, asked: Vec<Page> = [] }"],
    ["pub fn Setter.captions(", "fn Setter.captions_now("],
  ],
  // The page listens to the sound and hands over how loud it is.
  "edit/sound.blood": [["fn levels(path: str,", "fn levels_of_file(path: str,"]],
}
// Two thirds of the core draw pages of HTML, and few timelines have one.
if (less === "--no-html") changes["blotion/web.blood"] = [["pub fn Frame.html_in(", 'pub fn Frame.html_in(mut f: Frame, mut w: Web, src: str, to: Place) needs { Native, std.sys.Fs } fails { Refused } { let _ = f.w; let _ = w.root; let _ = src; let _ = to; fail Refused { why: "this core has no HTML" } }\nfn Frame.html_in_full(']]
rmSync(out, { recursive: true, force: true })
for (const p of ["blotion", "edit"]) {
  mkdirSync(`${out}/${p}`, { recursive: true })
  for (const f of readdirSync(`${root}/${p}`).filter((f) => f.endsWith(".blood") && !f.endsWith("_tests.blood") && f !== "package.blood")) {
    let s = readFileSync(`${root}/${p}/${f}`, "utf8")
    for (const [old, now] of changes[`${p}/${f}`] ?? []) {
      if (s.split(old).length !== 2) throw new Error(`${p}/${f} has changed: this has to be in it once:\n${old}`)
      s = s.replace(old, () => now)
    }
    writeFileSync(`${out}/${p}/${f}`, s)
  }
}
for (const p of ["svg", "xml", "color", "image", "noise", "verify"]) cpSync(`${root}/pkg/${p}`, `${out}/pkg/${p}`, { recursive: true })
cpSync(`${root}/web/core/telling.blood`, `${out}/blotion/telling.blood`)
cpSync(`${root}/web/core/core.blood`, `${out}/edit/core.blood`)
writeFileSync(`${out}/workspace.blood`, 'Workspace { members: ["blotion", "edit", "pkg/svg", "pkg/xml", "pkg/color", "pkg/image", "pkg/noise", "pkg/verify"] }\n')
writeFileSync(`${out}/blotion/package.blood`, 'Package {\n    name: "blotion"\n    deps: [Dep { name: "svg" }, Dep { name: "image" }, Dep { name: "noise" }]\n    ffi: Ffi { symbols: ["blot_*"] }\n}\n')
writeFileSync(`${out}/edit/package.blood`, 'Package {\n    name: "edit"\n    entry: "edit.main"\n    deps: [Dep { name: "blotion", allow_ffi: true }]\n    ffi: Ffi { symbols: ["edit_*", "shelf_*", "core_*"] }\n}\n')
// The part of native.c between these two headings needs no ffmpeg.
const c = readFileSync(`${root}/blotion/native.c`, "utf8")
const from = c.indexOf("static FT_Library ft;"), to = c.indexOf("// ---------------------------------------------------------------- workers")
if (from < 0 || to < from) throw new Error("native.c has no part about type any more")
writeFileSync(`${out}/type.inc`, c.slice(from, to))

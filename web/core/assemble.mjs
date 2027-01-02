// assemble.mjs ROOT OUT [--no-html]: Scar and its editor as packages without ffmpeg, for the core. Their source is copied as it is. Only whole files
// differ: tests stay out, and the files of `own` come from here, some of them in place of the editor's.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
const [root, out, less] = process.argv.slice(2)
const small = less === "--no-html"
const own = { "core.blood": "core.blood", "past.blood": "past.blood", "boxes.blood": "boxes.blood", "pose.blood": "pose.blood", "core_grade.blood": "grade.blood", "levels.blood": "levels.blood", "known.blood": "known.blood", "pc.blood": "pc.blood", "unpack.blood": "unpack.blood", ...(small ? { "page.blood": "no-page.blood" } : { "core_page.blood": "page.blood" }) }
rmSync(out, { recursive: true, force: true })
for (const p of ["scar", "edit"]) {
  mkdirSync(`${out}/${p}`, { recursive: true })
  for (const f of readdirSync(`${root}/${p}`)) if (f.endsWith(".blood") && !f.endsWith("_tests.blood") && f !== "package.blood") cpSync(`${root}/${p}/${f}`, `${out}/${p}/${f}`)
}
for (const [f, from] of Object.entries(own)) cpSync(`${root}/web/core/${from}`, `${out}/edit/${f}`)
for (const p of ["svg", "xml", "color", "image", "noise", "verify"]) cpSync(`${root}/pkg/${p}`, `${out}/pkg/${p}`, { recursive: true })
writeFileSync(`${out}/workspace.blood`, 'Workspace { members: ["scar", "edit", "pkg/svg", "pkg/xml", "pkg/color", "pkg/image", "pkg/noise", "pkg/verify"] }\n')
writeFileSync(`${out}/scar/package.blood`, 'Package {\n    name: "scar"\n    deps: [Dep { name: "svg" }, Dep { name: "image" }, Dep { name: "noise" }]\n    ffi: Ffi { symbols: ["scar_*"] }\n}\n')
writeFileSync(`${out}/edit/package.blood`, 'Package {\n    name: "edit"\n    entry: "edit.main"\n    deps: [Dep { name: "scar", allow_ffi: true }]\n    ffi: Ffi { symbols: ["edit_*", "shelf_*", "core_*"] }\n}\n')

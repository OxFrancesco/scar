// stubs.mjs NATIVE.blood PROBE.blood SHELF.c TYPE.inc: writes C for every native call that only makes sense beside a disk and ffmpeg. They all refuse.
import { readFileSync } from "node:fs"
const [native, probe, ...have] = process.argv.slice(2).map((f) => readFileSync(f, "utf8"))
const there = new Set([...have.join("\n").matchAll(/\b((?:blot|edit)_\w+)\s*\(/g)].map((m) => m[1]))
const plain = { i32: "int32_t", u32: "uint32_t", i64: "int64_t", u64: "uint64_t", f64: "double" }
console.log("#include <stddef.h>\n#include <stdint.h>")
for (const [, args, back, name] of (native + probe).matchAll(/fn \w+\((.*?)\)(?: -> (\w+))? = "(\w+)"/g)) {
  if (there.has(name)) continue
  const list = args.split(", ").filter(Boolean).flatMap((a, i) => {
    const type = a.split(": ")[1]
    return type.startsWith("[") ? [`const void *a${i}`, `size_t n${i}`] : [`${plain[type]} a${i}`]
  })
  console.log(`${plain[back] ?? "void"} ${name}(${list.join(", ") || "void"}) { ${list.map((a) => `(void)${a.split(/[ *]+/).at(-1)};`).join(" ")} ${back ? "return (" + plain[back] + ")-1;" : ""} }`)
}

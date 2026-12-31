// bun titles.ts DIR: films with every title of the Titles tab for two seconds each, wide and tall, for compare.ts, pace.ts and `scar sheet`.
import { mkdirSync, writeFileSync } from "node:fs"
import { TITLES } from "../../app/src/pages/edit/titles.ts"
const dir = process.argv[2]!; mkdirSync(dir, { recursive: true })
for (const [name, w, h] of [["wide", 1920, 1080], ["tall", 1080, 1920]] as const) writeFileSync(`${dir}/titles-${name}.json`, JSON.stringify({ size: [w, h], fps: 30, clips: [{ duration: TITLES.length * 2, color: "#49625c" }], layers: TITLES.map((t, i) => ({ id: t.type, ...t.make(w, h), start: i * 2, end: i * 2 + 2 })) }, null, 1))

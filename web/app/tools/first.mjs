import { open, wait } from "./drive.mjs"
const s = await open(process.argv[2] ?? "wide"); await wait(800); await s.shot("first-videos")
await s.choose(() => s.button("Open project").click(), ["Ridge walk.mp4", "ridge.json"])
for (let i = 0; i < 20; i++) { await wait(500); if (await s.p.locator(".app").count()) break }
await wait(2500); await s.shot("first-editor"); console.log(await s.p.locator("body").innerText().then((t) => t.slice(0, 600))); console.log(s.errors.slice(0, 8).join("\n")); await s.done()

// node try-undo.mjs FILM.json: cuts a clip, then takes it back and puts it back with the keys on every page. It works on a copy beside the film, because the
// editor saves what it does, along with its history.
import { copyFileSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { studio } from "./pages.mjs"
const copy = join(dirname(process.argv[2]), `try-undo-${process.pid}.json`); copyFileSync(process.argv[2], copy)
const s = await studio(copy), { t } = s, can = async (n) => !await t.getByRole("button", { name: n, exact: true }).first().isDisabled(), want = async (what, undo, redo) => { for (let i = 0; i < 30 && (await can("Undo") !== undo || await can("Redo") !== redo); i++) await t.waitForTimeout(100); if (await can("Undo") !== undo || await can("Redo") !== redo) s.wrong.push(`${what}: undo ${await can("Undo")}, redo ${await can("Redo")}`) }
await s.page("Edit"); for (let i = 0; i < 20; i++) await t.keyboard.press("ArrowRight"); await t.getByRole("button", { name: "Split" }).first().click(); await want("the cut can't be undone", true, false)
for (const p of ["Edit", "Colour", "Sound", "Deliver"]) { await s.page(p); await t.evaluate(() => document.activeElement?.blur()); await t.keyboard.press("Control+z"); await want(`Ctrl+Z on ${p}`, false, true); await t.keyboard.press("Control+Shift+Z"); await want(`Ctrl+Shift+Z on ${p}`, true, false) }
console.log(s.wrong.length ? `wrong: ${s.wrong.join(" | ")}` : "undo and redo work on every page"); await s.end(); rmSync(copy, { force: true }); process.exit(s.wrong.length ? 1 : 0)

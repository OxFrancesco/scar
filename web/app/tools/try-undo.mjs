// node try-undo.mjs FILM.json: cuts a clip, then takes it back and puts it back with the keys on every page.
import { studio } from "./pages.mjs"
const s = await studio(process.argv[2]), { t } = s, can = async (n) => !await t.getByRole("button", { name: n, exact: true }).first().isDisabled(), want = async (what, undo, redo) => { await t.waitForTimeout(400); if (await can("Undo") !== undo || await can("Redo") !== redo) s.wrong.push(what) }
await s.page("Edit"); for (let i = 0; i < 20; i++) await t.keyboard.press("ArrowRight"); await t.getByRole("button", { name: "Split" }).first().click(); await want("the cut can't be undone", true, false)
for (const p of ["Edit", "Colour", "Sound", "Deliver"]) { await s.page(p); await t.evaluate(() => document.activeElement?.blur()); await t.keyboard.press("Control+z"); await want(`Ctrl+Z on ${p}`, false, true); await t.keyboard.press("Control+Shift+Z"); await want(`Ctrl+Shift+Z on ${p}`, true, false) }
console.log(s.wrong.length ? `wrong: ${s.wrong.join(" | ")}` : "undo and redo work on every page"); await s.end(); process.exit(s.wrong.length ? 1 : 0)

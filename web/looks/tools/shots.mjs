// The editor at every size, light and dark, with speech and without, and on a phone with the timeline open.
import { open } from "./drive.mjs";
const views = [["talk", "video=talk&t=46.2"], ["mute", "video=loaf&t=17"]], jobs = [];
for (const size of ["wide", "fold", "phone"]) for (const theme of ["light", "dark"]) for (const [name, q] of [...views, ...(size === "phone" ? [["talk-open", "video=talk&t=46.2&open=1"]] : [])]) jobs.push(async () => { const t = await open(size, { theme, q: `${q}&agent=off` }); await t.p.waitForTimeout(350); await t.p.screenshot({ path: `out/${{ wide: "desktop", fold: "fold", phone: "phone" }[size]}-${name}-${theme}.png` }); await t.done(); });
const next = async () => { for (let j; (j = jobs.shift());) await j(); }; await Promise.all([next(), next(), next()]);

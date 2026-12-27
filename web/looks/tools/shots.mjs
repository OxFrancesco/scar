import { open } from "./drive.mjs";
const only = process.argv[2]?.split(",") ?? ["words", "tape", "column"];
await Promise.all(only.flatMap((f) => [false, true].map(async (phone) => { for (const theme of ["dark", "light"]) {
  const t = await open(f, { phone, theme, q: "at=edit&agent=off&t=46.2" }); await t.p.waitForTimeout(300);
  await t.p.screenshot({ path: `out/${f}-${phone ? "phone" : "desktop"}-${theme}.png` }); await t.done();
} })));

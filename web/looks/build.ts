// bun web/looks/build.ts: writes each direction as one HTML file that needs nothing else, also from a folder or a phone.
import { MARK } from "./src/icons";

const here = import.meta.dir, b64 = async (f: string) => `data:font/woff2;base64,${Buffer.from(await Bun.file(`${here}/fonts/${f}`).arrayBuffer()).toString("base64")}`;
const css = (await Bun.file(`${here}/src/look.css`).text()).replace("INTER", await b64("inter.woff2")).replace("PLEX", await b64("plex-mono.woff2"));
const ICON = `data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`;
const page = (title: string, js: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111214">
<link rel="icon" href="${ICON}"><style>${css}</style></head><body><script type="module">${js.replaceAll("</script", "<\\/script")}</script></body></html>`;
for (const [file, title] of [["words", "Page"], ["tape", "Tape"], ["column", "Column"]] as const) {
  const r = await Bun.build({ entrypoints: [`${here}/src/${file}.ts`], minify: true, target: "browser" });
  if (!r.success) { console.error(r.logs); process.exit(1); }
  await Bun.write(`${here}/pages/${file}.html`, page(`Scar: ${title}`, await r.outputs[0]!.text()));
}
await Bun.write(`${here}/pages/index.html`, (await Bun.file(`${here}/src/index.html`).text()).replace("CSS\n", () => css + "\n").replace("ICON", ICON).replace("MARK", () => MARK));

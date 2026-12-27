import { browse, serve } from "./serve"
const { server, url } = await serve(process.argv[2]!), { browser, tab } = await browse(url)
for (const f of process.argv.slice(3)) console.log(f, JSON.stringify(await tab.evaluate((f) => page.space(f), f)))
await browser.close(); server.stop(true)

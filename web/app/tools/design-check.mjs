// node design-check.mjs: checks computed styles against /design-system (references/design-lint.md)
// across 390, 720 and 1440 px in both light and dark themes, and captures full screenshots.
import { open, wait } from "./drive.mjs"

let bad = 0, n = 0
const ok = (what, good, more = "") => { n++; if (!good) bad++; console.log(`${good ? "ok  " : "BAD "} ${what}${more === "" ? "" : `: ${more}`}`) }

for (const theme of ["light", "dark"]) {
  for (const size of ["phone", "fold", "wide"]) {
    const s = await open(size, { theme })
    const { p, button, shot } = s
    const tap = (l) => size === "wide" ? l.click() : l.tap()
    try {
      await wait(400)
      await shot(`ds-${size}-${theme}-home`)
      const home = await p.evaluate(() => {
        const html = getComputedStyle(document.documentElement)
        const primaries = [...document.querySelectorAll(".btn.default")].filter((el) => el.getBoundingClientRect().width > 0)
        const primaryColors = primaries.map((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }))
        const scrollbars = [...document.querySelectorAll("*")].filter((el) => { const cs = getComputedStyle(el); return cs.scrollbarWidth && cs.scrollbarWidth !== "none" }).length
        const iconOnlyMissingName = [...document.querySelectorAll("button")].filter((b) => !b.textContent?.trim() && !b.getAttribute("aria-label")).length
        const badRadius = [...document.querySelectorAll(".btn, .pick button, .pop, .sheet, .field, .notice")].filter((el) => {
          const r = getComputedStyle(el).borderTopLeftRadius
          return r && r !== "10px" && r !== "0px" && r !== "999px"
        }).map((el) => `${el.className}:${getComputedStyle(el).borderTopLeftRadius}`)
        return { font: html.fontFamily, primaries: primaries.length, primaryColors, scrollbars, iconOnlyMissingName, badRadius }
      })
      ok(`${size}/${theme} home: scrollbars hidden`, home.scrollbars === 0, `${home.scrollbars}`)
      ok(`${size}/${theme} home: one primary button with ink text`, home.primaries === 1 && !/255,\s*255,\s*255/.test(home.primaryColors[0]?.color ?? ""), JSON.stringify(home.primaryColors))
      ok(`${size}/${theme} home: Inter Variable loaded`, /Inter Variable/.test(home.font), home.font)
      ok(`${size}/${theme} home: all icon buttons named`, home.iconOnlyMissingName === 0)
      ok(`${size}/${theme} home: one 10px corner`, home.badRadius.length === 0, home.badRadius.join(", "))

      await s.choose(() => tap(button("Open a video").first()), ["Ridge walk.mp4", "ridge.json"])
      await p.locator(".app .doc section").first().waitFor({ timeout: 20000 })
      await wait(1400)
      await shot(`ds-${size}-${theme}-editor`)

      const ed = await p.evaluate(() => {
        const primaries = [...document.querySelectorAll(".btn.default")].filter((el) => el.getBoundingClientRect().width > 0)
        const scrollbars = [...document.querySelectorAll("*")].filter((el) => { const cs = getComputedStyle(el); return cs.scrollbarWidth && cs.scrollbarWidth !== "none" }).length
        const iconOnlyMissingName = [...document.querySelectorAll("button")].filter((b) => !b.textContent?.trim() && !b.getAttribute("aria-label")).length
        const clock = document.querySelector(".clock")
        const clockFont = clock ? getComputedStyle(clock).fontFamily : ""
        const clockTab = clock ? getComputedStyle(clock).fontVariantNumeric : ""
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1
        return { primaries: primaries.length, scrollbars, iconOnlyMissingName, clockFont, clockTab, overflowX }
      })
      ok(`${size}/${theme} editor: scrollbars hidden`, ed.scrollbars === 0)
      ok(`${size}/${theme} editor: one primary button`, ed.primaries === 1, String(ed.primaries))
      ok(`${size}/${theme} editor: all icon buttons named`, ed.iconOnlyMissingName === 0)
      ok(`${size}/${theme} editor: IBM Plex Mono tabular-nums`, /IBM Plex Mono/.test(ed.clockFont) && /tabular-nums/.test(ed.clockTab), `${ed.clockFont} / ${ed.clockTab}`)
      ok(`${size}/${theme} editor: no horizontal overflow`, !ed.overflowX)
      ok(`${size}/${theme} editor: zero console/page errors`, s.errors.length === 0, s.errors.join(" | ").slice(0, 300))
    } finally {
      await s.done().catch(() => {})
    }
  }
}
console.log(`${n} checks, ${bad} wrong`)
process.exit(bad ? 1 : 0)

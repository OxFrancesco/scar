// The Titles tab: each over the person's own footage, put in at the playhead or where it's dropped.
import type { Json } from "../../../page/view.ts"
import type { Fill } from "../../room.ts"
import { SIZE, type Tile, footageOf, held, tiles } from "../samples.ts"
import { LONG, TITLES, type Title } from "../titles.ts"

export const titles: Fill = (room, node) => {
  const d = room.desk
  const add = async (t: Title, at: number, track?: string) => {
    // Its letters have to be there, or the core can't measure them.
    if (!await d.letters()) return room.say("The font for titles can't be loaded", "Check the connection and try again.")
    const a = d.core.answer, end = d.view.seconds; if (!a) return; const start = Math.min(Math.max(0, at), Math.max(0, end - 0.5))
    if (!d.cutter.put(t.make(a.width, a.height), start, LONG(t.type), track)) return room.say(`${t.name} can't be added`, d.refused)
    d.glide(Math.min(end - 0.1, start + (t.shows ?? 1.2)))
  }
  const tile = (t: Title): Tile => {
    const long = t.shows ?? 1.6, n = 16
    return {
      name: t.name, also: t.also, seconds: () => LONG(t.type), use: () => add(t, d.time),
      sample: () => ({ film: { size: [...SIZE], fps: 30, clips: [held(footageOf(room), long + 0.2)], layers: [{ ...t.make(SIZE[0], SIZE[1], t.type === "big" || t.type === "counter" || t.type === "words" ? 1.25 : 1.7), exit: "none", start: 0, end: long + 0.2 }] } satisfies Json, times: Array.from({ length: n }, (_, i) => i / (n - 1) * long), still: t.type === "credits" ? 6 : n - 1, seconds: long + 0.6 }),
      over: (u, picture) => picture ? { box: picture, put: () => add(t, d.time) } : u && { box: u.lane(u.t, Math.min(d.view.seconds, u.t + LONG(t.type))), put: () => add(t, u.t, u.track) },
    }
  }
  return tiles(room, node, "Search Titles", [["Titles", TITLES.map(tile)]], () => { const p = footageOf(room); return `${p?.clip.src} ${p?.key} ${d.facts.size}` })
}

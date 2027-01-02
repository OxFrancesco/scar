// The small drawings in places that have nothing in them yet: the same lines as the icons, larger, and each plays once what will happen there. scenes.css moves
// them. Pointing at one plays it again.
import { el } from "../pages/kit.ts"

const card = (x: number, y: number, w: number, h: number, inside = "", more = "") => `<g ${more}><rect class="paper" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>${inside}</g>`
const hills = (x: number, y: number) => `<path d="M${x + 6} ${y + 23}l8-9 7 7 5-5 9 7"/><circle class="dot" cx="${x + 31}" cy="${y + 9}" r="2.5"/>`, play = (x: number, y: number) => `<path class="warm" d="M${x + 18} ${y + 9.5}v11l9.5-5.5Z"/>`, sound = (x: number, y: number) => `<path d="M${x + 10} ${y + 12}v6M${x + 16} ${y + 8}v14M${x + 22} ${y + 11}v8M${x + 28} ${y + 7}v16M${x + 34} ${y + 12}v6"/>`
const DRAWN = {
  // Clips fan out of a pile.
  clips: `${card(58, 30, 44, 30, hills(58, 30), 'class="s-fan s-left"')}${card(58, 30, 44, 30, sound(58, 30), 'class="s-fan s-right"')}${card(58, 26, 44, 30, play(58, 26), 'class="s-fan s-mid"')}<path class="s-floor" d="M40 76h80"/>`,
  // They go down into a timeline.
  lay: `<path class="faint" d="M16 74h128"/><rect class="slot" x="20" y="50" width="120" height="20" rx="5"/>${card(24, 52, 36, 16, "", 'class="s-lay" style="--i:0"')}${card(62, 52, 44, 16, '<path class="warm" d="M81 56.5v7l6-3.5Z"/>', 'class="s-lay" style="--i:1"')}${card(108, 52, 28, 16, "", 'class="s-lay" style="--i:2"')}<path class="warm s-head" d="M24 42v36"/>`,
  // Somebody points at a clip, and it's chosen.
  pick: `${card(14, 36, 36, 24)}${card(54, 36, 52, 24)}<rect class="warm s-chosen" x="54" y="36" width="52" height="24" rx="6"/>${card(110, 36, 36, 24)}<path class="paper s-point" d="M84 50l4.5 16 3.6-6 7-1.4Z"/>`,
  // A shutter, and the picture is kept.
  still: `${card(40, 22, 52, 36, '<path d="M47 50l11-12 9 9 6-6 12 9"/>', 'class="s-kept"')}${card(56, 30, 62, 42, '<path d="M64 62l13-14 10 10 8-8 15 12"/><circle class="dot" cx="103" cy="41" r="3.5"/>')}<rect class="s-flash" x="56" y="30" width="62" height="42" rx="6"/>`,
  // Frames become a file.
  queue: `<g transform="translate(-22 0)">${[0, 1, 2].map((i) => card(18, 37, 28, 20, "", `class="s-frame" style="--i:${i}"`)).join("")}<path class="paper" d="M88 22h28l12 12v36a5 5 0 0 1-5 5H88a5 5 0 0 1-5-5V27a5 5 0 0 1 5-5Z"/><path d="M116 22v8a4 4 0 0 0 4 4h8"/><path class="faint" d="M92 62h27"/><path class="warm s-fill" d="M92 62h27"/><path d="M101 42v10l9-5Z"/></g>`,
  sound: `${Array.from({ length: 17 }, (_, i) => { const h = [6, 14, 24, 16, 34, 44, 28, 18, 38, 50, 32, 22, 40, 26, 14, 20, 8][i]!; return `<path class="s-bar${i === 8 ? " warm" : ""}" style="--i:${i}" d="M${24 + i * 7} ${48 - h / 2}v${h}"/>` }).join("")}`,
  // The three wheels find their places.
  wheels: [34, 80, 126].map((x, i) => `<circle class="paper" cx="${x}" cy="48" r="17"/><path class="faint" d="M${x - 11} 48h22M${x} 37v22"/><circle class="dot s-turn" style="--i:${i}" cx="${x}" cy="48" r="3"/>`).join(""),
  // Looking along a row, and none of them is it.
  search: `${[22, 62, 102].map((x) => card(x, 34, 34, 24)).join("")}<g class="s-look"><circle class="paper" cx="40" cy="44" r="13"/><path class="warm" d="m49.5 53.5 9 9"/></g>`,
  // Where a file was.
  lost: `<rect class="slot" x="46" y="26" width="62" height="42" rx="6"/><path class="faint" d="M54 58l13-14 10 10 8-8 15 12"/><g class="s-look s-near"><circle class="paper" cx="92" cy="56" r="13"/><path class="warm" d="m101.5 65.5 9 9"/></g>`,
} as const
export type SceneName = keyof typeof DRAWN
export const sceneText = (name: SceneName) => `<svg class="scene" viewBox="0 0 160 96" width="160" height="96" aria-hidden="true">${DRAWN[name]}</svg>`
/** What stands where there's nothing yet: what will be there, in a drawing and a few words, and the one thing to do about it. */
export const empty = (name: SceneName, words: string, ...actions: ReadonlyArray<Node | null | undefined>) => {
  const art = el("div", "art"), box = el("div", "empty", art, el("p", "", words), ...actions); art.innerHTML = sceneText(name)
  // It plays again only once it's through, so a pointer that passes back and forth doesn't shake it.
  box.onpointerenter = (e) => { if (e.pointerType === "touch" || art.getAnimations({ subtree: true }).some((a) => a.playState === "running")) return; art.innerHTML = sceneText(name) }; return box
}

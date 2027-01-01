// Puts footage from the media pool or the source viewer into the video, in the seven ways DaVinci Resolve has. The timeline does it, in `page/cutter.ts`.
import type { Bring, Halves, Way, Where } from "../../page/cutter.ts"
import type { Desk } from "../../page/desk.ts"

export type How = Way
/** Part of a file. `at` is where its own playhead stands, for `replace`. A picture has only a length, from 0 to `out`. */
export interface Take { readonly src: string; readonly kind: "video" | "picture" | "sound"; readonly in: number; readonly out: number; readonly at?: number | undefined; readonly seconds: number; readonly sound: boolean; /** Where picture and sound lie when they're marked apart. */ readonly parts?: Halves | undefined; /** All that a subclip has of its file. */ readonly within?: readonly [number, number] | undefined }
export const brings = (all: ReadonlyArray<Take>): ReadonlyArray<Bring> => all.map((t) => t.kind === "picture" ? { src: t.src, seconds: t.out - t.in } : { src: t.src, in: t.in, out: t.out, at: t.at, parts: t.parts, within: t.within })

/** Makes the edit where `where` says, between In and Out of the video, or at the playhead. One change to undo. Says why when it can't be done. */
export const place = (d: Desk, how: How, all: ReadonlyArray<Take>, where: Where = {}): string | undefined => {
  if (!all.length) return "Select a clip in the media pool first."
  return d.cutter.place(brings(how === "replace" || how === "fill" ? all.slice(0, 1) : all), how, where) ? undefined : d.refused || "Cannot apply this edit here."
}
export const NAMES: Readonly<Record<How, string>> = { insert: "Insert", overwrite: "Overwrite", replace: "Replace", top: "Place on top", ripple: "Ripple overwrite", fill: "Fit to fill", append: "Append" }

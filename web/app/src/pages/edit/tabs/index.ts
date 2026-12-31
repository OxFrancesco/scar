import type { Fill } from "../../room.ts"
import { effects } from "./effects.ts"
import { media } from "./media.ts"
import { titles } from "./titles.ts"

/** The tabs on the left of the Edit page, in order. Media, effects and transitions, and titles each have a file here. */
export const TABS: ReadonlyArray<{ readonly name: string; readonly fill: Fill }> = [{ name: "Media", fill: media }, { name: "Effects", fill: effects }, { name: "Titles", fill: titles }]

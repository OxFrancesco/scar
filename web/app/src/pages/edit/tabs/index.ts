import type { Fill } from "../../room.ts"
import { media } from "./media.ts"

/** The tabs on the left of the Edit page, in order. Media, effects and transitions, and titles each have a file here. */
export const TABS: ReadonlyArray<{ readonly name: string; readonly fill: Fill }> = [{ name: "Media", fill: media }]

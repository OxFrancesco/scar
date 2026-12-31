import type { Fill } from "../../room.ts"
import { effects } from "./effects.ts"
import { key } from "./key.ts"
import { sound } from "./sound.ts"
import { titles } from "./titles.ts"
import { transition } from "./transition.ts"

/** The parts of the inspector, from top to bottom. Each has a file here. */
export const PARTS: ReadonlyArray<Fill> = [titles, transition, sound, key, effects]

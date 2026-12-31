import type { Fill } from "../../room.ts"
import { effects } from "./effects.ts"
import { key } from "./key.ts"
import { keys } from "./keys.ts"
import { letters } from "./letters.ts"
import { sound } from "./sound.ts"
import { titles } from "./titles.ts"
import { transform } from "./transform.ts"
import { transition } from "./transition.ts"

/** The parts of the inspector, from top to bottom. Each has a file here. */
export const PARTS: ReadonlyArray<Fill> = [titles, letters, transform, keys, transition, sound, key, effects]

import type { Fill } from "../../room.ts"
import { keys } from "./keys.ts"
import { letters } from "./letters.ts"
import { transform } from "./transform.ts"

/** The parts of the inspector, from top to bottom. Each has a file here. */
export const PARTS: ReadonlyArray<Fill> = [letters, transform, keys]

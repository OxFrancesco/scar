// The Deliver page: what the finished video should be on the left, and on the right the exports that wait, run and are done.
import type { Page } from "../room.ts"
import { list } from "./list.ts"
import { settings } from "./settings.ts"

export const deliver: Page = { id: "deliver", name: "Deliver", left: settings, side: list }

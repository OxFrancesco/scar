// The pages of the studio, in the order of the work. A page without a slot leaves that place to the picture, and without `below` the timeline stays.
import { colour } from "./colour/index.ts"
import { deliver } from "./deliver/index.ts"
import { edit } from "./edit/index.ts"
import type { Page, PageId } from "./room.ts"
import { sound } from "./sound/index.ts"

export const PAGES: ReadonlyArray<Page> = [edit, colour, sound, deliver]
export const pageOf = (id: PageId): Page => PAGES.find((p) => p.id === id) ?? edit

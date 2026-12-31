// What a page of the studio is, and what it gets to work with. The editor has several, as a cutting room has: Edit, Colour, Sound and Deliver. Each has a
// folder of its own here and fills slots around the picture. `ui/App.ts` puts them in place on wide screens; smaller ones have the Edit page alone.
import type { Step } from "../../../core/core.ts"
import type { Desk } from "../page/desk.ts"
import type { Line } from "../services/Stage.ts"
import type { EarsCalls, StageCalls } from "../stage/protocol.ts"
import type { Can, Order } from "../services/Export.ts"
import type { Queue } from "../services/Queue.ts"
import type { Pool } from "../services/Pool.ts"
import type { Smalls } from "../page/smalls.ts"

export type PageId = "edit" | "colour" | "sound" | "deliver"
/** `left` stands beside the picture, `side` on its right, and `below` takes the place of the timeline. `source` is a second picture before the first one,
 *  as wide as it, while the element has the class `open`. */
export type SlotId = "left" | "source" | "side" | "below"

export interface Room {
  /** The open video: its timeline (`view`), the playhead, what's chosen, and every change (`edit`, or `begin`, `live` and `commit` while something is held). */
  readonly desk: Desk
  /** The workers for pictures and for sound. */
  readonly pictures: Line<StageCalls>
  readonly ears: Line<EarsCalls>
  /** Lets the person choose files and adds them to the timeline, as the Add panel does. */
  readonly add: (kind: "video" | "music" | "picture" | "transcript" | "any") => void
  /** Every file of the project, also what the video doesn't show, and small pictures of them. */
  readonly pool: Pool
  readonly smalls: Smalls
  /** Exports, one after the other, and what can be exported here at a size. */
  readonly queue: Queue
  readonly can: (width: number, height: number, fps: number) => Promise<Can>
  /** Lets the person choose a colour table, a .cube file, and keeps it with the video. Gives its name in the timeline, or nothing. */
  readonly table: () => Promise<string | undefined>
  /** Goes to another page. */
  readonly go: (page: PageId) => void
  /** Fetches what the core asked for with a change, such as a font that's installed on this computer. False when none of it can be had. */
  readonly bring?: (names: ReadonlyArray<string>) => Promise<boolean>
  /** Says that something went wrong, in plain words. */
  readonly say: (title: string, words: string) => void
  /** Takes in something that was made here, such as a recording: what it's called in the timeline, and the step that has to go along with the one that uses it. */
  readonly keep: (file: File) => Promise<{ readonly src: string; readonly known: Step } | undefined>
  /** What an export of this height would be. */
  readonly order: (height: number, draft?: boolean) => Order | undefined
}
/** Fills an element and gives back what empties it again. It draws itself and listens to `room.desk.on`. */
export type Fill = (room: Room, node: HTMLElement) => () => void
export interface Page { readonly id: PageId; readonly name: string; readonly left?: Fill; readonly source?: Fill; readonly side?: Fill; readonly below?: Fill }

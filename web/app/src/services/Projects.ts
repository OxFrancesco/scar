// The person's videos: the timeline as `scar` reads it, and which footage it uses. Here they live on the device.
import { Context, Effect, Layer, type Stream } from "effect"
import type { Facts, Happened } from "../../../core/core.ts"
import type { Ref } from "./Footage.ts"
import type { Problem } from "./Problem.ts"
import * as Store from "./Store.ts"

export interface Used { readonly ref: Ref; /** What was in it, so the timeline opens also while the file isn't here. */ readonly facts: Facts }
export interface Project {
  readonly id: string; readonly name: string; readonly changed: number; readonly seconds: number
  /** The timeline, as text. The same file works for `scar`, here and in the cloud. */
  readonly timeline: string
  /** By the name the timeline uses. */
  readonly files: Readonly<Record<string, Used>>
  /** Small files the timeline names: transcripts. */
  readonly texts: Readonly<Record<string, Uint8Array>>
  /** Where the playhead stood. */
  readonly at: number
  readonly poster?: Blob | undefined
}
export type Summary = Pick<Project, "id" | "name" | "changed" | "seconds" | "poster">
export type Saved = { readonly conflict?: { readonly text: string } | undefined } | void
interface Shape {
  readonly list: Effect.Effect<ReadonlyArray<Summary>, Problem>
  readonly open: (id: string) => Effect.Effect<Project | undefined, Problem>
  readonly save: (p: Project) => Effect.Effect<Saved, Problem>
  /** What was done to it, so that it can be taken back also after the page was closed. An entry with a number that's there already replaces that one. */
  readonly past: (id: string) => Effect.Effect<ReadonlyArray<Happened>, Problem>
  readonly keepPast: (id: string, log: ReadonlyArray<Happened>, all?: ReadonlyArray<Happened>) => Effect.Effect<void, Problem>
  /** Gives back the project, so that it can be saved again. */
  readonly remove: (id: string) => Effect.Effect<Project | undefined, Problem>
  readonly canRemove?: boolean
  /** Names a brand new project before saving it for the first time. */
  readonly newId?: (name: string) => Effect.Effect<string, Problem>
  /** Emits the updated project whenever somebody else (such as an agent) changes it on disk. */
  readonly watch?: (id: string) => Stream.Stream<Project>
}
export class Projects extends Context.Service<Projects, Shape>()("scar/Projects") {}
export const ProjectsHere = Layer.succeed(Projects, Projects.of({
  canRemove: true,
  list: Store.all<Project>("projects").pipe(Effect.map((all) => all.sort((a, b) => b.changed - a.changed))),
  open: (id) => Store.get<Project>("projects", id),
  save: Effect.fn("Projects.save")(function* (p: Project) { yield* Store.put("projects", p); yield* Effect.promise(async () => { await navigator.storage?.persist?.() }).pipe(Effect.ignore) }),
  past: (id) => Store.past<{ what: Happened }>(id).pipe(Effect.map((all) => all.map((r) => r.what))),
  keepPast: (id, log) => log.length ? Store.putAll("past", log.map((what) => ({ id, n: what.n, what }))) : Effect.void,
  remove: Effect.fn("Projects.remove")(function* (id: string) { yield* Store.removePast(id); const p = yield* Store.get<Project>("projects", id); yield* Store.remove("projects", id); return p }),
}))

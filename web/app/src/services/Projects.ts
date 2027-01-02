// The person's videos: the timeline as `scar` reads it, and which footage it uses. Here they live on the device. A project is a name that some of them share,
// with their clips. On a computer it's the folder they lie in.
import { Context, Effect, Layer, type Stream } from "effect"
import type { Facts, Happened } from "../../../core/core.ts"
import type { Ref } from "./Footage.ts"
import { type Problem, problem } from "./Problem.ts"
import * as Store from "./Store.ts"

export interface Used { readonly ref: Ref; /** What was in it, so the timeline opens also while the file isn't here. */ readonly facts: Facts }
/** The project that a video belongs to. */
export interface Group { readonly id: string; readonly name: string }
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
  /** Videos from before there were projects have none. Each of them is a project of its own. */
  readonly in?: Group | undefined
  /** The sums of files that were in its media pool once. What a sister of it has comes along by itself, and only once. */
  readonly had?: ReadonlyArray<string> | undefined
}
export const groupOf = (p: Pick<Project, "id" | "name" | "in">): Group => p.in ?? { id: p.id, name: p.name }
export const videoOf = (p: Pick<Project, "name" | "in">) => p.in ? p.name : "Video 1"
/** What a file made from it is called: a video that nobody named goes by its project. */
export const titleOf = (p: Pick<Project, "id" | "name" | "in">) => { const v = videoOf(p), n = /^Video (\d+)$/.exec(v)?.[1]; return !n ? v : n === "1" ? groupOf(p).name : `${groupOf(p).name} ${n}` }
/** How a video was at some moment. Without a name the page kept it by itself. */
export interface Version { readonly at: number; readonly name: string; readonly text: string; readonly seconds: number }
/** All there was of a project that was deleted, until nobody can want it back. */
export interface Removed { readonly project: Project; readonly past: ReadonlyArray<{ readonly id: string; readonly n: number; readonly what: Happened }>; readonly versions: ReadonlyArray<Version> }
export type Summary = Pick<Project, "id" | "name" | "changed" | "seconds" | "poster" | "in">
export type Saved = { readonly conflict?: { readonly text: string } | undefined } | void
interface Shape {
  readonly list: Effect.Effect<ReadonlyArray<Summary>, Problem>
  readonly open: (id: string) => Effect.Effect<Project | undefined, Problem>
  readonly save: (p: Project) => Effect.Effect<Saved, Problem>
  /** What was done to it, so that it can be taken back also after the page was closed. An entry with a number that's there already replaces that one. */
  readonly past: (id: string) => Effect.Effect<ReadonlyArray<Happened>, Problem>
  readonly keepPast: (id: string, log: ReadonlyArray<Happened>, all?: ReadonlyArray<Happened>) => Effect.Effect<void, Problem>
  /** Gives back all of it, for `back`. */
  readonly remove: (id: string) => Effect.Effect<Removed | undefined, Problem>
  /** Puts one that was removed back as it was. */
  readonly back: (r: Removed) => Effect.Effect<void, Problem>
  readonly canRemove?: boolean
  /** Gives it another name, and says what it goes by from now on. */
  readonly rename: (id: string, name: string) => Effect.Effect<string, Problem>
  /** Says which project it belongs to, and what that's called. */
  readonly join?: (id: string, to: Group) => Effect.Effect<void, Problem>
  /** The one project there is, where it's a folder. */
  readonly home?: Effect.Effect<Group, Problem>
  /** Makes a second one like it. It uses the same footage. */
  readonly duplicate: (id: string, name: string) => Effect.Effect<string, Problem>
  readonly versions: (id: string) => Effect.Effect<ReadonlyArray<Version>, Problem>
  readonly keepVersions: (id: string, all: ReadonlyArray<Version>) => Effect.Effect<void, Problem>
  /** Names a brand new project before saving it for the first time. */
  readonly newId?: (name: string) => Effect.Effect<string, Problem>
  /** Emits the updated project whenever somebody else (such as an agent) changes it on disk. */
  readonly watch?: (id: string) => Stream.Stream<Project>
}
export class Projects extends Context.Service<Projects, Shape>()("scar/Projects") {}
/** Does something to a project that no tab has open. One that has it would save it again as it was, or lose what's done here. */
const alone = <A>(id: string, does: string, f: Effect.Effect<A, Problem>): Effect.Effect<A, Problem> => !navigator.locks ? f : Effect.callback<A, Problem>((resume) => {
  void navigator.locks.request(`scar ${id}`, { ifAvailable: true }, async (l) => { if (!l) { resume(Effect.fail(problem("This video is open in another tab", `${does} there, or close that tab first.`))); return } resume(await Effect.runPromiseExit(f)) })
})
export const ProjectsHere = Layer.succeed(Projects, Projects.of({
  canRemove: true,
  list: Store.all<Project>("projects").pipe(Effect.map((all) => all.sort((a, b) => b.changed - a.changed))),
  open: (id) => Store.get<Project>("projects", id),
  save: Effect.fn("Projects.save")(function* (p: Project) { yield* Store.put("projects", p); yield* Effect.promise(async () => { await navigator.storage?.persist?.() }).pipe(Effect.ignore) }),
  past: (id) => Store.past<{ what: Happened }>(id).pipe(Effect.map((all) => all.map((r) => r.what))),
  rename: Effect.fn("Projects.rename")(function* (id: string, name: string) { yield* alone(id, "Rename it", Store.update<Project>("projects", id, (p) => ({ ...p, name, in: groupOf(p) }))); return id }),
  join: Effect.fn("Projects.join")(function* (id: string, to: Group) { yield* alone(id, "Rename the project", Store.update<Project>("projects", id, (p) => ({ ...p, name: videoOf(p), in: to }))) }),
  duplicate: Effect.fn("Projects.duplicate")(function* (id: string, name: string) { const p = yield* Store.get<Project>("projects", id); if (!p) return yield* problem("This video isn't here", "It was deleted, or made in another browser."); const next = crypto.randomUUID(); yield* Store.put("projects", { ...p, id: next, name, in: groupOf(p), changed: Date.now() }); return next }),
  versions: (id) => Store.get<{ all: ReadonlyArray<Version> }>("versions", id).pipe(Effect.map((r) => r?.all ?? [])),
  keepVersions: (id, all) => Store.put("versions", { id, all }),
  keepPast: (id, log) => log.length ? Store.putAll("past", log.map((what) => ({ id, n: what.n, what }))) : Effect.void,
  remove: Effect.fn("Projects.remove")(function* (id: string) {
    return yield* alone(id, "Delete it", Effect.gen(function* () {
      const project = yield* Store.get<Project>("projects", id); if (!project) return undefined
      const past = yield* Store.past<Removed["past"][number]>(id), versions = (yield* Store.get<{ all: ReadonlyArray<Version> }>("versions", id))?.all ?? []
      yield* Store.remove("projects", id); yield* Store.removePast(id); yield* Store.remove("versions", id); return { project, past, versions }
    }))
  }),
  back: Effect.fn("Projects.back")(function* (r: Removed) { yield* Store.putAll("past", r.past); if (r.versions.length) yield* Store.put("versions", { id: r.project.id, all: r.versions }); yield* Store.put("projects", r.project) }),
}))

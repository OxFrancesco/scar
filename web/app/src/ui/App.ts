// The page: the videos on this device, and the editor with its panels. What changes many times a second is drawn by the mounts in page/.
import { diamond, hand } from "../pages/hand/index.ts"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { Button as KitButton, Drawer, Popover } from "effect/ui/kit"
import { Pc } from "../../../core/pc.ts"
import { Act, act } from "../page/acts.ts"
import { Bench, type Part, type Size, isOpen } from "../page/lanes.ts"
import { clock, picture, ticking } from "../page/picture.ts"
import { TextPage } from "../page/text.ts"
import { keysOf } from "../page/keys.ts"
import { command, listen, written } from "../pages/commands.ts"
import { button as kitButton } from "../pages/kit.ts"
import { graderOf } from "../pages/colour/grader.ts"
import { inMedia, showTab } from "../pages/edit/index.ts"
import { PAGES, pageOf } from "../pages/index.ts"
import { type Doing, exporting, projectMenu, videoMenu } from "../pages/projects.ts"
import type { Room } from "../pages/room.ts"
import { Export, ExportHere, type Ready } from "../services/Export.ts"
import { type Chosen, Footage, FootageHere, type Kind } from "../services/Footage.ts"
import { Nobody } from "../services/Later.ts"
import { PcLayers } from "../services/Pc.ts"
import { Fix, Problem, size as bytesOf } from "../services/Problem.ts"
import { groupOf, type Project, Projects, ProjectsHere, type Removed, videoOf } from "../services/Projects.ts"
import { itemsOf } from "../services/Pool.ts"
import { Stage } from "../services/Stage.ts"
import { type Facts, Studio } from "../services/Studio.ts"
import { Words, WordsHere } from "../services/Words.ts"
import { type Icon, IconOf, iconText } from "./icons.ts"
import { film } from "./film.ts"
import { type SceneName, empty, sceneText } from "./scenes.ts"
import { Action, Button, Field, Pick, Place, RadioCards, Slider, Switch } from "./kit.ts"

/** Present when `scar edit` serves this page from the user's computer. Consumes `#key=` before `init` reads the hash. */
const pc = Pc.connect()
/** There the folder is the project, and what's listed are its videos. */
const HOME = pc ? "Videos" : "Projects", NEW = pc ? "New video" : "New project"

// ---- what the page knows

const Spot = Schema.Literals(["top", "center", "bottom"])
const Voice = Schema.Literals(["fast", "better"]), Fetching = Schema.NullOr(Schema.Struct({ bytes: Schema.Number, of: Schema.Number }))
const FactsModel = Schema.Struct({
  id: Schema.String, name: Schema.String, video: Schema.String, project: Schema.String, group: Schema.String, empty: Schema.Boolean, speech: Schema.Boolean, seconds: Schema.Number, sel: Schema.Literals(["none", "clip", "layer", "music", "audio", "words", "cut"]), word: Schema.String, single: Schema.Boolean, clips: Schema.Number, zoomed: Schema.Boolean,
  playing: Schema.Boolean, canUndo: Schema.Boolean, canRedo: Schema.Boolean, layer: Schema.NullOr(Schema.Struct({ id: Schema.String, kind: Schema.Literals(["title", "picture", "captions", "other"]), text: Schema.String, at: Spot, seconds: Schema.Number })),
  voice: Schema.Number, music: Schema.Number, song: Schema.String, duck: Schema.Boolean, captions: Schema.Boolean, look: Schema.Number, place: Spot, canCaption: Schema.Boolean, missing: Schema.Array(Schema.String), asks: Schema.Boolean, width: Schema.Number, height: Schema.Number, fps: Schema.Number, refused: Schema.String, saved: Schema.Boolean, canWrite: Schema.Boolean, unwritten: Schema.NullOr(Schema.Struct({ model: Voice, until: Schema.Number })),
})
const Video = Schema.Struct({ id: Schema.String, name: Schema.String, seconds: Schema.Number, poster: Schema.String })
/** A card of the start page: a project with its videos, the newest first. */
const Card = Schema.Struct({ id: Schema.String, name: Schema.String, when: Schema.String, videos: Schema.Array(Video) })
const Notice = Schema.Struct({ title: Schema.String, words: Schema.String, fix: Fix, undo: Schema.Boolean })
const Panel = Schema.Literals(["add", "sound", "captions", "words", "layer", "export"])
type Panel = typeof Panel.Type
const PageIds = Schema.Literals(["edit", "colour", "sound", "deliver"])
const Making = UiSchema.TaggedEnum({ Choosing: {}, Running: { part: Schema.Number, speed: Schema.Number }, Finished: { bytes: Schema.Number, name: Schema.String, folder: Schema.String } })
const Model = Schema.Struct({
  screen: Schema.Literals(["videos", "opening", "gathering", "editor"]), videos: Schema.NullOr(Schema.Array(Card)), /** The video that somebody pressed and that's on its way. */ coming: Schema.String, facts: Schema.NullOr(FactsModel), size: Schema.Literals(["phone", "fold", "wide"]), /** The page of the studio that's open. Only wide screens have more than Edit. */ page: PageIds,
  panel: Schema.NullOr(Panel), /** The panel that was open last. It keeps its contents while it goes. */ last: Panel, all: Schema.Boolean, lanes: Schema.Boolean, float: Schema.NullOr(Schema.Struct({ x: Schema.Number, y: Schema.Number })), notice: Schema.NullOr(Notice), gathering: Schema.NullOr(Schema.Struct({ name: Schema.String, missing: Schema.Array(Schema.String) })),
  /** A title was just made: its panel opens as soon as it's chosen. */
  naming: Schema.Boolean, height: Schema.Number, draft: Schema.Boolean, making: Making, models: Schema.Array(Schema.Struct({ id: Voice, bytes: Schema.Number, here: Schema.Boolean, note: Schema.String })), voice: Voice, /** What's said is being written down. */ writing: Schema.NullOr(Schema.Struct({ loading: Fetching, part: Schema.Number })), sliding: Schema.NullOr(Schema.Struct({ of: Schema.Literals(["voice", "music"]), at: Schema.Number })), over: Schema.Boolean,
})
type Model = typeof Model.Type

const Files = Schema.Array(Schema.Any as Schema.Codec<Chosen>)
const Message = UiSchema.TaggedEnum({
  LoadedVideos: { videos: Schema.Array(Card) }, PressedNew: { beside: Schema.NullOr(Schema.String) }, ChangedFacts: { facts: FactsModel }, ChangedSize: { size: Model.fields.size }, PressedOpen: {}, PressedVideo: { id: Schema.String }, PressedRemove: { ids: Schema.Array(Schema.String), name: Schema.String }, PressedBack: {}, DroppedFiles: { files: Files }, DraggedOver: { over: Schema.Boolean },
  Opened: { id: Schema.String }, NeedsFiles: { name: Schema.String, missing: Schema.Array(Schema.String) }, ChoseNothing: {}, Failed: { title: Schema.String, words: Schema.String, fix: Fix }, FailedOpen: { title: Schema.String, words: Schema.String, fix: Fix }, Removed: { name: Schema.String, /** What's open instead, when it was the open one. */ next: Schema.NullOr(Schema.String) },
  Acted: { act: Act }, PickedPage: { page: PageIds }, OpenedPanel: { panel: Panel }, ClosedPanel: {}, PressedAdd: { kind: Schema.Literals(["video", "music", "picture", "transcript"]) }, ToggledCuts: {}, ToggledLanes: { open: Schema.Boolean }, Floated: { at: Model.fields.float },
  Slid: { of: Schema.Literals(["voice", "music"]), at: Schema.Number, done: Schema.Boolean }, PickedHeight: { height: Schema.Number }, PickedDraft: { draft: Schema.Boolean }, PressedExport: {}, Progressed: { part: Schema.Number, speed: Schema.Number }, Exported: { bytes: Schema.Number, name: Schema.String, folder: Schema.String }, PressedStop: {}, PressedSave: {}, PressedShare: {},
  LoadedModels: { models: Schema.Array(Schema.Struct({ id: Voice, bytes: Schema.Number, here: Schema.Boolean, note: Schema.String })) }, PickedVoice: { voice: Voice }, PressedWrite: { voice: Voice }, HeardMore: { loading: Fetching, part: Schema.Number }, HeardAll: {}, PressedQuiet: {},
  PressedFix: {}, ClosedNotice: {}, ClosedVideo: {}, Did: {},
})
type Message = typeof Message.Type

// ---- what it asks for

const failed = (p: Problem) => Message.Failed({ title: p.title, words: p.words, fix: p.fix }), failedOpen = (p: Problem) => Message.FailedOpen({ title: p.title, words: p.words, fix: p.fix })
const WHEN = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }), DAY = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
const whenOf = (t: number) => { const days = Math.round((new Date(new Date().toDateString()).getTime() - new Date(new Date(t).toDateString()).getTime()) / 864e5), s = days < 2 ? DAY.format(-days, "day") : WHEN.format(t); return s[0]!.toUpperCase() + s.slice(1) }
const opened = (o: { readonly open: string } | { readonly gathering: { readonly name: string; readonly missing: ReadonlyArray<string> } }) => "open" in o ? Message.Opened({ id: o.open }) : o.gathering.missing.length ? Message.NeedsFiles(o.gathering) : Message.ChoseNothing()
const KINDS = Schema.Literals(["video", "music", "picture", "transcript", "any"])

/** Lets the browser lead from one screen to the next: the poster that was pressed grows into the viewer, and shrinks back into its card. */
const arrive = (m: Message): Effect.Effect<Message> => !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden || (m._tag !== "Opened" && m._tag !== "LoadedVideos") ? Effect.succeed(m) : Effect.callback<Message>((resume) => {
  const there = m._tag === "Opened" ? `.app[data-video="${m.id}"] .stage` : ".videos .card, .videos .film", was = document.querySelector(there); if (was) return resume(Effect.succeed(m))
  const v = document.startViewTransition(async () => { resume(Effect.succeed(m)); for (let i = 0; i < 60 && !document.querySelector(there); i++) await new Promise((r) => setTimeout(r, 5)) }); void v.finished.catch(() => {}); v.ready.catch(() => {})
})

const posters = new Map<string, string>()
class LoadVideos extends Command.Service<LoadVideos>()("scar/LoadVideos", { success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const projects = yield* Projects
    return () => projects.list.pipe(Effect.match({ onFailure: failed, onSuccess: (all) => { for (const u of posters.values()) URL.revokeObjectURL(u); posters.clear();
      const cards = new Map<string, { id: string; name: string; when: string; videos: Array<typeof Video.Type> }>()
      // In a folder every timeline has a card. Elsewhere the videos of a project share one.
      for (const p of all) { const u = p.poster ? URL.createObjectURL(p.poster) : "", g = pc ? { id: p.id, name: p.name } : groupOf(p); if (u) posters.set(p.id, u); let k = cards.get(g.id); if (!k) cards.set(g.id, k = { ...g, when: whenOf(p.changed), videos: [] }); k.videos.push({ id: p.id, name: pc ? p.name : videoOf(p), seconds: p.seconds, poster: u }) }
      return Message.LoadedVideos({ videos: [...cards.values()] }) } }))
  }))
}
class OpenFiles extends Command.Service<OpenFiles>()("scar/OpenFiles", { args: { files: Schema.NullOr(Files), more: Schema.Boolean }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const studio = yield* Studio, footage = yield* Footage
    return ({ files, more }) => (files ? Effect.succeed(files) : footage.choose(more ? "any" : "video", true)).pipe(Effect.flatMap((f) => !f.length ? Effect.succeed(Message.ChoseNothing()) : (more ? studio.gather(f) : studio.start(f)).pipe(Effect.map(opened))), Effect.catch((p) => Effect.succeed(failedOpen(p))), Effect.flatMap(arrive))
  }))
}
/** A video that can't be opened leaves the one that's being worked on where it is. */
const stayed = (studio: { readonly working: () => string | undefined }) => (p: Problem) => studio.working() ? failed(p) : failedOpen(p)
class OpenVideo extends Command.Service<OpenVideo>()("scar/OpenVideo", { args: { id: Schema.String }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const studio = yield* Studio; return ({ id }) => studio.open(id).pipe(Effect.match({ onSuccess: opened, onFailure: stayed(studio) }), Effect.flatMap(arrive)) }))
}
class NewVideo extends Command.Service<NewVideo>()("scar/NewVideo", { args: { beside: Schema.NullOr(Schema.String) }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const studio = yield* Studio; return ({ beside }) => studio.fresh(beside).pipe(Effect.match({ onSuccess: opened, onFailure: stayed(studio) }), Effect.flatMap(arrive)) }))
}
class CloseVideo extends Command.Service<CloseVideo>()("scar/CloseVideo", { success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const studio = yield* Studio; return () => studio.close.pipe(Effect.as(Message.ClosedVideo())) }))
}
let gone: ReadonlyArray<Removed> = []
class RemoveVideo extends Command.Service<RemoveVideo>()("scar/RemoveVideo", { args: { ids: Schema.Array(Schema.String), name: Schema.String, back: Schema.Boolean }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const projects = yield* Projects, footage = yield* Footage, exports = yield* Export, studio = yield* Studio
    // What the last one used goes for good once the next one is deleted.
    const clear = Effect.gen(function* () { const all = gone.map((g) => g.project); gone = []; if (!all.length) return; if (exports.kept) for (const p of all) yield* exports.kept.clear(p.id); const used = new Set((yield* projects.list).flatMap((x) => Object.values((x as Project).files ?? {}).map((u) => u.ref.sum))); for (const u of all.flatMap((p) => Object.values(p.files))) if (!used.has(u.ref.sum)) { used.add(u.ref.sum); yield* footage.remove(u.ref) } }).pipe(Effect.ignore)
    return ({ ids, name, back }) => (back ? Effect.gen(function* (): Effect.fn.Return<Message, Problem> { for (const g of gone) yield* projects.back(g); gone = []; return Message.ClosedVideo() }) : Effect.gen(function* (): Effect.fn.Return<Message, Problem> { yield* clear; const went: Removed[] = []
      // The one that's open makes room for another of its project first.
      const all = yield* projects.list, on = studio.opened(), mine = all.find((p) => p.id === on), other = on && ids.includes(on) ? all.find((p) => !ids.includes(p.id) && mine && groupOf(p).id === groupOf(mine).id) : undefined; if (other) yield* studio.open(other.id)
       for (const id of ids) { const r = yield* projects.remove(id).pipe(Effect.tapError(() => Effect.forEach(went, projects.back))); if (r) went.push(r) } gone = went; return Message.Removed({ name, next: other?.id ?? null }) })).pipe(Effect.catch((p) => Effect.succeed(failed(p))))
  }))
}
class AddFiles extends Command.Service<AddFiles>()("scar/AddFiles", { args: { kind: KINDS, files: Schema.NullOr(Files), found: Schema.Boolean }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const studio = yield* Studio, footage = yield* Footage
    return ({ kind, files, found }) => (files ? Effect.succeed(files) : footage.choose(kind as Kind, found)).pipe(Effect.flatMap((f) => f.length ? found ? studio.found(f) : studio.add(f) : Effect.void), Effect.match({ onSuccess: () => Message.Did(), onFailure: failed }))
  }))
}
class AllowFiles extends Command.Service<AllowFiles>()("scar/AllowFiles", { success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const studio = yield* Studio; return () => studio.allow.pipe(Effect.match({ onSuccess: () => Message.Did(), onFailure: failed })) }))
}
class DoAct extends Command.Service<DoAct>()("scar/DoAct", { args: { act: Act }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const studio = yield* Studio; return ({ act: a }) => Effect.gen(function* () {
    const d = studio.now()?.desk; if (!d) return Message.Did()
    // Written things need their font first. It comes by itself after a video opens, so this rarely waits.
    if ((a._tag === "Title" || a._tag === "Captions") && !(yield* Effect.promise(d.letters))) return Message.Failed({ title: "The font didn't load", words: "Check your connection, then try again. Your cuts are saved.", fix: "none" })
    act(d, a); return Message.Did()
  }) }))
}
let ready: Ready | undefined
class RunExport extends Command.Service<RunExport>()("scar/RunExport", { args: { height: Schema.Number, draft: Schema.Boolean }, success: Message, mode: "switch", stream: true }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const studio = yield* Studio
    return ({ height, draft }) => Stream.callback<Message>(Effect.fnUntraced(function* (queue) {
      let told = 0
      yield* studio.export(height, (p) => { if (performance.now() - told > 200) { told = performance.now(); Queue.offerUnsafe(queue, Message.Progressed({ part: p.part, speed: p.speed })) } }, draft).pipe(Effect.match({ onSuccess: (r) => { ready = r; return Message.Exported({ bytes: r.bytes, name: r.name, folder: r.folder ?? "" }) }, onFailure: failed }), Effect.flatMap((m) => Queue.offer(queue, m)), Effect.andThen(Queue.end(queue)))
    }))
  }))
}
class LoadModels extends Command.Service<LoadModels>()("scar/LoadModels", { success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const words = yield* Words; return () => words.models.pipe(Effect.map((models) => Message.LoadedModels({ models: models.map((m) => ({ id: m.id, bytes: m.bytes, here: m.here, note: m.note ?? "" })) }))) }))
}
class RunWrite extends Command.Service<RunWrite>()("scar/RunWrite", { args: { voice: Voice }, success: Message, mode: "switch", stream: true }) {
  static readonly layer = this.toLayer(Effect.gen(function* () {
    const studio = yield* Studio
    return ({ voice }) => studio.write(voice).pipe(Stream.map((h): Message => "loading" in h ? Message.HeardMore({ loading: h.loading, part: 0 }) : Message.HeardMore({ loading: null, part: h.part })), Stream.concat(Stream.succeed<Message>(Message.HeardAll())), Stream.catch((p) => Stream.succeed<Message>(failed(p))))
  }))
}
class HandOver extends Command.Service<HandOver>()("scar/HandOver", { args: { share: Schema.Boolean }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function* () { const out = yield* Export; return ({ share }) => (ready ? share ? out.share(ready) : out.save(ready) : Effect.void).pipe(Effect.as(Message.Did())) }))
}

// ---- the parts that draw themselves

const MountPart = Mount.makeStream("scar/Part", { args: { part: Schema.Literals(["track", "all", "roller", "handle"]), size: Model.fields.size, speech: Schema.Boolean } }, (node: HTMLElement, { part, size, speech }) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) { const now = (yield* Studio).now(); if (!now) return; const b = benchOf(now, size, speech, (open) => Queue.offerUnsafe(queue, Message.ToggledLanes({ open }))); yield* Effect.acquireRelease(Effect.sync(() => b.attach(part as Part, node)), (off) => Effect.sync(off)); yield* Effect.never })))
const benches = new WeakMap<object, Map<string, Bench>>()
/** The parts of one timeline share a bench, so that the overview knows what the track shows. */
const benchOf = (now: NonNullable<ReturnType<Studio["Service"]["now"]>>, size: Size, speech: boolean, said: (open: boolean) => void) => { let m = benches.get(now.desk); if (!m) benches.set(now.desk, m = new Map()); const k = `${size} ${speech}`; let b = m.get(k); if (!b) m.set(k, b = new Bench(now.desk, now.smalls, size, speech, (o) => said(o))); return b }
const MountPicture = Mount.makeStream("scar/Picture", { args: {} }, (node: HTMLElement) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) { const stage = yield* Stage, now = (yield* Studio).now(); if (now) yield* Effect.acquireRelease(Effect.sync(() => picture(now.desk, stage.pictures, node, (id) => node.closest(".app.hand") && now.desk.layer(id)?.kind !== "captions" ? void node.closest(".app")!.dispatchEvent(new Event("scar-edit")) : void Queue.offerUnsafe(queue, Message.OpenedPanel({ panel: now.desk.layer(id)?.kind === "captions" ? "captions" : "layer" })))), (off) => Effect.sync(off)); yield* Effect.never })))
/** The studio's keys while a page is open, and those that go to another. */
const MountKeys = Mount.makeStream("scar/Keys", { args: { page: PageIds } }, (_node: HTMLElement, { page }) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) {
    const d = (yield* Studio).now()?.desk, go = (p: typeof page) => () => void Queue.offerUnsafe(queue, Message.PickedPage({ page: p }))
    yield* Effect.acquireRelease(Effect.sync(() => [listen(() => page, () => d?.busy ?? false), ...PAGES.map((p) => command(`page.${p.id}`, go(p.id))), command("page.media", () => { showTab("Media"); go("edit")() }), command("media.bin", inMedia("media.bin")), command("media.import", () => void Queue.offerUnsafe(queue, Message.PressedAdd({ kind: "video" }))), ...(d ? [keysOf(d, { act: (act) => void Queue.offerUnsafe(queue, Message.Acted({ act })) })] : [])]), (offs) => Effect.sync(() => { for (const off of offs) off() })); yield* Effect.never
  })))
/** What pages and tools get to work with, while a video is open. */
const roomOf = Effect.fnUntraced(function* (tell: (m: Message) => void) {
  const stage = yield* Stage, studio = yield* Studio, now = studio.now(); if (!now) return undefined
  const room: Room = { desk: now.desk, pictures: stage.pictures, ears: stage.ears, pool: studio.pool((p) => tell(failed(p))), smalls: now.smalls, queue: studio.queue()!, can: studio.can, add: (kind) => tell(kind === "any" ? Message.PressedAdd({ kind: "video" }) : Message.PressedAdd({ kind })), go: (page) => tell(Message.PickedPage({ page })), bring: studio.bring, say: (title, words) => tell(Message.Failed({ title, words, fix: "none" })), order: (height, draft) => studio.order(height, draft), table: () => Effect.runPromise(studio.table.pipe(Effect.catch((p: Problem) => Effect.sync(() => { tell(failed(p)); return undefined })))), keep: (file) => Effect.runPromise(studio.keep(file).pipe(Effect.catch((p) => Effect.sync(() => { tell(failed(p)); return undefined })))) }
  return room
})
/** A slot of a page, which fills itself: `pages/room.ts` says how. */
const MountSlot = Mount.makeStream("scar/Slot", { args: { page: PageIds, slot: Schema.Literals(["left", "source", "side", "below"]) } }, (node: HTMLElement, { page, slot }) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) {
    const fill = pageOf(page)[slot], tell = (m: Message) => void Queue.offerUnsafe(queue, m), room = yield* roomOf(tell); if (!room || !fill) return
    // Looking at the picture without its grades works on every page, also before the Colour page was opened.
    graderOf(room); yield* Effect.acquireRelease(Effect.sync(() => fill(room, node)), // Nobody holds on to something on a page that's gone.
      (off) => Effect.sync(() => { room.desk.putBack(); off(); node.replaceChildren() })); yield* Effect.never
  })))
/** The tools of a small screen. */
const MountHand = Mount.makeStream("scar/Hand", { args: { captions: Schema.Boolean, words: Schema.Boolean, speech: Schema.Boolean, cuts: Schema.Boolean } }, (node: HTMLElement, { captions, words, speech, cuts }) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) {
    const tell = (m: Message) => void Queue.offerUnsafe(queue, m), room = yield* roomOf(tell); if (!room) return
    yield* Effect.acquireRelease(Effect.sync(() => hand(room, node, { captions, words, cuts: speech ? cuts : undefined, open: (panel) => tell(Message.OpenedPanel({ panel })), act: (what) => tell(Message.Acted({ act: Act[what]() })), toggleCuts: () => tell(Message.ToggledCuts()) })), (off) => Effect.sync(off)); yield* Effect.never
  })))
const MountDiamond = Mount.makeStream("scar/Diamond", { args: {} }, (node: HTMLElement) =>
  Stream.callback<Message, never, Studio>(Effect.fnUntraced(function* () { const now = (yield* Studio).now(); if (now) yield* Effect.acquireRelease(Effect.sync(() => diamond(now.desk, node)), (off) => Effect.sync(off)); yield* Effect.never })))
/** A button with everything that can be done with a whole project. */
/** The list under a project's name, or under a video's, and the dialog that exports them. */
const MountProject = Mount.makeStream("scar/Project", { args: { what: Schema.Literals(["project", "video", "both", "card", "export"]), group: Schema.String, project: Schema.String, id: Schema.String, video: Schema.String, open: Schema.Boolean } }, (node: HTMLElement, { what, group, project, id, video, open }) =>
  Stream.callback<Message, never, Studio | Projects>(Effect.fnUntraced(function* (queue) {
    const studio = yield* Studio, projects = yield* Projects, say = (p: Problem) => void Queue.offerUnsafe(queue, failed(p)), run = <A,>(e: Effect.Effect<A, Problem>) => Effect.runPromise(e.pipe(Effect.catch((p) => Effect.sync(() => { say(p); return undefined })))), finished = (e: Effect.Effect<void, Problem>, signal: AbortSignal) => Effect.runPromise(e.pipe(Effect.as(true), Effect.catch((p) => Effect.sync(() => { if (!signal.aborted) say(p); return false }))), { signal }).catch((e: unknown) => { if (signal.aborted) return false; throw e })
    // The one that `scar edit` was opened with goes by its new name in the address too.
    const changed = (to: string) => { const at = new URLSearchParams(location.search); if (at.get("project") === id && to !== id) { at.set("project", to); window.history.replaceState(null, "", `${location.pathname}?${at}${location.hash}`) } Queue.offerUnsafe(queue, open ? to === id ? Message.Did() : Message.PressedVideo({ id: to }) : Message.ClosedVideo()) }
    const one = !!Pc.asked(), x: Doing = {
      run, finished, say, changed, here: !!pc, videos: projects.list.pipe(Effect.map((all) => all.filter((p) => groupOf(p).id === group).map((p) => ({ id: p.id, name: videoOf(p) })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })))), go: (to) => Queue.offerUnsafe(queue, Message.PressedVideo({ id: to })), fresh: one ? undefined : () => Queue.offerUnsafe(queue, Message.PressedNew({ beside: id })),
      remove: projects.canRemove ? (ids, name) => Queue.offerUnsafe(queue, Message.PressedRemove({ ids, name })) : undefined, rename: studio.rename, renameProject: projects.join ? studio.renameProject : undefined, duplicate: one ? undefined : studio.duplicate, versions: studio.versions, keepVersion: studio.keepVersion, restore: studio.restore, pack: studio.pack, asking: studio.asking, admit: studio.admit, sheet: studio.sheet,
    }, press = () => { if (what === "export") return void exporting(x, group, project, id); if (what === "video") return void videoMenu(node, { id, name: video, open, group, project }, x); void projectMenu(node, { id, video, group, project, open, both: what === "both" }, x) }
    yield* Effect.acquireRelease(Effect.sync(() => { node.addEventListener("click", press) }), () => Effect.sync(() => { node.removeEventListener("click", press) })); yield* Effect.never
  })))
/** The film of the start page. It goes on while a project opens. */
const MountFilm = Mount.makeStream("scar/Film", { args: { over: Schema.Boolean } }, (node: HTMLElement, { over }, changes) =>
  Stream.callback<Message>(Effect.fnUntraced(function* () { const f = yield* Effect.acquireRelease(Effect.sync(() => film(node)), (f) => Effect.sync(() => f.stop())); f.over(over); yield* Stream.runForEach(changes, ({ over }) => Effect.sync(() => f.over(over))) })))
/** A drawing with a few words in a place that has nothing yet. */
const MountScene = Mount.make("scar/Scene", { args: { name: Schema.String } }, (node: HTMLElement, { name }) => Effect.sync((): Message => { node.innerHTML = sceneText(name as SceneName); return Message.Did() }))
/** What the viewer shows while the timeline is empty: where clips come from, or how those in the pool get into the video. */
const MountBlank = Mount.makeStream("scar/Blank", { args: { id: Schema.String } }, (node: HTMLElement) =>
  Stream.callback<Message, never, Studio | Footage>(Effect.fnUntraced(function* (queue) {
    const studio = yield* Studio, footage = yield* Footage, now = studio.now(); if (!now) return; const say = (p: Problem) => void Queue.offerUnsafe(queue, failed(p)), pool = studio.pool(say); let had: boolean | undefined
    const draw = () => {
      const all = itemsOf(now.desk.view.doc).filter((i) => !i.sub), any = all.length > 0; if (any === had) return; had = any
      node.replaceChildren(any ? empty("lay", "Drag clips to the timeline", kitButton("Add all clips", () => { const t = itemsOf(now.desk.view.doc).filter((i) => !i.sub && !now.desk.missing.has(i.src)), seen = t.filter((i) => now.desk.facts.get(i.src)?.kind !== "sound"); now.desk.cutter.place((seen.length ? seen : t).map((i) => ({ src: i.src })), "append"); now.desk.seek(0) }, { kind: "default" })) : empty("clips", "Drop clips anywhere", kitButton("Import clips", () => pool.choose("master"), { kind: "default" })))
    }
    draw(); yield* Effect.acquireRelease(Effect.sync(() => now.desk.on((k) => { if (k === "edit" || k === "open" || k === "files") draw() })), (off) => Effect.sync(off)); yield* Effect.never
  })))
/** Lets somebody choose a project that was saved as one file. The computer's own dialog only knows footage. */
const MountOpenPack = Mount.makeStream("scar/OpenPack", { args: {} }, (node: HTMLElement) =>
  Stream.callback<Message>(Effect.fnUntraced(function* (queue) {
    const press = () => { const i = document.createElement("input"); i.type = "file"; i.accept = ".scar"; i.onchange = () => { const file = i.files?.[0]; if (file) Queue.offerUnsafe(queue, Message.DroppedFiles({ files: [{ file }] })) }; i.click() }
    yield* Effect.acquireRelease(Effect.sync(() => { node.addEventListener("click", press) }), () => Effect.sync(() => { node.removeEventListener("click", press) })); yield* Effect.never
  })))
const MountClock = Mount.makeStream("scar/Clock", { args: {} }, (node: HTMLElement) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* () { const now = (yield* Studio).now(); if (now) yield* Effect.acquireRelease(Effect.sync(() => ticking(now.desk, node)), (off) => Effect.sync(off)); yield* Effect.never })))
const MountText = Mount.makeStream("scar/Text", { args: { all: Schema.Boolean } }, (node: HTMLElement, { all }, changes) =>
  Stream.callback<Message, never, Stage | Studio>(Effect.fnUntraced(function* (queue) {
    const now = (yield* Studio).now(); if (!now) return; let told = ""
    const page = yield* Effect.acquireRelease(Effect.sync(() => new TextPage(now.desk, node, { grip: iconText("grip"), onLayer: () => Queue.offerUnsafe(queue, Message.OpenedPanel({ panel: "layer" })), onWord: () => {}, onFloat: (at) => { const f = at && { x: Math.round(at.x), y: Math.round(at.y) }, k = JSON.stringify(f); if (k !== told) { told = k; Queue.offerUnsafe(queue, Message.Floated({ at: f })) } } })), (p) => Effect.sync(() => p.close()))
    page.showAll(all); yield* Stream.runForEach(changes, ({ all }) => Effect.sync(() => page.showAll(all)))
  })))
/** A new title's words are all chosen, so typing replaces them. */
const Whole = Mount.make("scar/Whole", { args: {} }, (node: HTMLInputElement) => Effect.sync((): Message => { node.select(); return Message.Did() }))
/** Files dropped anywhere on the page, with the handles that find them again. */
const WatchDrops = Mount.makeStream("scar/Drops", { args: {} }, (_node: HTMLElement) =>
  Stream.callback<Message>(Effect.fnUntraced(function* (queue) {
    let over = false; const set = (o: boolean) => { if (o !== over) { over = o; Queue.offerUnsafe(queue, Message.DraggedOver({ over: o })) } }, has = (e: DragEvent) => [...e.dataTransfer?.types ?? []].includes("Files")
    /** Parts of a page that take files themselves. */ const taken = (e: DragEvent) => !!(e.target as Element | null)?.closest?.("[data-drops]")
    const drag = (e: DragEvent) => { if (has(e)) { e.preventDefault(); set(!taken(e)) } }, leave = (e: DragEvent) => { if (!e.relatedTarget) set(false) }
    const drop = async (e: DragEvent) => {
      if (!has(e)) return; e.preventDefault(); set(false); if (taken(e)) return; type Item = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }
      const all = [...e.dataTransfer?.items ?? []].filter((i) => i.kind === "file").map((i: Item) => ({ file: i.getAsFile(), handle: i.getAsFileSystemHandle?.().catch(() => null) })), files: Chosen[] = []
      for (const x of all) { const h = await x.handle; if (x.file) files.push({ file: x.file, ...(h?.kind === "file" ? { handle: h as FileSystemFileHandle } : {}) }) } if (files.length) Queue.offerUnsafe(queue, Message.DroppedFiles({ files }))
    }
    yield* Effect.acquireRelease(Effect.sync(() => { addEventListener("dragover", drag); addEventListener("dragleave", leave); addEventListener("drop", drop) }), () => Effect.sync(() => { removeEventListener("dragover", drag); removeEventListener("dragleave", leave); removeEventListener("drop", drop) })); yield* Effect.never
  })))

// ---- what it looks like

type H = Html.H<Message>
const sizeNow = (): Size => { const w = innerWidth; return w < 600 ? "phone" : w < 1024 ? "fold" : "wide" }
const says = (a: Act) => Message.Acted({ act: a }), opens = (panel: Panel) => Message.OpenedPanel({ panel })
interface Tool { readonly id: string; readonly icon: Icon; readonly label: string; readonly press: Message; readonly off?: boolean; readonly remove?: boolean; readonly on?: boolean; readonly keys?: string }

/** What can be done with what's chosen. */
const toolsFor = (f: Facts, wide = false): ReadonlyArray<Tool> => {
  const split: Tool = { id: "split", icon: "split", label: "Split", keys: wide ? written("split") : "S", press: says(Act.Split()) }, bin = (off = false): Tool => ({ id: "bin", icon: "bin", label: "Delete", keys: "Del", remove: true, off, press: says(Act.Erase()) }), title: Tool = { id: "title", icon: "title", label: "Title", press: says(Act.Title()) }, hear: Tool = { id: "hear", icon: "play", label: "Listen", press: says(Act.Hear()) }
  switch (f.sel) {
    case "clip": return [split, bin(f.clips < 2), { id: "zoom", icon: "zoom", label: "Zoom", on: f.zoomed, press: says(Act.Closer()) }]
    case "words": return [{ id: "cut", icon: "cut", label: "Cut", keys: "Del", press: says(Act.Erase()) }, title, hear]
    case "cut": return [{ id: "restore", icon: "restore", label: "Restore", keys: "Del", press: says(Act.Erase()) }, hear]
    case "layer": return [{ id: "edit", icon: "edit", label: "Edit", press: opens("layer") }, bin()]
    case "audio": return [split, bin()]
    case "music": return [{ id: "sound", icon: "sound", label: "Sound", press: opens("sound") }, bin()]
    default: return [split, { id: "add", icon: "add", label: "Add", press: opens("add") }, ...(f.canCaption ? [{ id: "captions", icon: "captions", label: "Captions", press: opens("captions") } as Tool] : f.canWrite ? [{ id: "words", icon: "words", label: "Words", press: opens("words") } as Tool] : []), { id: "sound", icon: "sound", label: "Sound", press: opens("sound") }]
  }
}
const DONE: Tool = { id: "done", icon: "done", label: "Done", keys: "Esc", press: says(Act.Done()) }
const play = (h: H, f: Facts, hand: boolean) => Button(h, { label: f.playing ? "Pause" : "Play", icon: f.playing ? "pause" : "play", kind: "secondary", only: true, press: says(Act.Play()) }).class(hand ? "play act" : "play")

/** Under the thumb: the tools for what's chosen, and their panels. */
const thumb = (h: H, f: Facts, m: Model) => { const a = { captions: f.canCaption, words: f.canWrite, speech: f.speech && m.size === "phone", cuts: m.all }; return h.nav.key(`bar ${f.id} ${Object.values(a).join(" ")}`).class("bar").attr("aria-label", "Tools").onMount(MountHand(a)) }
const toolRow = (h: H, f: Facts, m: Model) => h.div.class("tools").children(
  h.div(...(f.sel === "words" || f.sel === "cut" ? toolsFor({ ...f, sel: "none" }, true) : f.sel === "none" ? toolsFor(f, true) : [...toolsFor(f, true), DONE]).map((t) => h.span.key(t.id).attr("id", `tool-${t.id}`).children(Button(h, t)))), play(h, f, false),
  h.div(f.speech && Button(h, { label: "Show cut words", on: m.all, press: Message.ToggledCuts() }), time(h, f)))
const time = (h: H, f: Facts) => h.div.class("clock").children(h.b.onMount(MountClock({})), h.span(clock(f.empty ? 0 : f.seconds, false)))
const history = (h: H, f: Facts) => h.div.class("pair").children(Button(h, { label: "Undo", icon: "undo", only: true, off: !f.canUndo, press: says(Act.Undo()) }), Button(h, { label: "Redo", icon: "redo", only: true, off: !f.canRedo, press: says(Act.Redo()) }))

const SPOTS = [["top", "Top"], ["center", "Centre"], ["bottom", "Bottom"]] as const, LOOKS = ["Plain", "Outline", "Word"]
const spotOf = (v: string) => v === "top" || v === "center" ? v : "bottom" as const
const panelOf = (h: H, f: Facts, m: Model, out: { readonly bytes: number; readonly shares: boolean; readonly name: string }): ReadonlyArray<unknown> => {
  switch (m.panel ?? m.last) {
    case "add": return [h.div.class("grid").children(...([["title", "Title", says(Act.Title())], ["music", "Music", Message.PressedAdd({ kind: "music" })], ["picture", "Picture", Message.PressedAdd({ kind: "picture" })], ["video", "Video", Message.PressedAdd({ kind: "video" })], ["words", "Transcript", Message.PressedAdd({ kind: "transcript" })]] as const).map(([icon, label, press]) => h.div.key(icon).children(Place(h, { icon, label, press, tint: true }))))]
    case "sound": { const at = (of: "voice" | "music", v: number) => m.sliding?.of === of ? m.sliding.at : Math.round(Math.min(1, v) * 100), slide = (of: "voice" | "music", label: string, v: number) => Slider(h, { key: of, label, value: at(of, v), says: at(of, v) ? String(at(of, v)) : "Off", move: (at) => Message.Slid({ of, at, done: false }), done: (at) => Message.Slid({ of, at, done: true }) })
      return [slide("voice", f.speech ? "Voice" : "Video", f.voice), f.song ? slide("music", "Music", f.music) : Button(h, { label: "Add music", icon: "music", kind: "secondary", press: Message.PressedAdd({ kind: "music" }) }), f.song ? Switch(h, { label: "Duck under speech", on: f.duck, toggle: (on) => says(Act.Duck({ on })) }) : null] }
    case "captions": return [Switch(h, { label: "Captions", on: f.captions, toggle: (on) => says(Act.Captions({ on })) }), ...(f.captions ? [RadioCards(h, { key: "looks", className: "looks", label: "Look", value: String(f.look), items: LOOKS.map((n, i) => ({ value: String(i), label: n, content: [h.span.class(`sample look-${i}`).children(h.span("Fold"), h.b("it")), h.span(n)] })), pick: (v) => says(Act.Look({ look: Number(v) })) }), Pick(h, { key: "place", label: "Place", value: f.place, items: SPOTS, pick: (v) => says(Act.CaptionsAt({ at: spotOf(v) })) })] : [])]
    case "words": return m.writing ? [progress(h, m.writing), Button(h, { label: "Stop", kind: "secondary", press: Message.PressedQuiet() })] : [
      h.p.class("quiet").children("Audio stays on this device."),
      RadioCards(h, { key: "voices", className: "choices", label: "Model", value: m.voice, items: m.models.map((x) => ({ value: x.id, label: x.id === "fast" ? "Fast" : "Accurate", content: [h.b(x.id === "fast" ? "Fast" : "Accurate"), h.span(x.id === "fast" ? "A minute of talk takes 8 to 20 seconds." : "A minute of talk takes about 30 seconds. Gets more names and filler words right, and needs a newer device."), h.small(x.note || (x.here ? "Already on this device" : `Fetches ${bytesOf(x.bytes)} once, from huggingface.co`))] })), pick: (v) => Message.PickedVoice({ voice: v === "better" ? "better" : "fast" }) }),
      Button(h, { label: "Transcribe", kind: "default", press: Message.PressedWrite({ voice: m.voice }) }), Button(h, { label: "Import transcript", kind: "secondary", press: Message.PressedAdd({ kind: "transcript" }) })]
    case "layer": { const l = f.layer; if (!l) return []; return l.kind === "title" ? [Field(h, { mount: Whole({}), label: "Title", value: l.text === " " ? "" : l.text, update: (text) => says(Act.Text({ text })), enter: Message.ClosedPanel() }), Pick(h, { key: "place", label: "Place", value: l.at, items: SPOTS, pick: (v) => says(Act.Place({ at: spotOf(v) })) })] : [h.div.class("row").children(h.span(l.text), h.span.class("num").children(`${l.seconds.toFixed(1)} s`)), Button(h, { label: "Delete", icon: "bin", kind: "secondary", remove: true, press: says(Act.Erase()) })] }
    case "export": return Making.match(m.making, {
      Choosing: () => pc
        ? [h.div.class("row").children(h.span(out.name), h.span.class("num").children(`${f.width}x${f.height}`)), Pick(h, { key: "quality", label: "Quality", value: m.draft ? "draft" : "full", items: [["full", "Full"], ["draft", "Draft"]], pick: (v) => Message.PickedDraft({ draft: v === "draft" }) }), Button(h, { label: "Export", kind: "default", press: Message.PressedExport() })]
        : [h.div.class("row").children(h.span(out.name), h.span.class("num").children(`about ${bytesOf(out.bytes)}`)), Pick(h, { key: "height", label: "Size", value: String(heightFor(m, f)), items: heights(f), pick: (v) => Message.PickedHeight({ height: Number(v) }) }), Button(h, { label: "Export", kind: "default", press: Message.PressedExport() })],
      Running: ({ part, speed }) => [h.div.class("row").children(h.span("Exporting"), h.span.class("num").children(`${Math.floor(part * 100)}%`)), h.div.class("meter").attrs({ role: "progressbar", "aria-label": "Export", "aria-valuenow": String(Math.floor(part * 100)) }).children(h.i.style({ transform: `scaleX(${part.toFixed(4)})` })), h.p.class("quiet").children(speed > 0.02 && part > 0.01 ? left(f.seconds * (1 - part) / speed) : "Keep this page open until it's done."), Button(h, { label: "Stop", kind: "secondary", press: Message.PressedStop() })],
      Finished: ({ bytes, name, folder }) => folder
        ? [h.div.class("row").children(h.span(name), bytes > 0 ? h.span.class("num").children(bytesOf(bytes)) : null), h.p.class("quiet").children(`Saved in ${folder}`)]
        : [h.div.class("row").children(h.span(name), h.span.class("num").children(bytesOf(bytes))), h.div.class("beside").children(Button(h, { label: "Save", kind: "default", press: Message.PressedSave() }), out.shares && Button(h, { label: "Share", icon: "share", kind: "secondary", press: Message.PressedShare() }))],
    })
    default: return []
  }
}
const progress = (h: H, w: NonNullable<Model["writing"]>) => { const { loading: l, part } = w, at = l ? l.bytes / l.of : part; return h.div.class("going").children(h.div.class("row").children(h.span(l ? "Downloading speech model" : part ? "Transcribing" : "Listening"), h.span.class("num").children(l ? `${Math.round(l.bytes / 1e6)} of ${bytesOf(l.of)}` : part ? `${Math.floor(part * 100)}%` : "")), h.div.class("meter").attrs({ role: "progressbar", "aria-label": "Transcription", "aria-valuenow": String(Math.floor(at * 100)) }).children(h.i.style({ transform: `scaleX(${at.toFixed(4)})` }))) }
const left = (s: number) => s < 50 ? "Less than a minute left" : s < 5400 ? `About ${Math.round(s / 60)} ${Math.round(s / 60) === 1 ? "minute" : "minutes"} left` : `About ${(s / 3600).toFixed(1)} hours left`
const heights = (f: Facts): ReadonlyArray<readonly [string, string]> => { const short = Math.min(f.width, f.height), k = f.height / short, all = [short, 1080, 720].filter((x, i, a) => x <= short && a.indexOf(x) === i); return all.map((x) => [String(Math.round(x * k)), x >= 2160 ? "4K" : `${x}p`]) }
/** Without a choice: the video's own size where it's Full HD or less, Full HD on a phone, or else all there is. */
const heightFor = (m: Model, f: Facts) => { const all = heights(f).map(([v]) => Number(v)); return all.includes(m.height) ? m.height : m.size !== "wide" && all.length > 1 && Math.min(f.width, f.height) > 1080 ? all[1]! : all[0]! }

const PANEL_AT: Record<Panel, string> = { add: "tool-add", sound: "tool-sound", captions: "tool-captions", words: "tool-words", layer: "tool-edit", export: "go-export" }, NAMES: Record<Panel, string> = { add: "Add", sound: "Sound", captions: "Captions", words: "Words", layer: "Title", export: "Export" }
const panels = (h: H, f: Facts, m: Model, out: Parameters<typeof panelOf>[3]) => {
  const open = m.panel !== null, name = NAMES[m.panel ?? m.last], close = () => Message.ClosedPanel(), inside = () => h.div.class("body").children(...panelOf(h, f, m, out) as never[])
  if (m.size === "wide") return Popover(h, { key: "pop", props: { open, anchor: PANEL_AT[m.panel ?? m.last], side: (m.panel ?? m.last) === "export" ? "bottom" : "top", sideOffset: 8, initialFocus: m.panel === "layer" }, onEmit: { RequestedOpen: () => undefined, RequestedClose: close, Settled: () => undefined }, view: (p) => h.div.class("contents").children(p.portal(h.div)?.children(p.positioner(h.div.class("at")).children(p.popup(h.div.class("pop").attr("aria-label", name)).children(inside())))) })
  return Drawer(h, { key: "sheet", props: { open, swipeDirection: "down", virtualKeyboard: true, initialFocus: false }, onEmit: { RequestedOpen: () => undefined, RequestedClose: close, Settled: () => undefined, Snapped: () => undefined }, view: (p) => h.div.class("contents").children(p.portal(h.div)?.children(p.backdrop(h.div.class("shade")), p.viewport(h.div.class("sheets")).children(p.popup(h.div.class("sheet").attr("aria-label", name)).children(h.div.class("pull").attr("aria-hidden", "true"), inside())))) })
}

const notice = (h: H, m: Model) => m.notice && h.div.class("notice").attr("role", "alert").children(h.div(h.b(m.notice.title), m.notice.words && h.p(m.notice.words)), h.div.class("pair").children(m.notice.undo ? Button(h, { label: "Undo", kind: "secondary", press: Message.PressedFix() }) : m.notice.fix === "find" ? Button(h, { label: "Locate file", kind: "secondary", press: Message.PressedFix() }) : m.notice.fix === "export" ? Button(h, { label: "Export again", kind: "secondary", press: Message.PressedFix() }) : null, Button(h, { label: "Close", icon: "close", only: true, press: Message.ClosedNotice() })))

const editor = (h: H, f: Facts, m: Model, out: Parameters<typeof panelOf>[3]) => {
  const wide = m.size === "wide", page = pageOf(wide ? m.page : "edit"), slot = (s: "left" | "source" | "side" | "below") => page[s] && h.div.class(`slot ${s}`).key(`${page.id} ${s}`).onMount(MountSlot({ page: page.id, slot: s })), text = f.speech && page.id === "edit", args = { size: m.size, speech: f.speech }, part = (p: Part) => h.div.class(p).key(`${p} ${m.size} ${f.speech}`).onMount(MountPart({ part: p, ...args })), some = f.missing.length === 1 ? f.missing[0]! : `${f.missing.length} files`
  const name = (what: "project" | "video", label: string) => h.button.key(`${what} ${f.id} ${f.video} ${f.project}`).class("name btn ghost").attr("type", "button").onMount(MountProject({ what: what === "project" && !wide ? "both" : what, group: f.group, project: f.project, id: f.id, video: f.video, open: true })).children(h.span(label), IconOf(h, "chevron"))
  return h.div.key(`editor ${f.id}`).attrs({ "data-video": f.id, ...(f.empty ? { "data-blank": "" } : {}) }).class(`app ${wide ? "wide" : "hand"} ${m.size} ${text || !wide && f.speech ? "speech" : "mute"} ${f.height > f.width && !f.empty ? "upright" : ""} ${wide ? `${page.left ? "has-left" : ""} ${page.side ? "has-side" : ""} ${page.below ? "has-below" : ""}` : ""}`).style({ "--shape": String(f.empty ? 16 / 9 : f.width / f.height) }).children(
    h.header.class("top").children(h.div(Button(h, { label: HOME, icon: "back", only: true, press: Message.PressedBack() }), name("project", f.project), wide && h.span.class("slash").attr("aria-hidden", "true").children("/"), wide && name("video", f.video)), wide && h.nav.class("pages").key(`pages ${page.id}`).attr("aria-label", "Pages").onMount(MountKeys({ page: page.id })).children(...PAGES.map((p) => h.button.key(p.id).attrs({ type: "button", title: `${p.name}  ${written(`page.${p.id}`)}`, ...(p.id === page.id ? { "aria-current": "page" as const } : {}) }).on("click", Message.PickedPage({ page: p.id })).children(p.name))), h.div(wide && history(h, f), page.id !== "deliver" && h.span.attr("id", "go-export").children(Button(h, { label: "Export", kind: f.empty ? "secondary" : "default", off: f.empty, small: false, press: opens("export") })))),
    wide && slot("left"), wide && slot("source"), wide && slot("side"),
    (wide ? text : f.speech) && h.div.class("text").key("text").children(h.div.class("host").onMount(MountText({ all: m.all })), (m.writing || f.unwritten) && h.div.class("writing").key("writing").children(m.writing ? progress(h, m.writing) : h.span(`Transcribed to ${clock(f.unwritten!.until, false)}`), m.writing ? Button(h, { label: "Stop", press: Message.PressedQuiet() }) : Button(h, { label: "Continue", kind: "secondary", press: Message.PressedWrite({ voice: f.unwritten!.model }) })), wide && m.float && h.div.class("float").style({ left: `${m.float.x}px`, top: `${m.float.y}px` }).children(...toolsFor(f, true).map((t) => h.span.key(t.id).children(Button(h, t))))),
    h.div.class("stage").key("stage").children(h.div.class("picture").children(h.div.class("canvas").onMount(MountPicture({})), f.empty && h.div.key(`blank ${f.id}`).class("blank").onMount(MountBlank({ id: f.id })), f.missing.length > 0 && h.div.class("lost").children(h.div.class("art").onMount(MountScene({ name: "lost" })), h.b(f.asks ? `Allow access to ${some}` : `${some} isn't where it was`), h.p(f.asks ? "Your cuts are all here." : "It was moved, renamed or deleted. Your cuts are all here."), Button(h, { label: f.asks ? "Allow access" : "Locate file", kind: "secondary", press: Message.PressedFix() })))),
    wide ? toolRow(h, f, m) : h.div.class("under").key("under").children(h.div.class("pair").children(play(h, f, false), h.span.class("beat").onMount(MountDiamond({}))), time(h, f), history(h, f)),
    m.size === "phone" && f.speech && KitButton(h, { props: { disabled: false }, onPress: Message.Did() }).class("handle").key("handle").attrs({ "aria-label": "Timeline", "aria-expanded": m.lanes ? "true" : "false" }).onMount(MountPart({ part: "handle", ...args })),
    wide && page.below ? slot("below") : part("track"), (wide || !f.speech || m.size === "fold") && part("all"), !wide && part("roller"), !wide && thumb(h, f, m), panels(h, f, m, out))
}
const start = (h: H, m: Model) => {
  const all = m.videos ?? [], opening = m.screen === "opening", first = opening ? !all.some((c) => c.videos.some((v) => v.id === m.coming)) : !!m.videos && !all.length
  // "Open" takes whatever there is: clips, a timeline with its clips, or a project that was exported.
  const open = pc ? h.button.class("btn ghost").attr("type", "button").onMount(MountOpenPack({})).children(h.span("Open project")) : Button(h, { label: "Open project", small: false, press: Message.PressedOpen() }), fresh = Button(h, { label: NEW, kind: "default", press: Message.PressedNew({ beside: null }) })
  return h.main.key("start").class(`videos${first ? " first" : ""}`).attrs(opening ? { "aria-busy": "true" } : {}).children(
    h.header.class("top").children(h.div.class("mark").children(h.img.attrs({ src: "icon.svg", alt: "", width: "28", height: "28" }), h.span.class("name").children("Scar")), !first && m.videos && h.div(open)),
    first ? h.div.key("hero").class("hero").children(h.div.class("film").onMount(MountFilm({ over: m.over })), h.div.class("begin").children(opening ? h.p.key("on its way").attr("role", "status").children("Opening") : m.over ? h.p.key("let go").children("Drop to start a project") : h.div.key("ways").children(fresh, open)))
    : h.ul.key("cards").children(h.li.key("fresh").class("fresh").style({ "--i": "0" }).children(Action(h, { className: "make", press: Message.PressedNew({ beside: null }), children: [h.span.class("poster").children(h.span.class("art").onMount(MountScene({ name: "clips" }))), h.b(NEW)] })), ...all.map((c, i) => {
      const [v] = c.videos as [typeof Video.Type], poster = (src: string, art: boolean) => h.span.class("poster").children(src ? h.img.attrs({ src, alt: "" }) : art ? h.span.class("art").onMount(MountScene({ name: "lay" })) : null), long = c.videos.length === 1 && v.seconds > 0
      return h.li.key(c.id).class("card").style({ "--i": String(Math.min(i + 1, 11)) }).children(
        Action(h, { className: `video${v.id === m.coming ? " coming" : ""}`, press: Message.PressedVideo({ id: v.id }), children: [poster(v.poster, true), h.b(c.name), h.small(long ? `${c.when}, ` : c.when, long ? h.span.class("num").children(clock(v.seconds, false)) : null)] }),
        h.button.key(`more ${c.name}`).class("btn ghost icon more").attrs({ type: "button", "aria-label": `More for ${c.name}`, title: "More" }).onMount(MountProject({ what: pc ? "video" : "card", group: pc ? "folder" : c.id, project: c.name, id: v.id, video: v.name, open: false })).children(IconOf(h, "more")),
        c.videos.length > 1 && h.div.class("takes").children(...[...c.videos].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((t) => Action(h, { className: `take${t.id === m.coming ? " coming" : ""}`, press: Message.PressedVideo({ id: t.id }), children: [poster(t.poster, false), h.span(t.name)] }))))
    })))
}
const gathering = (h: H, m: Model) => h.main.key("gathering").class("gather").children(
  h.header.class("top").children(h.div(Button(h, { label: HOME, icon: "back", only: true, press: Message.PressedBack() }), h.span.class("name").children(m.gathering!.name))),
  h.div.class("begin").children(h.div.class("art").onMount(MountScene({ name: "lost" })), h.p("This timeline needs these clips. Choose them or drop them here."), h.ul(...m.gathering!.missing.map((n) => h.li.key(n).children(n))), Button(h, { label: "Choose clips", kind: "default", press: Message.PressedOpen() })))

const keep = (id: string | null) => { try { window.history.replaceState(null, "", id ? `#${id}` : location.pathname + location.search) } catch { /* a page opened from a file has no history */ } }
const Address = Command.make("scar/Address", { args: { id: Schema.NullOr(Schema.String) } }, ({ id }) => Effect.sync(() => { keep(id); return Message.Did() }))
const outOf = (f: Facts, m: Model) => { const height = heightFor(m, f), width = Math.round(f.width * height / f.height); return { bytes: (width * height * f.fps * 0.08 + 192e3) / 8 * f.seconds * 1.04, shares: matchMedia("(pointer: coarse)").matches && "canShare" in navigator, name: `${f.name}.mp4` } }

const AppParts = Html.component({ name: "App", model: Model, message: Message }).make({
  init: ($) => {
    const id = (pc ? Pc.asked() : undefined) ?? decodeURIComponent(location.hash.slice(1)), m: Model = { screen: id ? "opening" : "videos", videos: null, coming: id ?? "", facts: null, size: sizeNow(), page: "edit", panel: null, last: "add", all: false, lanes: isOpen(), float: null, notice: null, gathering: null, naming: false, height: 0, draft: false, making: Making.Choosing(), models: [], voice: "fast", writing: null, sliding: null, over: false }
    return $.set(m).run(LoadVideos.make()).run(...(id ? [OpenVideo.make({ id })] : []))
  },
  update: {
    LoadedVideos: ($, { videos }) => $.evolve({ videos }), ClosedVideo: ($) => $.run(LoadVideos.make()), ChangedSize: ($, { size }) => $.model.size === size ? $.model : $.evolve({ size, panel: null }), Did: ($) => $.model, DraggedOver: ($, { over }) => $.evolve({ over }),
    ChangedFacts: ($, { facts }) => { const named = $.model.naming && facts.sel === "layer"; return $.evolve({ facts, ...(named ? { naming: false, panel: "layer" as const, last: "layer" as const } : facts.sel !== "layer" && $.model.panel === "layer" ? { panel: null } : {}) }) },
    PressedOpen: ($) => $.evolve({ notice: null }).run(OpenFiles.make({ files: null, more: $.model.screen === "gathering" })),
    DroppedFiles: ($, { files }) => $.model.screen === "editor" ? $.evolve({ notice: null }).run(AddFiles.make({ kind: "any", files, found: ($.model.facts?.missing.length ?? 0) > 0 })) : $.evolve({ notice: null, ...($.model.screen === "videos" ? { screen: "opening" as const } : {}) }).run(OpenFiles.make({ files, more: $.model.screen === "gathering" })),
    LoadedModels: ($, { models }) => $.evolve({ models, voice: models.find((x) => x.here)?.id ?? $.model.voice }), PickedVoice: ($, { voice }) => $.evolve({ voice }), PressedWrite: ($, { voice }) => $.evolve({ writing: { loading: null, part: 0 }, notice: null }).run(RunWrite.make({ voice })),
    HeardMore: ($, h) => $.model.writing ? $.evolve({ writing: h, ...(h.part && $.model.panel === "words" ? { panel: null } : {}) }) : $.model, HeardAll: ($) => $.evolve({ writing: null, panel: $.model.panel === "words" ? null : $.model.panel }), PressedQuiet: ($) => $.evolve({ writing: null, panel: $.model.panel === "words" ? null : $.model.panel }).run(Command.interrupt(RunWrite)),
    PressedVideo: ($, { id }) => $.evolve({ ...($.model.screen === "editor" ? {} : { screen: "opening" as const }), coming: id, notice: null }).run(OpenVideo.make({ id })), PressedNew: ($, { beside }) => $.evolve({ notice: null, coming: "" }).run(NewVideo.make({ beside })),
    Opened: ($, { id }) => $.evolve({ screen: "editor", coming: "", gathering: null, panel: null, all: false, making: Making.Choosing(), height: 0 }).run(Address.make({ id })),
    NeedsFiles: ($, g) => $.evolve({ screen: "gathering", gathering: { name: g.name, missing: g.missing } }), ChoseNothing: ($) => $.evolve({ screen: $.model.screen === "opening" ? "videos" : $.model.screen }),
    Failed: ($, { title, words, fix }) => $.evolve({ coming: "", notice: { title, words, fix, undo: false }, making: Making.Choosing(), writing: null, panel: $.model.panel === "export" ? null : $.model.panel }),
    FailedOpen: ($, { title, words, fix }) => $.evolve({ coming: "", notice: { title, words, fix, undo: false }, screen: $.model.screen === "gathering" ? "gathering" : "videos" }).run(Address.make({ id: null }), LoadVideos.make()),
    PressedBack: ($) => $.evolve({ screen: "videos", gathering: null, panel: null, notice: null, writing: null }).run(Command.interrupt(RunWrite), CloseVideo.make(), Address.make({ id: null })),
    PressedRemove: ($, { ids, name }) => $.run(RemoveVideo.make({ ids, name, back: false })), Removed: ($, { name, next }) => $.evolve({ notice: { title: `${name} deleted`, words: "Your clips stay where they are.", fix: "none", undo: true } }).run(LoadVideos.make(), ...(next ? [Address.make({ id: next })] : [])),
    Acted: ($, { act }) => $.evolve({ naming: act._tag === "Title", panel: act._tag === "Title" || act._tag === "Erase" || act._tag === "Done" ? null : $.model.panel }).run(DoAct.make({ act })),
    PickedPage: ($, { page }) => $.evolve({ page, panel: null }),
    OpenedPanel: ($, { panel }) => { const n = $.evolve({ panel: $.model.panel === panel ? null : panel, last: panel }); return panel === "words" ? n.run(LoadModels.make()) : n }, ClosedPanel: ($) => $.evolve({ panel: null, ...($.model.making._tag === "Finished" ? { making: Making.Choosing() } : {}) }),
    PressedAdd: ($, { kind }) => $.evolve({ panel: null, notice: null }).run(AddFiles.make({ kind, files: null, found: false })),
    ToggledCuts: ($) => $.evolve({ all: (a) => !a }), ToggledLanes: ($, { open }) => $.evolve({ lanes: open }), Floated: ($, { at }) => $.evolve({ float: at }),
    Slid: ($, { of, at, done }) => $.evolve({ sliding: done ? null : { of, at } }).run(DoAct.make({ act: of === "voice" ? Act.Voice({ to: at, done }) : Act.Music({ to: at, done }) })),
    PickedHeight: ($, { height }) => $.evolve({ height }), PickedDraft: ($, { draft }) => $.evolve({ draft }), PressedExport: ($) => $.model.facts ? $.evolve({ making: Making.Running({ part: 0, speed: 0 }), notice: null }).run(RunExport.make({ height: heightFor($.model, $.model.facts), draft: $.model.draft })) : $.model,
    Progressed: ($, p) => $.model.making._tag === "Running" ? $.evolve({ making: Making.Running(p) }) : $.model, Exported: ($, r) => $.evolve({ making: Making.Finished(r), panel: "export", last: "export" }), PressedStop: ($) => $.evolve({ making: Making.Choosing() }).run(Command.interrupt(RunExport)),
    PressedSave: ($) => $.run(HandOver.make({ share: false })), PressedShare: ($) => $.run(HandOver.make({ share: true })), ClosedNotice: ($) => $.evolve({ notice: null }),
    PressedFix: ($) => { const n = $.model.notice, f = $.model.facts; if (n?.undo) return $.evolve({ notice: null }).run(RemoveVideo.make({ ids: [], name: "", back: true })); if (n?.fix === "export") return $.evolve({ notice: null, panel: "export", last: "export" }); if (f?.asks && !n) return $.run(AllowFiles.make()); return $.evolve({ notice: null }).run(AddFiles.make({ kind: "any", files: null, found: true })) },
  },
  view: (h, m) => h.div.class("root").onMount(WatchDrops({})).children(
    m.screen === "editor" && m.facts ? editor(h, m.facts, m, outOf(m.facts, m)) : m.screen === "gathering" && m.gathering ? gathering(h, m) : start(h, m),
    notice(h, m), m.over && !(m.screen === "videos" && m.videos && !m.videos.length) && h.div.class("drop").children(h.div.class("art").onMount(MountScene({ name: m.screen === "editor" ? "lay" : "clips" })), h.p(m.screen === "editor" ? "Drop to add" : "Drop to start a project"))),
  subscriptions: ({ model }) => [
    Subscription.make("facts", Stream.unwrap(Effect.map(Studio, (s) => s.facts)).pipe(Stream.map((facts) => Message.ChangedFacts({ facts })))),
    HtmlSubscription.onWindow("resize", () => Message.ChangedSize({ size: sizeNow() })),
    // Wide screens have Resolve's keys, from pages/commands.ts.
    ...(model.screen === "editor" && model.size === "wide" && !model.panel ? [HtmlSubscription.shortcuts([{ key: "Escape", message: says(Act.Done()) }])] : []),
    ...(model.screen === "editor" && model.size !== "wide" ? [HtmlSubscription.shortcuts([
      { key: "z", mod: true, message: says(Act.Undo()) }, { key: "z", mod: true, shift: true, message: says(Act.Redo()) }, { key: "Z", mod: true, shift: true, message: says(Act.Redo()) }, { key: " ", message: says(Act.Play()) }, { key: "s", message: says(Act.Split()) }, { key: "Delete", message: says(Act.Erase()) }, { key: "Backspace", message: says(Act.Erase()) }, ...(model.panel ? [] : [{ key: "Escape", message: says(Act.Done()) }]),
      { key: "ArrowLeft", message: says(Act.Step({ by: -1 / 30 })) }, { key: "ArrowRight", message: says(Act.Step({ by: 1 / 30 })) }, { key: "ArrowLeft", shift: true, message: says(Act.Step({ by: -1 })) }, { key: "ArrowRight", shift: true, message: says(Act.Step({ by: 1 })) }, { key: "ArrowUp", message: says(Act.Jump({ to: "before" })) }, { key: "ArrowDown", message: says(Act.Jump({ to: "after" })) }, { key: "Home", message: says(Act.Back()) },
    ])] : []),
  ],
})
void IconOf

/** Everything answers from this device, or from `scar edit` on this computer. A cloud answer takes its place here, and nowhere else. */
const Here = Layer.mergeAll(ProjectsHere, FootageHere, WordsHere, Nobody)
const Machine = pc
  ? Studio.layer.pipe(Layer.provideMerge(PcLayers(pc)), Layer.provideMerge(Stage.layer))
  : Studio.layer.pipe(Layer.provideMerge(ExportHere), Layer.provideMerge(Stage.layer), Layer.provideMerge(Here))
export const App = AppParts.pipe(Component.provide(Layer.mergeAll(LoadVideos.layer, OpenFiles.layer, OpenVideo.layer, NewVideo.layer, CloseVideo.layer, RemoveVideo.layer, AddFiles.layer, AllowFiles.layer, DoAct.layer, RunExport.layer, HandOver.layer, LoadModels.layer, RunWrite.layer).pipe(Layer.provideMerge(Machine))))

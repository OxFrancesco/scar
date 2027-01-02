// Opens a video and keeps it: brings the files to the workers and the core, saves after every change, and tells the page what it needs to draw.
import { Context, Effect, Fiber, Layer, PubSub, Schedule, Semaphore, Stream } from "effect"
import { type Answer, Core, sumOf, type Facts as FileFacts, type Happened, type Step, step } from "../../../core/core.ts"
import { Desk, type Sel } from "../page/desk.ts"
import { looking, seen } from "../page/looking.ts"
import { type Json, type Spot, isEmpty, pieceAt } from "../page/view.ts"
import { Smalls } from "../page/smalls.ts"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Can, type Order, Export, type Ready, storeOf } from "./Export.ts"
import { makeQueue, type Queue, type Rendering } from "./Queue.ts"
import { type Chosen, chosenMedia, chosenName, Footage, type MediaFile, type Ref } from "./Footage.ts"
import { about, asAlways, type Brought, type Pool, binsOf, folder as folderIn, gathered, itemsOf, put as putIn, relabelled, renamed, subOf, usedIn } from "./Pool.ts"
import { type Problem, explain, problem, unplayable } from "./Problem.ts"
import { type About, aboutOf, type Entry, fileName, pack, type Packed, unpack } from "./Bundle.ts"
import { type Group, groupOf, type Project, Projects, titleOf, type Used, type Version, videoOf } from "./Projects.ts"
import type { Added } from "./Footage.ts"
import { type Heard, type ModelId, Words } from "./Words.ts"
import { MODELS } from "../../../words/src/models.ts"
import { Stage } from "./Stage.ts"
import * as Store from "./Store.ts"

/** What the page draws around the canvases. Sent again when something in it changed. */
export interface Facts {
  readonly id: string; /** What a file made from it is called. */ readonly name: string; readonly video: string; readonly project: string; readonly group: string; /** Nothing lies in the timeline yet. */ readonly empty: boolean; readonly speech: boolean; readonly seconds: number
  readonly sel: "none" | "audio" | NonNullable<Sel>["kind"]; readonly word: string; readonly single: boolean; readonly clips: number; readonly zoomed: boolean
  readonly playing: boolean; readonly canUndo: boolean; readonly canRedo: boolean
  readonly layer: { readonly id: string; readonly kind: "title" | "picture" | "captions" | "other"; readonly text: string; readonly at: Spot; readonly seconds: number } | null
  readonly voice: number; readonly music: number; readonly song: string; readonly duck: boolean
  readonly captions: boolean; readonly look: number; readonly place: Spot; readonly canCaption: boolean
  /** Files that aren't here, and whether a yes to the browser is all that's missing. */
  readonly missing: ReadonlyArray<string>; readonly asks: boolean
  readonly width: number; readonly height: number; readonly fps: number; readonly refused: string; readonly saved: boolean; /** Nobody has written down yet what's said here. */ readonly canWrite: boolean; /** Seconds that a stopped writing got to. */ readonly unwritten: { readonly model: ModelId; readonly until: number } | null
}
/** A timeline somebody opened whose files have to be shown to the page first. */
export interface Gathering { readonly name: string; readonly missing: ReadonlyArray<string> }
export type Opened = { readonly open: string } | { readonly gathering: Gathering }

/** The three styles for captions, in the timeline's own settings. */
export const STYLES: ReadonlyArray<Json> = [{ color: "#ffffffd9", active: "#ffffff", shadow: 24 }, { color: "#ffffff", active: "#ffd84a", outline: 8, weight: 800 }, { color: "#ffffff", active: "#1d1c1a", plate: "#e8654f" }]
const UNNAMED = /^Untitled project( \d+)?$/, TEXTS = /\.(json|srt|vtt)$/i, TABLE = /\.cube$/i, base = (n: string) => n.replace(/^.*[\\/]/, ""), stem = (n: string) => base(n).replace(/\.\w+$/, "")

interface Open { readonly desk: Desk; readonly smalls: Smalls; project: Project; readonly release: () => void; asks: ReadonlyArray<Ref>; /** Files that aren't here, also those that nothing in the video needs. */ readonly gone: Set<string>; /** Files that are listened to already, and those whose smaller copy was asked for. */ readonly queue: ReturnType<typeof makeQueue>; readonly heard: Set<string>; readonly lit: Set<string>; /** Aborted once it's closed. */ readonly over: AbortController }
interface Shape {
  readonly facts: Stream.Stream<Facts>
  readonly now: () => { readonly desk: Desk; readonly smalls: Smalls } | undefined
  readonly opened: () => string | undefined
  /** Fetches small files and fonts the open timeline asked for. */
  readonly bring: (names: ReadonlyArray<string>) => Promise<boolean>
  /** Videos, pictures, sound, transcripts and a timeline, chosen or dropped together. */
  readonly start: (files: ReadonlyArray<Chosen>) => Effect.Effect<Opened, Problem>
  /** More files for a timeline that waits for them. */
  readonly gather: (files: ReadonlyArray<Chosen>) => Effect.Effect<Opened, Problem>
  readonly open: (id: string) => Effect.Effect<Opened, Problem>
  readonly close: Effect.Effect<void>
  readonly add: (files: ReadonlyArray<Chosen>) => Effect.Effect<void, Problem>
  /** Lets the person choose a colour table and keeps it with the video. Gives the name a timeline has for it. */
  readonly table: Effect.Effect<string | undefined, Problem>
  /** Takes in a recording without putting it anywhere: its name in the timeline, and the step that says what the file is. */
  readonly keep: (f: File) => Effect.Effect<{ readonly src: string; readonly known: Step } | undefined, Problem>
  /** The files that are missing, shown again. */
  readonly found: (files: ReadonlyArray<Chosen>) => Effect.Effect<void, Problem>
  readonly allow: Effect.Effect<void, Problem>
  /** Writes down what's said, and puts the words into the text as they come. */
  readonly write: (model: ModelId) => Stream.Stream<Heard, Problem>
  /** Gives a video another name, open or not. An open one may go by another id then, and has to be opened again. */
  readonly rename: (id: string, name: string) => Effect.Effect<string, Problem>
  readonly duplicate: (id: string, name: string) => Effect.Effect<string, Problem>
  /** Gives a project another name, for all its videos. */
  readonly renameProject: (group: string, name: string) => Effect.Effect<void, Problem>
  /** Makes an empty video and opens it: in the project of another one, with the same clips, or in a new project. */
  readonly fresh: (beside: string | null) => Effect.Effect<Opened, Problem>
  /** How the open video was before, the newest first. */
  readonly versions: Effect.Effect<ReadonlyArray<Version>, Problem>
  readonly keepVersion: (name: string) => Effect.Effect<void, Problem>
  /** Goes back to a version. That's one change, which can be undone. */
  readonly restore: (v: Version) => Effect.Effect<void, Problem>
  /** A video as `scar` reads it, and the small files it names. */
  readonly sheet: (id: string) => Effect.Effect<{ readonly name: string; readonly text: string; readonly smalls: ReadonlyArray<readonly [string, Uint8Array]> }, Problem>
  /** Writes a whole project as one file, with its clips or without. */
  /** Clips of a project that need another yes from the person before they can be read, and the asking, which has to come from a press. */
  readonly asking: (group: string) => Effect.Effect<ReadonlyArray<Ref>, Problem>; readonly admit: (refs: ReadonlyArray<Ref>) => Effect.Effect<void, Problem>
  /** The video that's open. */
  readonly working: () => string | undefined
  readonly pack: (group: string, footage: boolean, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void) => Effect.Effect<void, Problem>
  /** The media pool of the open video. `say` hears what went wrong. */
  readonly pool: (say: (p: Problem) => void) => Pool
  /** The exports of the open video that wait, run or are done. */
  readonly queue: () => Queue | undefined
  readonly can: (width: number, height: number, fps: number) => Promise<Can>
  readonly order: (height: number, draft?: boolean) => Order | undefined
  readonly export: (height: number, on: (p: ExportProgress) => void, draft?: boolean) => Effect.Effect<Ready, Problem>
}
export class Studio extends Context.Service<Studio, Shape>()("scar/Studio") {
  static readonly layer = Layer.effect(Studio, Effect.gen(function* () {
    const stage = yield* Stage, footage = yield* Footage, projects = yield* Projects, exporter = yield* Export, words = yield* Words, news = yield* PubSub.unbounded<Facts>({ replay: 1 })
    let open: Open | undefined, waiting: { name: string; text: string; files: Array<Chosen> } | undefined, timer = 0, saved = true, told = ""

    // ---- the core
    const wasm = new Map<boolean, Promise<WebAssembly.Module>>()
    const coreFor = (text: string) => Effect.tryPromise({ try: async () => { const full = /"type"\s*:\s*"html"/.test(text); let m = wasm.get(full); if (!m) wasm.set(full, m = WebAssembly.compileStreaming(fetch(full ? "core.wasm" : "core-small.wasm"))); return new Core(await WebAssembly.instantiate(await m, {})) }, catch: (e) => explain(e, "start") })
    /** Text that names no font gets the Inter that comes with Scar, under the name the core looks for it. `scar render` takes the same file. */
    const INTER = "scar/Inter-Variable.ttf"
    /** Where the command used to look for it. A timeline can name that file, and gets ours when the computer has none. */
    const WAS = "/usr/share/fonts/inter/InterVariable.ttf"
    /** Where the core looks for emoji. With a computer it gets that one's, as `scar render` does, and otherwise ours, which is large and only comes for a page that has any. */
    const EMOJI = ["/usr/share/fonts/noto/NotoColorEmoji.ttf", "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"] as const
    const smiles = (text: string) => /"type"\s*:\s*"html"/.test(text) && /\p{Emoji_Presentation}|\p{Regional_Indicator}|\ufe0f|\u20e3|\\ud83|&#|"src"\s*:\s*"[^"]+\.html?"/iu.test(text)
    const emoji = async (core: Core, give: Give) => await give(EMOJI[0]) || await give(EMOJI[1]) || !footage.want && await letters(core, EMOJI[0], "emoji.ttf").then(() => true, () => false)
    /** The core also asks for what it would take without Inter. Only what the timeline names itself is worth looking for. */
    const spare = (w: string, text: string) => w.startsWith("/usr/share/fonts/") && !text.includes(JSON.stringify(w).slice(1, -1))
    type Give = (name: string) => boolean | Promise<boolean>
    const lettered = new WeakMap<Core, Promise<boolean>>()
    /** Brings that font, once for each core. False when it can't be had. */
    const fonts = (core: Core): Promise<boolean> => {
      const had = lettered.get(core); if (had) return had
      const got = letters(core).then(() => true, () => false)
      lettered.set(core, got); void got.then((ok) => { if (!ok) lettered.delete(core) }); return got
    }
    const own = new Map<string, Promise<Uint8Array>>()
    const letters = async (core: Core, name: string = INTER, file = "inter.ttf") => {
      let f = own.get(file); if (!f) { own.set(file, f = fetch(file).then(async (r) => { if (!r.ok) throw new Error("no font"); return new Uint8Array(await r.arrayBuffer()) })); f.catch(() => own.delete(file)) }
      const bytes = await f; core.file(name, bytes); stage.pictures.tell("give", { name, bytes })
    }
    /** Loads a timeline, bringing what it names: fonts the app has, and small files that came along. */
    const load = (core: Core, text: string, give: Give, by: { readonly who?: string | undefined; readonly past?: ReadonlyArray<Happened> | undefined } = {}) => Effect.promise(async (): Promise<Answer> => {
      let a = core.load(text, by); const done = new Set<string>()
      // Tables that only another version of a grade names. Nothing asks for them until somebody chooses that version, and then they have to be here.
      for (const [, n] of text.matchAll(/"([^"\\]+\.cube)"/gi)) if (!done.has(n!) && !a.wants.includes(n!)) { done.add(n!); await give(n!) }
      for (let i = 0; i < 8; i++) {
        const fresh = a.wants.filter((w) => !done.has(w)); if (!fresh.length) break; let any = false
        for (const w of fresh) {
          done.add(w)
          if (w === INTER ? await fonts(core) : w === EMOJI[0] && smiles(text) ? await emoji(core, give) : !spare(w, text) && (await give(w) || w === WAS && await letters(core, WAS).then(() => true, () => false))) any = true
        }
        if (!any) break; a = core.load(text, by)
      }
      return a
    })

    // ---- words
    const here = new Map<string, MediaFile>(), lights = new Map<string, MediaFile>(), /** Shown from their copies alone, and those that have none. */ stand = new Map<string, FileFacts>(), broken = new Set<string>(), /** Small files that the timeline names, as the computer gave them. */ small = new Map<string, Uint8Array>(), read = new WeakMap<Uint8Array, { by?: string; until?: number; done?: boolean } | null>()
    /** The recording somebody speaks in: the one under the playhead, or else the first. */
    const talkOf = (o: Open) => { const speaks = (n: string) => { const f = o.project.files[n]?.facts; return f?.kind === "video" && !!f.sound }, src = pieceAt(o.desk.view, o.desk.time)?.clip.src; return src && speaks(src) ? src : Object.keys(o.project.files).find(speaks) }
    const textOf = (o: Open, talk: string) => o.desk.view.doc.words?.[talk] ?? o.desk.view.layers.map((l) => l.json).find((j) => j.type === "captions" && j.of === talk)?.src as string | undefined
    /** Who wrote a transcript, and how far. Nothing for one that came as a file. */
    const madeOf = (bytes: Uint8Array | undefined) => { if (!bytes) return null; let m = read.get(bytes); if (m === undefined) { try { m = (JSON.parse(new TextDecoder().decode(bytes)) as { made?: { by?: string } }).made ?? null } catch { m = null } read.set(bytes, m) } return m }
    const take = (o: Open, talk: string, json: string, said: number, src?: string) => {
      if (open !== o || !said) return; const d = o.desk, name = src ?? textOf(o, talk) ?? `${stem(talk)}.words.json`, bytes = new TextEncoder().encode(json)
      d.core.file(name, bytes); stage.pictures.tell("give", { name, bytes }); o.project = { ...o.project, texts: { ...o.project.texts, [name]: bytes } }
      if (textOf(o, talk) !== name) d.edit([step.set("words", { ...d.view.doc.words, [talk]: name })], { sel: null }); else { d.reload(); d.again() } d.tell("open"); later(true)
    }

    // ---- opening
    /** Counts the videos that were closed. What was asked for before that isn't for the one that's open now. */
    let era = 0
    /** What was handed to the workers for a video that isn't open yet, in case it never is. */
    const strays = new Set<string>()
    const over = () => problem("Stopped", "The video was closed.")
    /** Counts how often a file was handed over under a name. When it happens again before the first time is through, such as when somebody else's change needs a
     *  file that's still on its way, the later one counts, and the earlier one ends with `overtaken`. Nothing is wrong then, and nobody has to hear of it. */
    const handed = new Map<string, number>(), overtaken = over()
    const failing = (name: string) => (e: { reason: string }) => explain(e, `open ${name}`, name)
    /** Hands a file to both workers and says what's in it. */
    const bring = Effect.fnUntraced(function* (name: string, file: MediaFile, ref?: Ref) {
      // Where the computer can make a smaller copy, a video that this browser can't show is shown from that one, and the computer knows what's in it.
      const told = ref && footage.light ? footage.factsOf?.(ref) : undefined, at = era, mine = (handed.get(name) ?? 0) + 1, late = () => handed.get(name) !== mine; handed.set(name, mine); stand.delete(name); broken.delete(name); lights.delete(name); if (!open) strays.add(name)
      const known = yield* stage.pictures.ask("add", { name, file }).pipe(Effect.mapError(failing(name)), Effect.catch((p) => told?.kind === "video" || late() ? Effect.succeed(undefined) : Effect.fail(p))); if (at !== era) return yield* over(); if (late()) return yield* overtaken
      here.set(name, file); const alone = told?.kind === "video" && !(known?.playable && known.facts.kind === "video")
      if (alone) { stand.set(name, told); stage.pictures.tell("facts", { name, facts: told }) } else if (!known!.playable) return yield* unplayable(name, known!.codec)
      const f = alone ? told : known!.facts
      if (f.kind === "sound" || f.sound) yield* stage.ears.ask("add", { name, file }).pipe(Effect.mapError(failing(name)), Effect.catch((p) => alone || late() ? Effect.void : Effect.fail(p))); if (at !== era) return yield* over(); if (late()) return yield* overtaken
      return f
    })
    /** Listens to a whole file in the background: for the wave, for cuts in the quiet, and for music that makes room. */
    const listen = (o: Open, name: string, ref: Ref) => Effect.gen(function* () {
      const kept = yield* Store.get<{ sum: string; levels: Float32Array }>("levels", ref.sum).pipe(Effect.orElseSucceed(() => undefined)), levels = kept?.levels ?? (yield* stage.ears.ask("levels", { name }))
      if (!kept) yield* Store.put("levels", { sum: ref.sum, levels }).pipe(Effect.ignore)
      if (open !== o) return
      o.desk.levels.set(name, levels); o.desk.core.levels(name, levels)
      // Cuts go into the quiet beside a word, so the worker has to know where that is too.
      stage.pictures.tell("give", { name: `${name} levels`, bytes: new Uint8Array(levels.buffer.slice(0), levels.byteOffset, levels.byteLength) }); o.desk.reload(); o.desk.again(); o.desk.tell("files")
    }).pipe(Effect.ignore)
    /** Brings the smaller copy of a large video, so moving around in it and playing it stay light. Until it's there, and where there's none, the video
     *  itself is shown. */
    const lighten = (o: Open, name: string, ref: Ref, f: FileFacts) => Effect.gen(function* () {
      const alone = stand.get(name)
      const file = here.get(name); if (f.kind !== "video" || !footage.light || !file) return
      if (!alone && Math.min(f.width ?? 0, f.height ?? 0) <= 1088 && !(footage.heavy && (yield* footage.heavy(f)))) return
      const small = yield* footage.light(ref, o.over.signal, file)
      // Meanwhile another file may have come under the same name.
      if (open !== o || o.project.files[name]?.ref.sum !== ref.sum || stand.get(name) !== alone) return
      if (small) lights.set(name, small); if (!alone) { if (small) yield* stage.pictures.ask("light", { name, file: small }); return }
      const shown = small && (yield* stage.pictures.ask("add", { name, file: small, as: alone }).pipe(Effect.map((k) => k.playable), Effect.orElseSucceed(() => false))); if (open !== o) return
      if (!shown) broken.add(name); o.smalls.forget(name); o.desk.again(); o.desk.tell("files")
    }).pipe(Effect.ignore)
    /** What a change of the timeline or of its files means for them: those that are needed and aren't here are missed, and those that are in the video now
     *  are listened to, and get their smaller copy. */
    const tend = (o: Open) => {
      const used = usedIn(o.desk.view.doc); o.desk.missing.clear()
      for (const [n, u] of Object.entries(o.project.files)) {
        if (o.gone.has(n)) { if (used.has(n)) o.desk.missing.add(n); continue }
        if (!here.has(n)) continue
        if (used.has(n) && !o.heard.has(n) && (u.facts.kind === "sound" || u.facts.sound)) { o.heard.add(n); Effect.runFork(listen(o, n, u.ref)) }
        if ((used.has(n) || stand.has(n)) && !o.lit.has(n)) { o.lit.add(n); Effect.runFork(lighten(o, n, u.ref, u.facts)) }
      }
    }
    const applyExternal = Effect.fnUntraced(function* (o: Open, next: Project) {
      if (open !== o) return
      clearTimeout(timer); o.project = { ...o.project, files: { ...o.project.files, ...next.files } }
      for (const [n, u] of Object.entries(next.files)) {
        if (!here.has(n)) {
          const f = yield* footage.find(u.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const })))
          if (f.at === "here") {
            const facts = yield* bring(n, f.file, u.ref).pipe(Effect.orElseSucceed(() => u.facts)); if (open !== o) return
            o.desk.facts.set(n, facts); o.desk.core.facts(n, facts); o.gone.delete(n)
          } else {
            o.desk.facts.set(n, u.facts); o.desk.core.facts(n, u.facts); o.gone.add(n)
          }
        }
      }
      const a = yield* load(o.desk.core, next.timeline, giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts), { who: "Claude" })
      if (!a.ok) return
      o.project = { ...o.project, timeline: o.desk.core.text(), seconds: a.seconds }
      o.desk.refresh(); o.desk.count(); o.desk.again(); stage.pictures.tell("timeline", { text: o.desk.core.text() }); o.desk.tell("open")
      const all = o.desk.core.log(), delta = o.desk.core.log(kept)
      yield* projects.keepPast(o.project.id, delta, all).pipe(Effect.ignore)
      kept = all.at(-1)?.n ?? kept; saved = true; tell()
    })
    /** The first emoji of a video brings the font for them, and then it's drawn again. */
    const smiling = new WeakSet<Core>()
    const smile = async (o: Open) => {
      const core = o.desk.core; if (smiling.has(core) || !smiles(core.text())) return; smiling.add(core)
      if (!await emoji(core, giver(o.project.id, core, o.desk.facts, o.project.texts))) { smiling.delete(core); return } if (open?.desk !== o.desk) return
      const text = core.text(); if (!core.load(text, { who: "me" }).ok) return; o.desk.refresh(); o.desk.again(); stage.pictures.tell("timeline", { text }); o.desk.tell("sel")
    }
    const begin = Effect.fnUntraced(function* (project: Project, core: Core, facts: ReadonlyMap<string, FileFacts>, missing: ReadonlyArray<string>, asks: ReadonlyArray<Ref>, initialSave = true) {
      yield* closeNow; const jobs = exporter.kept ? yield* exporter.kept.of(project.id) : []; strays.clear()
      const desk = new Desk(core, stage.pictures, stage.ears), smalls = new Smalls(stage.pictures), over = new AbortController(), o: Open = { desk, smalls, project, asks, over, gone: new Set(missing), queue: makeQueue(rendering, jobs), heard: new Set(), lit: new Set(), release: () => {} }
      for (const [n, f] of facts) { desk.facts.set(n, f); if (missing.includes(n)) stage.pictures.tell("facts", { name: n, facts: f }) }
      desk.refresh(); desk.count(); desk.now = Math.min(project.at, desk.view.seconds); stage.pictures.tell("timeline", { text: core.text() })
      const off = desk.on((k) => { if (k !== "time" && k !== "live" && k !== "sel" && open) tend(open); if (k === "edit" && open) { byItself(open); void smile(open) } if (k === "edit" || (k === "time" && !projects.watch)) later(k === "edit"); quiet(); if (k !== "time") tell() }), hide = () => { if (document.visibilityState === "hidden" && !saved) void Effect.runPromise(save.pipe(Effect.ignore)) }; document.addEventListener("visibilitychange", hide); addEventListener("pagehide", hide)
      let watcher: Fiber.Fiber<void, never> | undefined
      seen.desk = desk; open = { ...o, release: () => { over.abort(); if (watcher) void Effect.runPromise(Fiber.interrupt(watcher)); off(); document.removeEventListener("visibilitychange", hide); removeEventListener("pagehide", hide); smalls.close(); desk.close(); o.queue.close() } }
      const mine = open; tend(mine); opening = core.text(); keptAt = Date.now()
      if (projects.watch) watcher = yield* Effect.forkDetach(projects.watch(project.id).pipe(Stream.runForEach((next) => applyExternal(mine, next)), Effect.ignore))
      const give = giver(project.id, core, facts, project.texts); desk.letters = () => fonts(core); void desk.letters(); told = ""; kept = core.log().at(-1)?.n ?? 0; saved = !initialSave; tell(); if (initialSave) later(true); return { open: project.id } as Opened
    })

    // ---- saving, by itself
    const later = (changed: boolean) => { if (changed && saved) { saved = false; tell() } clearTimeout(timer); timer = window.setTimeout(() => void Effect.runPromise(save.pipe(Effect.ignore)), changed ? 400 : 1500) }
    let shot = 0, kept = 0
    const save = Effect.gen(function* () {
      const o = open; if (!o) return; clearTimeout(timer)
      const blank = isEmpty(o.desk.view), poster = !blank && (!o.project.poster || Date.now() - shot > 15e3) && !o.desk.missing.size && !o.desk.player.on ? yield* stage.pictures.ask("poster", { width: 640 }).pipe(Effect.orElseSucceed(() => null)) : null; if (poster) shot = Date.now()
      o.project = { ...o.project, timeline: o.desk.core.text(), seconds: o.desk.view.seconds, at: o.desk.time, changed: Date.now(), had: [...new Set([...o.project.had ?? [], ...Object.values(o.project.files).map((u) => u.ref.sum)])], ...(blank ? { poster: undefined } : poster ? { poster } : {}) }
      const res = yield* projects.save(o.project)
      if (res && res.conflict) { yield* applyExternal(o, { ...o.project, timeline: res.conflict.text }); return }
      const all = o.desk.core.log(), past = o.desk.core.log(kept); yield* projects.keepPast(o.project.id, past, all); kept = all.at(-1)?.n ?? kept; if (open === o && !saved) { saved = true; tell() }
    })
    const closeNow: Effect.Effect<void> = Effect.gen(function* () { if (!open) return; const o = open, blank = !projects.home && isEmpty(o.desk.view) && !Object.keys(o.project.files).length && UNNAMED.test(groupOf(o.project).name) && !o.desk.canUndo; if (!blank && (!saved || !o.project.poster && !projects.watch)) yield* save.pipe(Effect.ignore); open = undefined; era++; o.release(); /* Nobody misses a project that nothing was ever put into. */ if (blank && ((yield* projects.list.pipe(Effect.orElseSucceed(() => []))).filter((p) => groupOf(p).id === groupOf(o.project).id).length < 2)) { if (holds === o.project.id) letGo(); /* Its lock is let go a moment later. */ yield* projects.remove(o.project.id).pipe(Effect.retry({ times: 10, schedule: Schedule.spaced(20) }), Effect.ignore) } quiet(); here.clear(); lights.clear(); stand.clear(); broken.clear(); small.clear(); for (const n of Object.keys(o.project.files)) { stage.pictures.tell("drop", { name: n }); stage.ears.tell("drop", { name: n }) } })

    // ---- what the page hears
    const wordsOf = (o: Open): Pick<Facts, "canWrite" | "unwritten"> => { const talk = talkOf(o); if (!talk || o.desk.missing.has(talk)) return { canWrite: false, unwritten: null }; const name = textOf(o, talk), m = name ? madeOf(o.project.texts[name]) : null; return { canWrite: !name, unwritten: m && !m.done ? { model: m.by === MODELS[1]!.name ? "better" : "fast", until: m.until ?? 0 } : null } }
    const tell = () => {
      const o = open; if (!o) return; const d = o.desk, v = d.view, s = d.sel, r = d.range(), l = s?.kind === "layer" ? d.layer(s.id) : undefined, c = v.layers.find((l) => l.kind === "captions"), a = d.core.answer!
      const f: Facts = {
        id: o.project.id, name: titleOf(o.project), video: videoOf(o.project), project: groupOf(o.project).name, group: groupOf(o.project).id, empty: isEmpty(v), speech: v.words.length > 0, seconds: v.seconds, sel: s?.kind === "music" && s.id && s.id !== v.music?.address ? "audio" : s?.kind ?? "none", word: s?.kind === "words" && r && r[0] === r[1] ? v.words[r[0]]!.text : "", single: !!r && r[0] === r[1], clips: v.clips.length, zoomed: (d.chosen?.zoom ?? 1) > 1,
        playing: d.player.on, canUndo: d.canUndo, canRedo: d.canRedo, layer: l ? { id: l.id, kind: l.kind, text: l.text, at: l.at, seconds: l.end - l.start } : null,
        voice: v.voice, music: v.music?.volume ?? 0, song: v.music ? base(String(v.music.json.src)) : "", duck: v.music?.duck ?? true, captions: !!c, look: c?.json.plate ? 2 : c?.json.outline ? 1 : 0, place: c?.at ?? "bottom", canCaption: v.words.length > 0, ...wordsOf(o),
        missing: [...d.missing], asks: o.asks.length > 0, width: a.width, height: a.height, fps: a.fps, refused: d.refused, saved,
      }
      const key = JSON.stringify(f); if (key === told) return; told = key; PubSub.publishUnsafe(news, f)
    }

    // ---- files
    const free = (name: string, taken: (n: string) => boolean) => { let n = base(name).replace(/["\\]/g, ""); for (let i = 2; taken(n); i++) n = `${stem(name)}-${i}${/\.\w+$/.exec(name)?.[0] ?? ""}`; return n }
    /** Reads a transcript, and says so in plain words when it's none. */
    const transcript = Effect.fnUntraced(function* (c: Chosen) {
      const name = chosenName(c)
      const bytes = footage.readBytes ? yield* footage.readBytes(c) : new Uint8Array(yield* Effect.promise(() => ("pc" in c ? new Blob() : c.file).arrayBuffer()))
      if (bytes.length > 60e6) return yield* problem(`${name} is too large for a transcript`, "Choose the file with the words and their times: JSON from Whisper or ElevenLabs, SRT or VTT.")
      return bytes
    })
    const isTimeline = async (c: Chosen) => {
      if ("pc" in c) return undefined
      const f = c.file
      if (!/\.json$/i.test(f.name) || f.size > 20e6) return undefined
      const t = await f.text()
      try { const j = JSON.parse(t) as { clips?: unknown }; return Array.isArray(j.clips) ? t : undefined } catch { return undefined }
    }

    /** Only one video is opened at a time, and what it left behind when that didn't work goes. Two at once would take each other's files where they have the same name. */
    const door = yield* Semaphore.make(1)
    const enter = <A>(e: Effect.Effect<A, Problem>) => door.withPermits(1)(e.pipe(Effect.ensuring(Effect.sync(() => { for (const name of strays) { here.delete(name); lights.delete(name); stand.delete(name); stage.pictures.tell("drop", { name }); stage.ears.tell("drop", { name }) } strays.clear() }))))
    /** Nobody wants to hear what went wrong with a video that isn't open any more. */
    const during = <A>(o: Open | undefined, e: Effect.Effect<A, Problem>) => e.pipe(Effect.catch((p) => open === o && p !== overtaken ? Effect.fail(p) : Effect.succeed(undefined)))
    const start: Shape["start"] = Effect.fn("Studio.start")(function* (files) {
      if (!files.length) return { gathering: { name: "", missing: [] } }
      yield* closeNow; const packed = files.find(isPack); if (packed && "file" in packed) return yield* unpacking(packed.file)
      for (const c of files) { const text = yield* Effect.promise(() => isTimeline(c)); if (text) { waiting = { name: stem(chosenName(c)), text, files: files.filter((x) => x !== c) }; return yield* tryGather } }
      const media = files.filter((c) => !TEXTS.test(chosenName(c))), texts = files.filter((c) => TEXTS.test(chosenName(c))); if (!media.length) return yield* problem("Choose the video too", "A transcript needs the recording it belongs to. Choose both files together.")
      const used: Record<string, Used> = {}, facts = new Map<string, FileFacts>(), clips: Json[] = [], audio: Json[] = []
      for (const c of media) {
        const { ref } = yield* footage.add(c), same = Object.entries(used).find(([, u]) => u.ref.sum === ref.sum)
        const name = same?.[0] ?? footage.srcOf?.(ref) ?? free(chosenName(c), (n) => n in used)
        const found = same ? undefined : yield* footage.find(ref)
        const f = same?.[1].facts ?? (yield* bring(name, found?.at === "here" ? found.file : chosenMedia(c), ref))
        used[name] = { ref, facts: f }; facts.set(name, f)
        if (f.kind === "sound") audio.push({ id: "music", src: name, volume: 0.3, duck: true, fadeOut: 2 }); else clips.push({ id: `clip-${clips.length + 1}`, src: name, ...(f.kind === "picture" ? { duration: 4 } : {}) })
      }
      if (!clips.length) return yield* problem("Choose a video or a picture", "Sound alone makes no video. Add the music once a video is open.")
      const said: Record<string, Uint8Array> = {}, words: Record<string, string> = {}, talk = Object.entries(used).find(([, u]) => u.facts.kind === "video" && u.facts.sound)?.[0]
      for (const t of texts) if (talk) { const ref = "pc" in t ? { sum: t.pc.sum, size: t.pc.size, name: t.pc.name } : undefined; const name = (ref && footage.srcOf?.(ref)) ?? free(chosenName(t), (n) => n in said || n in used); said[name] = yield* transcript(t); words[talk] = name }
      const doc = { clips, ...(audio.length ? { audio: audio.slice(0, 1) } : {}), ...(Object.keys(words).length ? { words } : {}), files: Object.fromEntries(Object.entries(used).map(([n, u]) => [n, u.ref])) }
      return yield* put(stem(chosenName(media[0]!)), JSON.stringify(doc), used, said, facts, [], "Video 1")
    })
    const put = Effect.fnUntraced(function* (name: string, text: string, used: Record<string, Used>, texts: Record<string, Uint8Array>, facts: ReadonlyMap<string, FileFacts>, missing: ReadonlyArray<string> = [], video = name, group?: Group) {
      const home = projects.home ? yield* projects.home : group ?? { id: crypto.randomUUID(), name }, id = projects.newId ? yield* projects.newId(name) : crypto.randomUUID()
      const core = yield* coreFor(text), give = giver(id, core, facts, texts), a = yield* load(core, gathered(text), give)
      if (!a.ok) return yield* problem(`${name} can't be opened`, a.errors.slice(0, 2).map((e) => e.message).join(" ") || "Scar can't read it.")
      yield* locked(id)
      return yield* begin({ id, name: projects.home ? stem(id) : video, in: home, changed: Date.now(), seconds: a.seconds, timeline: core.text(), files: used, texts, at: 0 }, core, facts, missing, [])
    })
    const giver = (projectId: string, core: Core, facts: ReadonlyMap<string, FileFacts>, texts: Readonly<Record<string, Uint8Array>>) => {
      for (const [n, f] of facts) core.facts(n, f)
      return async (w: string) => {
        const t = texts[w]; if (t) { core.file(w, t); stage.pictures.tell("give", { name: w, bytes: t }); return true }
        if (footage.want && !w.endsWith(" levels")) {
          const got = await Effect.runPromise(footage.want(projectId, w).pipe(Effect.orElseSucceed(() => undefined)))
          if (got?.kind === "font") { core.font(w, got.family, got.src); core.file(got.src, got.bytes); stage.pictures.tell("give", { name: got.src, bytes: got.bytes }); stage.pictures.tell("give", { name: w, bytes: new TextEncoder().encode(`${got.family}\n${got.src}`) }); return true }
          if (got?.kind === "file") { small.set(w, got.bytes); core.file(w, got.bytes); stage.pictures.tell("give", { name: w, bytes: got.bytes }); return true }
        }
        return false
      }
    }
    /** Which files a timeline names, as it writes them. */
    const named = (text: string) => { const j = JSON.parse(text) as { clips: Json[]; layers?: Json[]; audio?: Json[]; words?: Record<string, string> }, all = new Set<string>(); for (const x of [...j.clips, ...j.layers ?? [], ...j.audio ?? []]) for (const k of ["src", "sound", "of"]) if (typeof x[k] === "string") all.add(x[k]); for (const [a, b] of Object.entries(j.words ?? {})) { all.add(a); all.add(b) } for (const [, n] of text.matchAll(/"([^"\\]+\.cube)"/gi)) all.add(n!); return [...all] }
    const tryGather: Effect.Effect<Opened, Problem> = Effect.gen(function* () {
      const w = waiting!, need = named(w.text), by = new Map<string, Chosen>(), missing: string[] = [], other: string[] = [], known = new Map<Chosen, string>()
      // Cameras give many files the same name, and people rename them. So what's in a file counts, wherever the timeline says what that was.
      const sums = (JSON.parse(w.text) as { files?: Record<string, Ref> }).files ?? {}, sum = (c: Chosen) => Effect.promise(async () => { let s = known.get(c); if (s === undefined) known.set(c, s = "pc" in c ? c.pc.sum : (await sumOf(c.file, c.file.name)).sum); return s })
      for (const n of need) {
        const same = w.files.filter((c) => chosenName(c).toLowerCase() === base(n).toLowerCase()), want = sums[n]?.sum; if (!want) { if (same[0]) by.set(n, same[0]); else missing.push(n); continue }
        for (const c of [...same, ...w.files.filter((c) => !same.includes(c))]) if ((yield* sum(c)) === want) { by.set(n, c); break } if (!by.has(n)) (same.length ? other : missing).push(n)
      }
      if (other.length) { const all = other.map(base).join(", "); return yield* other.length === 1 ? problem(`${all} is a different file`, `This video uses a different clip with the same name. Find the original ${all}.`) : problem(`${other.length} files don't match this video`, `This video uses different clips with the same names. Find the originals: ${all}.`) }
      if (missing.length) return { gathering: { name: w.name, missing } } as Opened
      const used: Record<string, Used> = {}, texts: Record<string, Uint8Array> = {}, facts = new Map<string, FileFacts>()
      for (const n of need) { const c = by.get(n)!; if (TEXTS.test(n) || TABLE.test(n)) texts[n] = yield* transcript(c); else { const { ref } = yield* footage.add(c), found = yield* footage.find(ref), f = yield* bring(n, found.at === "here" ? found.file : chosenMedia(c), ref); used[n] = { ref, facts: f }; facts.set(n, f) } }
      waiting = undefined; return yield* put(w.name, w.text, used, texts, facts)
    })
    const locked = (id: string) => Effect.callback<boolean>((resume) => { if (!navigator.locks) return resume(Effect.succeed(true)); void navigator.locks.request(`scar ${id}`, { ifAvailable: true }, (l) => { resume(Effect.succeed(!!l)); return l ? new Promise<void>((done) => { unlock?.(); unlock = done; holds = id }) : undefined }) })
    let unlock: (() => void) | undefined, /** The video whose lock that is. */ holds = ""

    const letGo = () => { unlock?.(); unlock = undefined; holds = "" }
    const openIt: Shape["open"] = Effect.fn("Studio.open")(function* (id) {
      if (open?.project.id === id) return { open: id }
      const p = yield* projects.open(id); if (!p) return yield* problem("This video isn't here", "It was deleted, or made in another browser. Choose one from the list.")
      if (!(yield* locked(id))) return yield* problem(`${p.name} is open in another tab`, "Go on there, or close that tab and open it here again.")
      yield* closeNow; return yield* opening_(id, p).pipe(Effect.tapError(() => Effect.sync(letGo)))
    }, enter)
    /** Brings what other videos of the project have in their pools. A file that was taken out of this one's stays out. */
    const shared = (p: Project, others: ReadonlyArray<Project>, past: ReadonlyArray<Happened>): readonly [Project, ReadonlyArray<Happened>] => {
      const had = new Set([...p.had ?? [], ...Object.values(p.files).map((u) => u.ref.sum)]), more: Record<string, Used> = {}, names = new Map<string, string>(), doc = JSON.parse(p.timeline) as { bins?: unknown; files?: Record<string, Ref> }
      for (const s of others) for (const i of itemsOf(JSON.parse(s.timeline))) { const u = s.files[i.src]; if (!u?.ref.sum || had.has(u.ref.sum)) continue; had.add(u.ref.sum); const n = free(i.src, (x) => x in p.files || x in more); more[n] = u; names.set(n, i.name !== base(i.src) ? i.name : "") }
      if (!names.size) return [p, past]; const refs = Object.fromEntries(Object.entries(more).map(([n, u]) => [n, u.ref]))
      const into = (was: ReturnType<typeof binsOf>) => { let bins = was; for (const [n, name] of names) { if (bins.some((b) => b.files?.[n])) continue; bins = putIn(bins, [n], "master"); if (name) bins = about(bins, n, { name }) } return bins }
      return [{ ...p, files: { ...p.files, ...more }, timeline: JSON.stringify({ ...doc, bins: into(binsOf(doc)), files: { ...doc.files, ...refs } }), had: [...had] }, asAlways(past, refs, into)]
    }
    const opening_ = Effect.fnUntraced(function* (id: string, was: Project) {
      const others = projects.home ? [] : ((yield* projects.list.pipe(Effect.orElseSucceed(() => []))) as ReadonlyArray<Project>).filter((x) => x.id !== id && groupOf(x).id === groupOf(was).id), before = yield* projects.past(id).pipe(Effect.orElseSucceed(() => [])), [p, past] = others.length ? shared({ ...was, timeline: gathered(was.timeline) }, others, before) : [was, before]
      const core = yield* coreFor(p.timeline), facts = new Map(Object.entries(p.files).map(([n, u]) => [n, u.facts])), missing: string[] = [], asks: Ref[] = [], need = usedIn(JSON.parse(p.timeline)), later: string[] = []
      for (const [n, u] of Object.entries(p.files)) { if (!need.has(n)) { later.push(n); continue } const f = yield* footage.find(u.ref); if (f.at === "here") yield* bring(n, f.file, u.ref).pipe(Effect.tap((known) => Effect.sync(() => { facts.set(n, known) })), Effect.catch(() => Effect.sync(() => { missing.push(n) }))); else { missing.push(n); if (f.at === "asks") asks.push(u.ref) } }
      const a = yield* load(core, gathered(p.timeline), giver(id, core, facts, p.texts), { past }); if (!a.ok) return yield* problem(`${p.name} can't be opened`, a.errors[0]?.message ?? "Scar can't read it.")
      const files = Object.fromEntries(Object.entries(p.files).map(([n, u]) => [n, { ...u, facts: facts.get(n) ?? u.facts }]))
      if (past !== before) yield* projects.keepPast(id, past, past)
      const done = yield* begin({ ...p, files, seconds: a.seconds }, core, facts, missing, asks, !projects.watch); if (open) yield* Effect.forkDetach(follow(open, later)); return done
    })
    /** What only lies in the media pool comes after the video is on the screen, one file after the other. */
    const follow = (o: Open, names: ReadonlyArray<string>) => Effect.gen(function* () {
      for (const n of names) {
        if (open !== o) return; const u = o.project.files[n]!, f = yield* footage.find(u.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const }))); if (open !== o) return
        if (f.at === "here") yield* back(o, n, f.file).pipe(Effect.catch((p) => Effect.sync(() => { if (open === o && p !== overtaken) broken.add(n) }))); else { o.gone.add(n); if (f.at === "asks") o.asks = [...o.asks, u.ref] }
        if (open !== o) return; o.desk.tell("files")
      }
    })
    const back = Effect.fnUntraced(function* (o: Open, name: string, file: MediaFile) { const u = o.project.files[name]!, f = yield* bring(name, file, u.ref); o.project = { ...o.project, files: { ...o.project.files, [name]: { ...u, facts: f } } }; o.desk.facts.set(name, f); o.desk.core.facts(name, f); o.gone.delete(name); o.heard.delete(name); o.lit.delete(name); o.smalls.forget(name); tend(o) })
    const after = (o: Open) => { o.asks = o.asks.filter((r) => [...o.gone].some((n) => o.project.files[n]?.ref.sum === r.sum)); o.desk.again(); o.desk.tell("files") }

    /** Forgets a file again that turned out to be of no use. One that was known before belongs to another project, or to one that can still be brought back. */
    const unwanted = ({ ref, fresh }: Added) => fresh ? footage.remove(ref).pipe(Effect.ignore) : Effect.void
    /** Takes a file into the project, under a name of its own. The same file twice is one file. */
    const receive = Effect.fnUntraced(function* (o: Open, c: Chosen) {
      const { ref, fresh } = yield* footage.add(c), same = Object.entries(o.project.files).find(([, u]) => u.ref.sum === ref.sum), name = same?.[0] ?? footage.srcOf?.(ref) ?? free(chosenName(c), (n) => n in o.project.files)
      const found = same && !o.gone.has(name) ? undefined : yield* footage.find(ref)
      const f = same && !o.gone.has(name) ? same[1].facts : yield* bring(name, found?.at === "here" ? found.file : chosenMedia(c), ref).pipe(Effect.tapError((p) => same || p === overtaken ? Effect.void : unwanted({ ref, fresh })))
      o.gone.delete(name); o.desk.facts.set(name, f); o.desk.core.facts(name, f); o.project = { ...o.project, files: { ...o.project.files, [name]: { ref, facts: f } } }; return { name, ref, f }
    })
    const keep: Shape["keep"] = Effect.fn("Studio.keep")(function* (file) {
      const o = open; if (!o) return undefined
      const { ref, name } = yield* receive(o, footage.keep ? yield* footage.keep(file) : { file })
      return { src: name, known: step.footage(name, ref) }
    })
    const add: Shape["add"] = Effect.fn("Studio.add")(function* (files) {
      const o = open; if (!o) return; const d = o.desk
      for (const c of files) {
        const cname = chosenName(c)
        if (TEXTS.test(cname)) {
          const src = pieceAt(d.view, d.time)?.clip.src, talk = src && d.facts.get(src)?.sound ? src : Object.entries(o.project.files).find(([, u]) => u.facts.kind === "video" && u.facts.sound)?.[0]; if (!talk) return yield* problem("No video with sound for this transcript", "Open a video with sound first, then its transcript.")
          const ref = "pc" in c ? { sum: c.pc.sum, size: c.pc.size, name: c.pc.name } : undefined
          const name = (ref && footage.srcOf?.(ref)) ?? free(cname, (n) => n in o.project.texts || n in o.project.files), bytes = yield* transcript(c); d.core.file(name, bytes); stage.pictures.tell("give", { name, bytes })
          if (!d.edit([step.set("words", { ...d.view.doc.words, [talk]: name })], { sel: null })) return yield* problem(`${cname} isn't a transcript Scar can read`, `${d.refused} It needs words with their times: JSON from Whisper or ElevenLabs, SRT or VTT.`)
          o.project = { ...o.project, texts: { ...o.project.texts, [name]: bytes } }; d.tell("open"); continue
        }
        const { name, ref, f } = yield* receive(o, c)
        const here = d.time, over = pieceAt(d.view, here), known = step.footage(name, ref), lies = step.set("bins", binsOf(d.view.doc).some((b) => b.files?.[name]) ? binsOf(d.view.doc) : putIn(binsOf(d.view.doc), [name], "master"))
        // A track that's locked stays as it is: what would go there finds another one, and music that lies there isn't replaced.
        const until = round(Math.min(d.view.seconds, here + 3)), on = (list: "layers" | "audio", from: number, to?: number) => { const track = d.cutter.freeTrack(list, from, to); return track ? { track } : {} }, had = d.view.music, song = had && !d.cutter.isShut("audio", (d.view.doc.audio ?? []).indexOf(had.json)) ? had : undefined, ids = new Set((d.view.doc.audio ?? []).map((a) => a.id)); let id = "music"; for (let i = 2; ids.has(id); i++) id = `music-${i}`
        // The first clip takes the place of the room that an empty video is.
        const ok = f.kind !== "sound" && isEmpty(d.view) ? d.edit([step.set("clips", [{ id: "clip-1", src: name, ...(f.kind === "picture" ? { duration: 4 } : {}) }]), known, lies]) : f.kind === "sound" ? d.edit([song ? step.set(`${song.address}.src`, name) : step.add("audio", { id, src: name, volume: 0.3, duck: true, fadeOut: 2, ...on("audio", 0) }), known, lies], { sel: { kind: "music", ...(had && !song ? { id } : {}) } })
          : f.kind === "picture" ? d.edit([step.add("layers", { type: "image", src: name, start: round(here), end: until, at: "top-right", width: "36%", radius: 24, enter: "rise", exit: "fade", ...on("layers", here, until) }), known, lies])
          : d.edit([step.add("clips", { src: name }, over && over.clip.json.id ? { after: over.clip.id } : {}), known, lies])
        if (!ok) return yield* problem(`${cname} can't be added`, d.refused)
        if (f.kind === "picture") { const l = d.view.layers[d.view.layers.length - 1]; if (l) d.select({ kind: "layer", id: l.id }) }
      }
      later(true)
    })
    const table: Shape["table"] = Effect.gen(function* () {
      const o = open, c = (yield* footage.choose("table", false))[0]; if (!o || !c) return undefined
      const cname = chosenName(c); if (!TABLE.test(cname)) return yield* problem(`${cname} is not a LUT file`, "Choose a file that ends in .cube.")
      // Served by the computer, it keeps the name it has there, because the export reads it from the disk.
      const { ref } = yield* footage.add(c), name = footage.srcOf?.(ref) ?? free(cname, (n) => n in o.project.texts || n in o.project.files), bytes = yield* transcript(c)
      o.desk.core.file(name, bytes); stage.pictures.tell("give", { name, bytes }); o.project = { ...o.project, texts: { ...o.project.texts, [name]: bytes } }; return name
    })
    const round = (x: number) => Math.round(x * 1000) / 1000

    // ---- the media pool
    /** Files that were missing, shown again. On a computer one can lie somewhere else now, and then the timeline names that place. */
    const finding = Effect.fnUntraced(function* (o: Open, files: ReadonlyArray<Chosen>, only?: string) {
      for (const c of files) {
        const cname = chosenName(c), { ref, fresh } = yield* footage.add(c), lost = only ? [only] : [...o.desk.missing, ...o.gone], alike = (n: string) => base(n).toLowerCase() === cname.toLowerCase()
        // An old timeline doesn't say what was in its files. Then the name has to do.
        const name = lost.find((n) => o.project.files[n]?.ref.sum === ref.sum) ?? lost.find((n) => !o.project.files[n]?.ref.sum && alike(n))
        if (!name) {
          yield* Object.values(o.project.files).some((u) => u.ref.sum === ref.sum) ? Effect.void : unwanted({ ref, fresh })
          return yield* problem(lost.some(alike) ? `This is another ${cname}` : `${cname} isn't the file that's missing`, `It has other contents than the one this video was made with. Look for ${[...new Set(lost)].join(", ")}, as it was.`, "find")
        }
        const got = yield* footage.find(ref), file = got.at === "here" ? got.file : chosenMedia(c), now = footage.srcOf?.(ref) ?? name
        if (now !== name) { const f = yield* bring(now, file, ref), { [name]: _, ...rest } = o.project.files; o.project = { ...o.project, files: { ...rest, [now]: { ref, facts: f } } }; o.gone.delete(name); o.desk.facts.set(now, f); o.desk.core.facts(now, f); if (!o.desk.edit([...renamed(o.desk.view.doc, name, now), step.footage(now, ref)])) return yield* problem(`${cname} can't take the place of ${name}`, o.desk.refused) }
        else { o.project = { ...o.project, files: { ...o.project.files, [name]: { ...o.project.files[name]!, ref } } }; yield* back(o, name, file) }
      }
      tend(o); after(o)
    })
    let groups = 0

    // ---- versions, and a project as one file
    const MANY = 60, EVERY = 10 * 60e3
    let opening = "", keptAt = 0
    /** Keeps how a video is, unless the newest version is the same. Of those without a name the oldest go first. */
    const remember = Effect.fnUntraced(function* (o: Open, name: string, text: string) {
      const all = [...yield* projects.versions(o.project.id)].sort((a, b) => a.at - b.at), last = all.at(-1); keptAt = Date.now(); if (last?.text === text) { if (name) yield* projects.keepVersions(o.project.id, [...all.slice(0, -1), { ...last, name }]); return }
      all.push({ at: Date.now(), name, text, seconds: o.desk.view.seconds }); while (all.length > MANY) all.splice(Math.max(0, all.findIndex((v) => !v.name)), 1); yield* projects.keepVersions(o.project.id, all)
    })
    /** By itself: how it was before the first change of a sitting, and then every ten minutes of work. */
    const byItself = (o: Open) => { if (opening) { const text = opening; opening = ""; Effect.runFork(remember(o, "", text).pipe(Effect.ignore)) } else if (Date.now() - keptAt > EVERY) Effect.runFork(remember(o, "", o.desk.core.text()).pipe(Effect.ignore)) }
    /** The videos of a project as they are now, the one that's open as it is on the screen. */
    const sisters = Effect.fnUntraced(function* (group: string) {
      const o = open; if (o) yield* save; const all = (yield* projects.list) as ReadonlyArray<Project>, mine = all.filter((p) => groupOf(p).id === group).sort((a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }))
      if (!projects.watch) return mine
      // Of a folder only the one that's open is packed: the others were never read.
      return o ? [o.project] : []
    })
    /** Every small file a video names, as it's needed to draw it. */
    const smallsOf = (p: Project) => Object.entries(open?.project.id === p.id ? { ...Object.fromEntries(small), ...p.texts } : p.texts)
    const neat = (text: string) => JSON.stringify(JSON.parse(text), null, 2)
    const packing = Effect.fnUntraced(function* (group: string, all: boolean, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void) {
      const videos = yield* sisters(group); if (!videos.length) return yield* problem("This project isn't here", "It was deleted, or made in another browser.")
      const utf = (s: string) => new Blob([s]), free_ = (folder: string, had: Set<string>, n: string) => { const neat = fileName(base(n)); let m = neat; for (let i = 2; had.has(m.toLowerCase()); i++) m = `${stem(neat)}-${i}${/\.\w+$/.exec(neat)?.[0] ?? ""}`; had.add(m.toLowerCase()); return `${folder}${m}` }
      // A file that several videos have goes in once. It's known by what's in it, since each video can call it something else.
      const media = new Map<string, { path: string; u: Used; body: Blob | MediaFile | undefined }>(), texts = new Map<string, { path: string; body: Blob }>(), inMedia = new Set<string>(), inTexts = new Set<string>(), inRoot = new Set(["project.json"]), lost = new Set<string>(), shut = new Map<string, string>(), told: Packed[] = [], sheets: Entry[] = [], entry = (name: string, body: Blob): Entry => ({ name, body, size: body.size })
      for (const p of videos) {
        const names = new Map<string, string>(), need = usedIn(JSON.parse(p.timeline)), mine = open?.project.id === p.id ? open : undefined
        for (const [n, u] of Object.entries(p.files)) {
          const key = u.ref.sum || `${p.id} ${n}`; let m = media.get(key)
          if (!m) { const at = !all ? undefined : mine && here.has(n) && !mine.gone.has(n) ? here.get(n) : yield* footage.find(u.ref).pipe(Effect.map((f) => { if (f.at === "asks") shut.set(key, n); return f.at === "here" ? f.file : undefined }), Effect.orElseSucceed(() => undefined)); media.set(key, m = { path: at ? free_("media/", inMedia, n) : n, u, body: at }) }
          names.set(n, m.path); if (all && !m.body && (need.has(n) || shut.has(key))) lost.add(n)
        }
        for (const [n, bytes] of smallsOf(p)) { const key = `${base(n)} ${bytes.length} ${yield* Effect.promise(async () => (await sumOf(new Blob([bytes as Uint8Array<ArrayBuffer>]), n)).sum)}`; let t = texts.get(key); if (!t) texts.set(key, t = { path: free_("files/", inTexts, n), body: new Blob([bytes as Uint8Array<ArrayBuffer>]) }); names.set(n, t.path) }
        const file = free_("", inRoot, `${fileName(titleOf(p))}.json`); sheets.push(entry(file, utf(neat(relabelled(p.timeline, names)))))
        told.push({ file, name: videoOf(p), seconds: p.seconds, versions: (yield* projects.versions(p.id).pipe(Effect.orElseSucceed(() => []))).map((v) => ({ ...v, text: relabelled(v.text, names) })) })
      }
      if (shut.size) return yield* problem(`Allow access to ${shut.size === 1 ? [...shut.values()][0] : `${shut.size} files`}`, "Export again and confirm when the browser asks for permission.")
      if (lost.size) return yield* problem(lost.size === 1 ? `${[...lost][0]} is missing` : `${lost.size} files are missing`, "Find it first, or export the project without its clips.", "find")
      const about: About = { scar: 2, name: groupOf(videos[0]!).name, videos: told, files: Object.fromEntries([...media.values()].map((m) => [m.path, { ref: m.u.ref, facts: m.u.facts, here: !!m.body }])), texts: [...texts.values()].map((t) => t.path) }
      const list = [entry("project.json", utf(JSON.stringify(about))), ...sheets, ...[...texts.values()].map((t) => entry(t.path, t.body)), ...[...media.values()].flatMap((m) => m.body ? [{ name: m.path, body: m.body, size: m.body instanceof Blob ? m.body.size : m.u.ref.size }] : [])]
      yield* Effect.tryPromise({ try: (signal) => pack(list, write, on, signal), catch: (e) => explain(e, "export the project") })
    })
    /** Clips of a project that the browser only reads after another yes, which takes a press. */
    const asking = Effect.fnUntraced(function* (group: string) { const all = new Map<string, Ref>(); for (const p of yield* sisters(group)) for (const u of Object.values(p.files)) if (!all.has(u.ref.sum) && (yield* footage.find(u.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const })))).at === "asks") all.set(u.ref.sum, u.ref); return [...all.values()] })
    /** One video as `scar` reads it, beside its clips: the timeline, and the small files it names. */
    const sheet = Effect.fnUntraced(function* (id: string) {
      if (open?.project.id === id) yield* save; const p = open?.project.id === id ? open.project : yield* projects.open(id); if (!p) return yield* problem("This video isn't here", "It was deleted, or made in another browser.")
      return { name: fileName(titleOf(p)), text: neat(p.timeline), smalls: smallsOf(p).filter(([n]) => p.timeline.includes(JSON.stringify(n))) }
    })
    const isPack = (c: Chosen) => /\.scar$/i.test(chosenName(c)) && !("pc" in c)
    /** Opens a project that was saved as one file. Its footage goes where this one keeps footage, unless it's there already. */
    const unpacking = Effect.fnUntraced(function* (file: File): Effect.fn.Return<Opened, Problem> {
      const all = yield* Effect.tryPromise({ try: () => unpack(file), catch: (e) => problem(`${file.name} can't be opened`, e instanceof Error ? e.message : String(e)) }), bad = problem(`${file.name} can't be opened`, "Not a valid Scar project file, or the file is damaged."), body = (n: string) => Effect.tryPromise({ try: async () => { const b = all.get(n); if (!b || b.size > 64 << 20) throw bad; return JSON.parse(await b.text()) as unknown }, catch: () => bad })
      const said = yield* body("project.json"); if (typeof said !== "object" || said === null) return yield* bad
      const number = (said as { scar?: unknown }).scar; if (number !== 1 && number !== 2) return yield* problem(`${file.name} can't be opened`, "It was saved by a newer version of Scar.")
      const about = aboutOf(said); if (!about || about.videos.length > 500) return yield* bad
      const docs: string[] = []; for (const v of about.videos) { const doc = yield* body(v.file); if (typeof doc !== "object" || doc === null || !Array.isArray((doc as { clips?: unknown }).clips)) return yield* bad; docs.push(JSON.stringify(doc)) }
      // Every video has to be one this version reads, before anything of it is kept.
      const brought: Record<string, Uint8Array> = {}; for (const n of about.texts) { const b = all.get(n); if (b && b.size > 60e6) return yield* bad; if (b) brought[n] = new Uint8Array(yield* Effect.promise(() => b.arrayBuffer())) }
      for (const [i, doc] of docs.entries()) { const core = yield* coreFor(doc), a = yield* load(core, doc, giver("", core, new Map(Object.entries(about.files).map(([n, f]) => [n, f.facts])), brought)); if (!a.ok) return yield* problem(`${file.name} can't be opened`, `${about.videos[i]!.name || "Video"}: ${a.errors[0]?.message ?? "Scar can't read it."}`) }
      // The first video opens. What only the others have is kept for them, and isn't handed to the page.
      const mine = new Set([...usedIn(JSON.parse(docs[0]!)), ...binsOf(JSON.parse(docs[0]!)).flatMap((b) => Object.keys(b.files ?? {}))]), used: Record<string, Used> = {}, facts = new Map<string, FileFacts>(), texts: Record<string, Uint8Array> = {}, missing: string[] = [], names = new Map<string, string>()
      for (const [n, f] of Object.entries(about.files)) {
        const inside = f.here ? all.get(n) : undefined, plain = free(f.ref.name || base(n), (x) => x in used); let at = yield* footage.find(f.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const })))
        if (at.at !== "here" && inside) {
          // Its sum says which file it is everywhere from now on, so it has to be that one.
          if ((yield* Effect.promise(() => sumOf(inside, plain))).sum !== f.ref.sum) return yield* problem(`${file.name} can't be opened`, `${plain} inside the bundle does not match the original file.`)
          if (footage.unpack) yield* footage.unpack(inside, plain, f.ref); else yield* footage.add({ file: new File([inside], plain, { type: f.facts.kind === "picture" ? `image/${/\.jpe?g$/i.test(plain) ? "jpeg" : plain.split(".").pop()}` : "" }) }); at = yield* footage.find(f.ref); if (at.at !== "here") at = { at: "here", file: new File([inside], plain) } }
        const name = footage.srcOf?.(f.ref) ?? plain; names.set(n, name); used[name] = { ref: f.ref, facts: f.facts }; if (!mine.has(n)) continue
        if (at.at === "here") { const k = yield* bring(name, at.file, f.ref); used[name] = { ref: f.ref, facts: k }; facts.set(name, k) } else { missing.push(name); facts.set(name, f.facts) }
      }
      for (const n of about.texts) { const b = all.get(n), bytes = brought[n]; if (!b || !bytes) continue; let name = base(n); if (footage.unpack) { const ref = yield* Effect.promise(() => sumOf(b, name)); yield* footage.unpack(b, name, ref); name = footage.srcOf?.(ref) ?? name } names.set(n, name); texts[name] = bytes }
      const group = projects.home ? undefined : { id: crypto.randomUUID(), name: about.name || stem(file.name) }, versionsOf = (v: Packed) => v.versions.slice(0, MANY).map((x) => ({ ...x, text: relabelled(x.text, names) })), keepAll = (id: string, v: Packed) => v.versions.length ? projects.keepVersions(id, versionsOf(v)).pipe(Effect.ignore) : Effect.void
      const own = (doc: string) => { const d = JSON.parse(doc) as Parameters<typeof usedIn>[0], has = new Set([...usedIn(d), ...binsOf(d).flatMap((b) => Object.keys(b.files ?? {}))]); return { files: Object.fromEntries(Object.entries(used).filter(([n]) => has.has(n))), texts: Object.fromEntries(Object.entries(texts).filter(([n]) => doc.includes(JSON.stringify(n)))) } }
      // The first ones called every timeline the same.
      const title = (v: Packed) => projects.home ? number === 1 ? fileName(v.name || stem(file.name)) : v.file.replace(/\.json$/i, "") : v.name || "Video 1"
      const first = about.videos[0]!, doc = relabelled(docs[0]!, names), done = yield* put(projects.home ? title(first) : about.name || stem(file.name), doc, own(gathered(doc)).files, texts, facts, missing, title(first), group); if (!("open" in done)) return done; yield* keepAll(done.open, first)
      const kept_: string[] = []
      yield* Effect.gen(function* () { for (const [i, v] of about.videos.entries()) { if (!i) continue; const timeline = gathered(relabelled(docs[i]!, names)), id = projects.newId ? yield* projects.newId(title(v)) : crypto.randomUUID(); yield* projects.save({ id, name: title(v), in: group, changed: Date.now() - i, seconds: v.seconds, timeline, ...own(timeline), at: 0 }); kept_.push(id); yield* keepAll(id, v) } }).pipe(Effect.tapError(() => Effect.gen(function* () { yield* closeNow; for (const id of [...kept_, done.open]) yield* projects.remove(id).pipe(Effect.ignore) })))
      return done
    }, (e, file) => e.pipe(Effect.catchDefect((x) => { console.error(x); return Effect.fail(problem(`${file.name} can't be opened`, "Not a valid Scar project file, or the file is damaged.")) })))
    const collect = Effect.fnUntraced(function* (o: Open, files: ReadonlyArray<Brought>, bin: string) {
      const together = `pool ${++groups}`, bad: Array<{ name: string; p: Problem }> = []
      for (const { chosen: c, folders = [] } of files) {
        if (open !== o) return
        // A transcript belongs to the recording that's open.
        yield* (TEXTS.test(chosenName(c)) ? add([c]) : receive(o, c).pipe(Effect.flatMap(({ name, ref }) => Effect.suspend(() => {
          const d = o.desk, at = folderIn(binsOf(d.view.doc), folders, bin); tend(o)
          return d.edit([step.footage(name, ref), step.set("bins", putIn(at.bins, [name], at.id))], { together }) ? Effect.void : Effect.fail(problem(`${chosenName(c)} can't be added`, d.refused))
        })))).pipe(Effect.catch((p) => Effect.sync(() => { if (p !== overtaken) bad.push({ name: chosenName(c), p }) })))
      }
      later(true); const [first] = bad; if (!first) return
      return yield* bad.length === 1 ? first.p : problem(`${bad.length} files can't be used`, `${bad.slice(0, 6).map((b) => b.name).join(", ")}${bad.length > 6 ? " and others" : ""}. ${first.p.title}. ${first.p.words}`)
    })
    const pool: Shape["pool"] = (say) => {
      const go = (e: (o: Open) => Effect.Effect<unknown, Problem>) => { const o = open; if (o) void Effect.runPromise(during(o, e(o)).pipe(Effect.catch((p) => Effect.sync(() => say(p))))) }
      // A subclip is the file it's a part of, and only as long as that part.
      const sub = (n: string) => open && subOf(open.desk.view.doc, n), real = (n: string) => sub(n)?.of ?? n
      return {
        known: (n) => { const s = sub(n), u = open?.project.files[s?.of ?? n]; return s && u ? { ...u, facts: { ...u.facts, seconds: s.end - s.start, ...(u.facts.sound ? { sound: { ...u.facts.sound, seconds: s.end - s.start } } : {}) } } : u }, state: (name) => { const o = open, n = real(name); return !o ? "gone" : o.gone.has(n) || !(n in o.project.files) ? o.asks.some((r) => r.sum === o.project.files[n]?.ref.sum) ? "asks" : "gone" : broken.has(n) ? "broken" : stand.has(n) && !lights.has(n) ? "making" : "here" },
        held: (name) => { const o = open, s = sub(name), n = s?.of ?? name, file = here.get(n), u = o?.project.files[n]; return file && u && !broken.has(n) && !(stand.has(n) && !lights.has(n)) ? { file: stand.has(n) ? lights.get(n)! : file, copy: stand.has(n), sound: file, light: stand.has(n) ? undefined : lights.get(n), facts: u.facts, ...(s ? { part: [s.start, s.end] as const } : {}) } : undefined },
        choose: (bin, folder) => go((o) => footage.choose(folder ? "folder" : "any", true).pipe(Effect.flatMap((all) => collect(o, all.map((chosen) => ({ chosen, folders: foldersOf(chosen) })), bin)))),
        bring: (files, bin) => go((o) => collect(o, files, bin)),
        find: (name) => go((o, n = real(name)) => o.asks.some((r) => r.sum === o.project.files[n]?.ref.sum) ? footage.allow(o.asks).pipe(Effect.andThen(Effect.suspend(() => allowed(o)))) : footage.choose("any", false).pipe(Effect.flatMap((all) => all.length ? finding(o, all, n) : Effect.void))),
      }
    }
    const foldersOf = (c: Chosen) => "pc" in c ? [] : (c.folders ?? c.file.webkitRelativePath.split("/").slice(0, -1))
    /** Files the browser has given its yes for. */
    const allowed = Effect.fnUntraced(function* (o: Open) { for (const n of [...o.gone]) { const u = o.project.files[n]; if (!u) continue; const f = yield* footage.find(u.ref); if (f.at === "here") yield* back(o, n, f.file); else if (f.at === "gone") o.asks = o.asks.filter((r) => r.sum !== u.ref.sum) } after(o) })
    /** The video as it is now. That's what's exported, whatever happens to it before the export's turn comes. */
    const order = (height: number, draft?: boolean): Order | undefined => {
      const o = open, a = o?.desk.core.answer; if (!o || !a) return undefined; const h = Math.min(height, a.height), text = o.desk.core.text(), texts = o.project.texts; let n = 5381; for (let i = 0; i < text.length; i++) n = (n * 33 ^ text.charCodeAt(i)) >>> 0
      return { projectId: o.project.id, name: `${titleOf(o.project).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "video"}.mp4`, store: storeOf(o.project.id), text, texts, height: h, width: Math.round(a.width * h / a.height), fps: a.fps, seconds: a.seconds, print: `${n} ${text.length} ${h} ${Object.values(o.project.files).map((u) => u.ref.sum).join(" ")} ${Object.values(texts).map((b) => b.length).join(" ")}`, ...(draft ? { draft } : {}) }
    }
    /** Only one export runs at a time, whether the queue or the Export button asks. No copies are made meanwhile, nor while something plays. */
    const turns = yield* Semaphore.make(1); let writing = false
    const quiet = () => footage.rest?.(writing || !!open?.desk.player.on)
    const inOrder = (o: Order, on: (p: ExportProgress) => void) => turns.withPermits(1)(Effect.suspend(() => { writing = true; quiet(); return exporter.run(o, on) }).pipe(Effect.ensuring(Effect.sync(() => { writing = false; quiet() }))))
    /** The files that a timeline needs and that aren't here. */
    const lacking = (o: Open, text: string) => { const need = usedIn(JSON.parse(text)); return [...o.gone].filter((n) => need.has(n)) }
    const isLacking = (names: ReadonlyArray<string>) => problem(names.length === 1 ? `${names[0]} is missing` : `${names.length} files are missing`, "Export needs the original files. Relink them first, then export.", "find")
    const rendering: Rendering = {
      order: (id, name, how) => { const o = order(Infinity); return o && { ...o, name: `${name}.${how.kind}`, store: `${id}.${how.kind}`, height: how.height, width: how.width, fps: how.fps, seconds: Math.max(0, Math.min(o.seconds, how.to ?? o.seconds) - (how.from ?? 0)), print: `${o.print} ${JSON.stringify(how)}`, how } },
      run: (order, on, signal) => Effect.runPromise(Effect.suspend(() => { const o = open, lost = o ? lacking(o, order.text) : []; return lost.length ? Effect.fail(isLacking(lost)) : inOrder(order, (p) => on(p.part)) }), { signal }),
      save: (r) => void Effect.runPromise(exporter.save(r)), keep: (j) => { if (exporter.kept) void Effect.runPromise(exporter.kept.put(j)) }, forget: (j) => { if (exporter.kept) void Effect.runPromise(exporter.kept.forget(j)) },
    }
    if (exporter.kept) yield* Effect.forkDetach(exporter.kept.tidy)
    looking(stage.pictures); yield* Effect.addFinalizer(() => closeNow)
    return Studio.of({
      facts: Stream.fromPubSub(news), now: () => open && { desk: open.desk, smalls: open.smalls }, opened: () => open?.project.id, bring: async (names) => { const o = open; if (!o) return false; const give = giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts); let any = false; for (const n of names) any = await give(n) || any; return any }, start: (files) => enter(start(files)), add: (files) => during(open, add(files)), table, keep, open: openIt, order,
      gather: Effect.fn("Studio.gather")(function* (files) { if (!waiting) return yield* start(files); waiting.files.push(...files); return yield* tryGather }, enter),
      close: enter(Effect.gen(function* () { yield* closeNow; letGo() })).pipe(Effect.orDie),
      found: Effect.fn("Studio.found")(function* (files) { const o = open; if (o) yield* during(o, finding(o, files)) }),
      allow: Effect.gen(function* () { const o = open; if (!o) return; yield* footage.allow(o.asks); yield* during(o, allowed(o)) }), pool, queue: () => open?.queue, can: (w, h, fps) => Effect.runPromise(exporter.can(w, h, fps)),
      write: (model) => Stream.unwrap(Effect.gen(function* () {
        const o = open, talk = o && talkOf(o), file = talk && here.get(talk); if (!o || !talk || !file) return Stream.fail(problem("No video with sound to transcribe", "Open a video with sound first."))
        // The small pictures wait, so that the speech model has the memory and the processor.
        stage.pictures.tell("rest", { on: true })
        return words.make({ file, ref: o.project.files[talk]!.ref }, model).pipe(Stream.tap((h) => "loading" in h ? Effect.void : Effect.sync(() => take(o, talk, h.json, h.said, h.src))), Stream.ensuring(Effect.sync(() => { stage.pictures.tell("rest", { on: false }); if (open === o) tell() })))
      })),
      rename: Effect.fn("Studio.rename")(function* (id, name) {
        const n = name.trim(), o = open?.project.id === id ? open : undefined; if (!n) return id; if (!o) return yield* projects.rename(id, n)
        yield* save; if (!projects.watch) { o.project = { ...o.project, name: n, in: groupOf(o.project) }; tell(); later(true); return id }
        // On a computer the name is the file's. It's closed for the moment that takes.
        yield* closeNow; letGo(); return yield* projects.rename(id, n).pipe(Effect.tapError(() => openIt(id).pipe(Effect.ignore)))
      }),
      duplicate: Effect.fn("Studio.duplicate")(function* (id, name) { if (open?.project.id === id) yield* save; return yield* projects.duplicate(id, name) }),
      renameProject: Effect.fn("Studio.renameProject")(function* (group, name) {
        const n = name.trim(); if (!n || !projects.join) return
        // Another tab can have one of them, and then none of them changes.
        const join = projects.join, to = { id: group, name: n }, went: Array<{ id: string; was: Group }> = []
        for (const p of yield* projects.list) { if (groupOf(p).id !== group || open?.project.id === p.id) continue; yield* join(p.id, to).pipe(Effect.tapError(() => Effect.forEach(went, (w) => join(w.id, w.was).pipe(Effect.ignore)))); went.push({ id: p.id, was: groupOf(p) }) }
        if (open && groupOf(open.project).id === group) { open.project = { ...open.project, name: videoOf(open.project), in: to }; tell(); later(true) }
      }),
      fresh: Effect.fn("Studio.fresh")(function* (beside) {
        if (open) yield* save; const from = beside ? open?.project.id === beside ? open.project : yield* projects.open(beside) : undefined, all = yield* projects.list, next = (word: string, names: ReadonlyArray<string>, first = word) => { /* A file's name has dashes for spaces. */ const had = new Set(names.map((x) => x.toLowerCase().replaceAll("-", " "))); if (!had.has(first.toLowerCase())) return first; let i = 2; while (had.has(`${word} ${i}`.toLowerCase())) i++; return `${word} ${i}` }
        const group = projects.home ? yield* projects.home : from ? groupOf(from) : { id: crypto.randomUUID(), name: next("Untitled project", all.map((p) => groupOf(p).name)) }, name = next("Video", all.filter((p) => groupOf(p).id === group.id).map(videoOf), "Video 1"), id = projects.newId ? yield* projects.newId(name) : crypto.randomUUID()
        // Nothing but room, which goes as soon as something lies there.
        const was = from ? JSON.parse(from.timeline) as { bins?: unknown; files?: unknown } : undefined, doc = { clips: [{ duration: 5 }], ...(was?.bins ? { bins: was.bins } : {}), ...(was?.files ? { files: was.files } : {}) }
        yield* projects.save({ id, name: projects.home ? stem(id) : name, in: group, changed: Date.now(), seconds: 0, timeline: JSON.stringify(doc), files: from?.files ?? {}, texts: {}, at: 0, had: from?.had }); return yield* openIt(id)
      }),
      sheet,
      versions: Effect.gen(function* () { const o = open; return o ? [...yield* projects.versions(o.project.id)].sort((a, b) => b.at - a.at) : [] }),
      keepVersion: (name) => Effect.suspend(() => open ? remember(open, name.trim(), open.desk.core.text()) : Effect.void),
      restore: Effect.fn("Studio.restore")(function* (v) {
        const o = open; if (!o) return; o.desk.halt(); yield* remember(o, "", o.desk.core.text())
        const a = yield* load(o.desk.core, v.text, giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts), { who: "me" }); if (!a.ok) return yield* problem("This version can't be opened", a.errors[0]?.message ?? "Scar can't read it.")
        o.desk.refresh(); o.desk.count(); o.desk.select(null); o.desk.now = Math.min(o.desk.time, o.desk.view.seconds); o.desk.again(); o.desk.tell("open"); o.desk.tell("edit")
      }),
      pack: packing, asking, admit: (refs) => footage.allow(refs).pipe(Effect.andThen(Effect.suspend(() => open?.asks.length ? allowed(open) : Effect.void))), working: () => open?.project.id,
      export: Effect.fn("Studio.export")(function* (height, on, draft) { const o = order(height, draft); if (!o || !open) return yield* problem("There's nothing to export", "Open a video first."); const lost = lacking(open, o.text); if (lost.length) return yield* isLacking(lost); open.desk.halt(); yield* save; return yield* inOrder(o, on) }),
    })
  }))
}

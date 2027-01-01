// Opens a video and keeps it: brings the files to the workers and the core, saves after every change, and tells the page what it needs to draw.
import { Context, Effect, Fiber, Layer, PubSub, Semaphore, Stream } from "effect"
import { type Answer, Core, sumOf, type Facts as FileFacts, type Happened, type Step, step } from "../../../core/core.ts"
import { Desk, type Sel } from "../page/desk.ts"
import { looking, seen } from "../page/looking.ts"
import { type Json, type Spot, pieceAt } from "../page/view.ts"
import { Smalls } from "../page/smalls.ts"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Can, type Order, Export, type Ready, storeOf } from "./Export.ts"
import { makeQueue, type Queue, type Rendering } from "./Queue.ts"
import { type Chosen, chosenMedia, chosenName, Footage, type MediaFile, type Ref } from "./Footage.ts"
import { type Brought, type Pool, binsOf, folder as folderIn, gathered, put as putIn, relabelled, renamed, subOf, usedIn } from "./Pool.ts"
import { type Problem, explain, problem, unplayable } from "./Problem.ts"
import { type About, aboutOf, type Entry, pack, unpack } from "./Bundle.ts"
import { type Project, Projects, type Used, type Version } from "./Projects.ts"
import type { Added } from "./Footage.ts"
import { type Heard, type ModelId, Words } from "./Words.ts"
import { MODELS } from "../../../words/src/models.ts"
import { Stage } from "./Stage.ts"
import * as Store from "./Store.ts"

/** What the page draws around the canvases. Sent again when something in it changed. */
export interface Facts {
  readonly id: string; readonly name: string; readonly speech: boolean; readonly seconds: number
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
const TEXTS = /\.(json|srt|vtt)$/i, TABLE = /\.cube$/i, base = (n: string) => n.replace(/^.*[\\/]/, ""), stem = (n: string) => base(n).replace(/\.\w+$/, "")

interface Open { readonly desk: Desk; readonly smalls: Smalls; project: Project; readonly release: () => void; asks: ReadonlyArray<Ref>; /** Files that aren't here, also those that nothing in the video needs. */ readonly gone: Set<string>; /** Files that are listened to already, and those whose smaller copy was asked for. */ readonly queue: ReturnType<typeof makeQueue>; readonly heard: Set<string>; readonly lit: Set<string>; /** Aborted once it's closed. */ readonly over: AbortController }
interface Shape {
  readonly facts: Stream.Stream<Facts>
  readonly now: () => { readonly desk: Desk; readonly smalls: Smalls } | undefined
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
  /** How the open video was before, the newest first. */
  readonly versions: Effect.Effect<ReadonlyArray<Version>, Problem>
  readonly keepVersion: (name: string) => Effect.Effect<void, Problem>
  /** Goes back to a version. That's one change, which can be undone. */
  readonly restore: (v: Version) => Effect.Effect<void, Problem>
  /** Writes the open video as one file, with its footage or without. */
  readonly pack: (footage: boolean, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void) => Effect.Effect<void, Problem>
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
    let inter: Promise<Uint8Array> | undefined
    /** Text that names no font gets the first of these that the computer has, as in edit/files.blood. The native engine takes that one too, and otherwise the
     *  export would look different. Without a computer, or when it has none of them, it's Inter, under the name the core looks for it. */
    const INTER = "/usr/share/fonts/inter/InterVariable.ttf"
    const FONTS = ["opentype/inter/Inter-Bold.otf", "truetype/inter/Inter-Bold.ttf", "inter/InterVariable.ttf", "inter/Inter.ttc", "noto/NotoSans-Bold.ttf", "truetype/noto/NotoSans-Bold.ttf", "liberation/LiberationSans-Bold.ttf", "truetype/dejavu/DejaVuSans-Bold.ttf", "TTF/DejaVuSans-Bold.ttf"].map((x) => `/usr/share/fonts/${x}`)
    type Give = (name: string) => boolean | Promise<boolean>
    const lettered = new WeakMap<Core, Promise<boolean>>()
    /** Brings that font with its thinner cuts, once for each core. False when there's none to be had. */
    const fonts = (core: Core, give: Give): Promise<boolean> => {
      const had = lettered.get(core); if (had) return had
      const got = (async () => {
        for (const f of FONTS) if (await give(f)) { if (f.includes("-Bold.")) for (const w of f.includes("DejaVu") ? ["Sans."] : ["-Regular.", "-Medium."]) await give(f.replace(f.includes("DejaVu") ? "Sans-Bold." : "-Bold.", w)); return true }
        return letters(core).then(() => true, () => { inter = undefined; return false })
      })()
      lettered.set(core, got); void got.then((ok) => { if (!ok) lettered.delete(core) }, () => lettered.delete(core)); return got
    }
    const letters = async (core: Core) => { const b = await (inter ??= fetch("inter.ttf").then(async (r) => { if (!r.ok) throw new Error("no font"); return new Uint8Array(await r.arrayBuffer()) })); core.file(INTER, b); stage.pictures.tell("give", { name: INTER, bytes: b }) }
    /** Loads a timeline, bringing what it names: fonts the app has, and small files that came along. */
    const load = (core: Core, text: string, give: Give, by: { readonly who?: string | undefined; readonly past?: ReadonlyArray<Happened> | undefined } = {}) => Effect.promise(async (): Promise<Answer> => {
      let a = core.load(text, by); const done = new Set<string>()
      // Tables that only another version of a grade names. Nothing asks for them until somebody chooses that version, and then they have to be here.
      for (const [, n] of text.matchAll(/"([^"\\]+\.cube)"/gi)) if (!done.has(n!) && !a.wants.includes(n!)) { done.add(n!); await give(n!) }
      for (let i = 0; i < 8; i++) {
        const fresh = a.wants.filter((w) => !done.has(w)); if (!fresh.length) break; let any = false
        for (const w of fresh) {
          done.add(w)
          // A timeline can also name one of the usual fonts itself, and then it's that file it needs.
          const own = await give(w), usual = FONTS.includes(w) && await fonts(core, give); if (own || usual) any = true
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
    const begin = Effect.fnUntraced(function* (project: Project, core: Core, facts: ReadonlyMap<string, FileFacts>, missing: ReadonlyArray<string>, asks: ReadonlyArray<Ref>, initialSave = true) {
      yield* closeNow; const jobs = exporter.kept ? yield* exporter.kept.of(project.id) : []; strays.clear()
      const desk = new Desk(core, stage.pictures, stage.ears), smalls = new Smalls(stage.pictures), over = new AbortController(), o: Open = { desk, smalls, project, asks, over, gone: new Set(missing), queue: makeQueue(rendering, jobs), heard: new Set(), lit: new Set(), release: () => {} }
      for (const [n, f] of facts) { desk.facts.set(n, f); if (missing.includes(n)) stage.pictures.tell("facts", { name: n, facts: f }) }
      desk.refresh(); desk.count(); desk.now = Math.min(project.at, desk.view.seconds); stage.pictures.tell("timeline", { text: core.text() })
      const off = desk.on((k) => { if (k !== "time" && k !== "live" && k !== "sel" && open) tend(open); if (k === "edit" && open) byItself(open); if (k === "edit" || (k === "time" && !projects.watch)) later(k === "edit"); quiet(); if (k !== "time") tell() }), hide = () => { if (document.visibilityState === "hidden" && !saved) void Effect.runPromise(save.pipe(Effect.ignore)) }; document.addEventListener("visibilitychange", hide); addEventListener("pagehide", hide)
      let watcher: Fiber.Fiber<void, never> | undefined
      seen.desk = desk; open = { ...o, release: () => { over.abort(); if (watcher) void Effect.runPromise(Fiber.interrupt(watcher)); off(); document.removeEventListener("visibilitychange", hide); removeEventListener("pagehide", hide); smalls.close(); desk.close(); o.queue.close() } }
      const mine = open; tend(mine); opening = core.text(); keptAt = Date.now()
      if (projects.watch) watcher = yield* Effect.forkDetach(projects.watch(project.id).pipe(Stream.runForEach((next) => applyExternal(mine, next)), Effect.ignore))
      const give = giver(project.id, core, facts, project.texts); desk.letters = () => fonts(core, give); void desk.letters(); told = ""; kept = core.log().at(-1)?.n ?? 0; saved = !initialSave; tell(); if (initialSave) later(true); return { open: project.id } as Opened
    })

    // ---- saving, by itself
    const later = (changed: boolean) => { if (changed && saved) { saved = false; tell() } clearTimeout(timer); timer = window.setTimeout(() => void Effect.runPromise(save.pipe(Effect.ignore)), changed ? 400 : 1500) }
    let shot = 0, kept = 0
    const save = Effect.gen(function* () {
      const o = open; if (!o) return; clearTimeout(timer)
      const poster = Date.now() - shot > 15e3 && !o.desk.missing.size && !o.desk.player.on ? yield* stage.pictures.ask("poster", { width: 640 }).pipe(Effect.orElseSucceed(() => null)) : null; if (poster) shot = Date.now()
      o.project = { ...o.project, timeline: o.desk.core.text(), seconds: o.desk.view.seconds, at: o.desk.time, changed: Date.now(), ...(poster ? { poster } : {}) }
      const res = yield* projects.save(o.project)
      if (res && res.conflict) { yield* applyExternal(o, { ...o.project, timeline: res.conflict.text }); return }
      const all = o.desk.core.log(), past = o.desk.core.log(kept); yield* projects.keepPast(o.project.id, past, all); kept = all.at(-1)?.n ?? kept; if (open === o && !saved) { saved = true; tell() }
    })
    const closeNow: Effect.Effect<void> = Effect.gen(function* () { if (!open) return; if (!saved || !open.project.poster && !projects.watch) yield* save.pipe(Effect.ignore); const o = open; open = undefined; era++; o.release(); quiet(); here.clear(); lights.clear(); stand.clear(); broken.clear(); small.clear(); for (const n of Object.keys(o.project.files)) { stage.pictures.tell("drop", { name: n }); stage.ears.tell("drop", { name: n }) } })

    // ---- what the page hears
    const wordsOf = (o: Open): Pick<Facts, "canWrite" | "unwritten"> => { const talk = talkOf(o); if (!talk || o.desk.missing.has(talk)) return { canWrite: false, unwritten: null }; const name = textOf(o, talk), m = name ? madeOf(o.project.texts[name]) : null; return { canWrite: !name, unwritten: m && !m.done ? { model: m.by === MODELS[1]!.name ? "better" : "fast", until: m.until ?? 0 } : null } }
    const tell = () => {
      const o = open; if (!o) return; const d = o.desk, v = d.view, s = d.sel, r = d.range(), l = s?.kind === "layer" ? d.layer(s.id) : undefined, c = v.layers.find((l) => l.kind === "captions"), a = d.core.answer!
      const f: Facts = {
        id: o.project.id, name: o.project.name, speech: v.words.length > 0, seconds: v.seconds, sel: s?.kind === "music" && s.id && s.id !== v.music?.address ? "audio" : s?.kind ?? "none", word: s?.kind === "words" && r && r[0] === r[1] ? v.words[r[0]]!.text : "", single: !!r && r[0] === r[1], clips: v.clips.length, zoomed: (d.chosen?.zoom ?? 1) > 1,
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
      return yield* put(stem(chosenName(media[0]!)), JSON.stringify(doc), used, said, facts)
    })
    const put = Effect.fnUntraced(function* (name: string, text: string, used: Record<string, Used>, texts: Record<string, Uint8Array>, facts: ReadonlyMap<string, FileFacts>, missing: ReadonlyArray<string> = []) {
      const id = projects.newId ? yield* projects.newId(name) : crypto.randomUUID()
      const core = yield* coreFor(text), give = giver(id, core, facts, texts), a = yield* load(core, gathered(text), give)
      if (!a.ok) return yield* problem(`${name} can't be opened`, a.errors.slice(0, 2).map((e) => e.message).join(" ") || "Scar can't read it.")
      yield* locked(id)
      return yield* begin({ id, name, changed: Date.now(), seconds: a.seconds, timeline: core.text(), files: used, texts, at: 0 }, core, facts, missing, [])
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
      const w = waiting!, need = named(w.text), by = new Map(w.files.map((c) => [chosenName(c).toLowerCase(), c])), missing = need.filter((n) => !by.has(base(n).toLowerCase()))
      if (missing.length) return { gathering: { name: w.name, missing } } as Opened
      const used: Record<string, Used> = {}, texts: Record<string, Uint8Array> = {}, facts = new Map<string, FileFacts>()
      for (const n of need) { const c = by.get(base(n).toLowerCase())!; if (TEXTS.test(n) || TABLE.test(n)) texts[n] = yield* transcript(c); else { const { ref } = yield* footage.add(c), found = yield* footage.find(ref), f = yield* bring(n, found.at === "here" ? found.file : chosenMedia(c), ref); used[n] = { ref, facts: f }; facts.set(n, f) } }
      waiting = undefined; return yield* put(w.name, w.text, used, texts, facts)
    })
    const locked = (id: string) => Effect.callback<boolean>((resume) => { if (!navigator.locks) return resume(Effect.succeed(true)); void navigator.locks.request(`scar ${id}`, { ifAvailable: true }, (l) => { resume(Effect.succeed(!!l)); return l ? new Promise<void>((done) => { unlock?.(); unlock = done }) : undefined }) })
    let unlock: (() => void) | undefined

    const letGo = () => { unlock?.(); unlock = undefined }
    const openIt: Shape["open"] = Effect.fn("Studio.open")(function* (id) {
      if (open?.project.id === id) return { open: id }
      const p = yield* projects.open(id); if (!p) return yield* problem("This video isn't here", "It was deleted, or made in another browser. Choose one from the list.")
      if (!(yield* locked(id))) return yield* problem(`${p.name} is open in another tab`, "Go on there, or close that tab and open it here again.")
      yield* closeNow; return yield* opening_(id, p).pipe(Effect.tapError(() => Effect.sync(letGo)))
    }, enter)
    const opening_ = Effect.fnUntraced(function* (id: string, p: Project) {
      const core = yield* coreFor(p.timeline), facts = new Map(Object.entries(p.files).map(([n, u]) => [n, u.facts])), missing: string[] = [], asks: Ref[] = [], need = usedIn(JSON.parse(p.timeline)), later: string[] = []
      for (const [n, u] of Object.entries(p.files)) { if (!need.has(n)) { later.push(n); continue } const f = yield* footage.find(u.ref); if (f.at === "here") yield* bring(n, f.file, u.ref).pipe(Effect.tap((known) => Effect.sync(() => { facts.set(n, known) })), Effect.catch(() => Effect.sync(() => { missing.push(n) }))); else { missing.push(n); if (f.at === "asks") asks.push(u.ref) } }
      const a = yield* load(core, gathered(p.timeline), giver(id, core, facts, p.texts), { past: yield* projects.past(id).pipe(Effect.orElseSucceed(() => [])) }); if (!a.ok) return yield* problem(`${p.name} can't be opened`, a.errors[0]?.message ?? "Scar can't read it.")
      const files = Object.fromEntries(Object.entries(p.files).map(([n, u]) => [n, { ...u, facts: facts.get(n) ?? u.facts }]))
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
        const ok = f.kind === "sound" ? d.edit([song ? step.set(`${song.address}.src`, name) : step.add("audio", { id, src: name, volume: 0.3, duck: true, fadeOut: 2, ...on("audio", 0) }), known, lies], { sel: { kind: "music", ...(had && !song ? { id } : {}) } })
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
    const inZip = (names: Iterable<string>, folder: string) => { const by = new Map<string, string>(), had = new Set<string>(); for (const n of names) { let m = base(n); for (let i = 2; had.has(m.toLowerCase()); i++) m = `${stem(n)}-${i}${/\.\w+$/.exec(n)?.[0] ?? ""}`; had.add(m.toLowerCase()); by.set(n, `${folder}/${m}`) } return by }
    const packing = Effect.fnUntraced(function* (o: Open, all: boolean, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void) {
      const text = o.desk.core.text(), files = Object.entries(o.project.files), here_ = files.filter(([n]) => all && here.has(n) && !o.gone.has(n)), lost = files.filter(([n]) => all && usedIn(o.desk.view.doc).has(n) && !here_.some(([m]) => m === n)); if (lost.length) return yield* problem(`${lost.length === 1 ? `${lost[0]![0]} is missing` : `${lost.length} files are missing`}`, "Find it first, or save the project without its footage.", "find")
      const media = inZip(here_.map(([n]) => n), "media"), smalls = new Map([...small, ...Object.entries(o.project.texts)]), texts = inZip(smalls.keys(), "files"), names = new Map([...media, ...texts]), utf = (s: string) => new Blob([s])
      const about: About = { scar: 1, name: o.project.name, files: Object.fromEntries(files.map(([n, u]) => [names.get(n) ?? n, { ref: u.ref, facts: u.facts, here: media.has(n) }])), texts: [...texts.values()], versions: (yield* projects.versions(o.project.id).pipe(Effect.orElseSucceed(() => []))).map((v) => ({ ...v, text: relabelled(v.text, names) })) }
      const entry = (name: string, body: Blob): Entry => ({ name, body, size: body.size }), list: Entry[] = [entry("project.json", utf(JSON.stringify(about))), entry("timeline.json", utf(relabelled(text, names))), ...[...smalls].map(([n, b]) => entry(texts.get(n)!, new Blob([b as Uint8Array<ArrayBuffer>]))), ...here_.map(([n, u]) => { const body = here.get(n)!; return { name: media.get(n)!, body, size: body instanceof Blob ? body.size : u.ref.size } })]
      yield* Effect.tryPromise({ try: (signal) => pack(list, write, on, signal), catch: (e) => explain(e, "save the project") })
    })
    const isPack = (c: Chosen) => /\.scar$/i.test(chosenName(c)) && !("pc" in c)
    /** Opens a project that was saved as one file. Its footage goes where this one keeps footage, unless it's there already. */
    const unpacking = Effect.fnUntraced(function* (file: File): Effect.fn.Return<Opened, Problem> {
      const all = yield* Effect.tryPromise({ try: () => unpack(file), catch: (e) => problem(`${file.name} can't be opened`, e instanceof Error ? e.message : String(e)) }), bad = problem(`${file.name} can't be opened`, "Not a valid Scar project file, or the file is damaged."), body = (n: string) => Effect.tryPromise({ try: async () => { const b = all.get(n); if (!b || b.size > 64 << 20) throw bad; return JSON.parse(await b.text()) as unknown }, catch: () => bad })
      const said = yield* body("project.json"), doc = yield* body("timeline.json"); if (typeof said !== "object" || said === null || typeof doc !== "object" || doc === null) return yield* bad
      if ((said as { scar?: unknown }).scar !== 1) return yield* problem(`${file.name} can't be opened`, "It was saved by a newer version of Scar.")
      const about = aboutOf(said); if (!about || !Array.isArray((doc as { clips?: unknown }).clips)) return yield* bad
      const used: Record<string, Used> = {}, facts = new Map<string, FileFacts>(), texts: Record<string, Uint8Array> = {}, missing: string[] = [], names = new Map<string, string>()
      for (const [n, f] of Object.entries(about.files)) {
        const inside = f.here ? all.get(n) : undefined, plain = free(f.ref.name || base(n), (x) => x in used); let at = yield* footage.find(f.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const })))
        if (at.at !== "here" && inside) {
          // Its sum says which file it is everywhere from now on, so it has to be that one.
          if ((yield* Effect.promise(() => sumOf(inside, plain))).sum !== f.ref.sum) return yield* problem(`${file.name} can't be opened`, `${plain} inside the bundle does not match the original file.`)
          if (footage.unpack) yield* footage.unpack(inside, plain, f.ref); else yield* footage.add({ file: new File([inside], plain, { type: f.facts.kind === "picture" ? `image/${/\.jpe?g$/i.test(plain) ? "jpeg" : plain.split(".").pop()}` : "" }) }); at = yield* footage.find(f.ref); if (at.at !== "here") at = { at: "here", file: new File([inside], plain) } }
        const name = footage.srcOf?.(f.ref) ?? plain; names.set(n, name); if (at.at === "here") { const k = yield* bring(name, at.file, f.ref); used[name] = { ref: f.ref, facts: k }; facts.set(name, k) } else { missing.push(name); used[name] = { ref: f.ref, facts: f.facts }; facts.set(name, f.facts) }
      }
      for (const n of about.texts) { const b = all.get(n); if (!b) continue; if (b.size > 60e6) return yield* bad; const bytes = new Uint8Array(yield* Effect.promise(() => b.arrayBuffer())); let name = base(n); if (footage.unpack) { const ref = yield* Effect.promise(() => sumOf(b, name)); yield* footage.unpack(b, name, ref); name = footage.srcOf?.(ref) ?? name } names.set(n, name); texts[name] = bytes }
      const versions = about.versions.slice(0, MANY).map((v) => ({ ...v, text: relabelled(v.text, names) })), done = yield* put(about.name || stem(file.name), relabelled(JSON.stringify(doc), names), used, texts, facts, missing)
      if ("open" in done && versions.length) yield* projects.keepVersions(done.open, versions).pipe(Effect.ignore); return done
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
      return { projectId: o.project.id, name: `${o.project.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "video"}.mp4`, store: storeOf(o.project.id), text, texts, height: h, width: Math.round(a.width * h / a.height), fps: a.fps, seconds: a.seconds, print: `${n} ${text.length} ${h} ${Object.values(o.project.files).map((u) => u.ref.sum).join(" ")} ${Object.values(texts).map((b) => b.length).join(" ")}`, ...(draft ? { draft } : {}) }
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
      facts: Stream.fromPubSub(news), now: () => open && { desk: open.desk, smalls: open.smalls }, bring: async (names) => { const o = open; if (!o) return false; const give = giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts); let any = false; for (const n of names) any = await give(n) || any; return any }, start: (files) => enter(start(files)), add: (files) => during(open, add(files)), table, keep, open: openIt, order,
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
        yield* save; if (!projects.watch) { o.project = { ...o.project, name: n }; tell(); later(true); return id }
        // On a computer the name is the file's. It's closed for the moment that takes.
        yield* closeNow; letGo(); return yield* projects.rename(id, n).pipe(Effect.tapError(() => openIt(id).pipe(Effect.ignore)))
      }),
      duplicate: Effect.fn("Studio.duplicate")(function* (id, name) { if (open?.project.id === id) yield* save; return yield* projects.duplicate(id, name) }),
      versions: Effect.gen(function* () { const o = open; return o ? [...yield* projects.versions(o.project.id)].sort((a, b) => b.at - a.at) : [] }),
      keepVersion: (name) => Effect.suspend(() => open ? remember(open, name.trim(), open.desk.core.text()) : Effect.void),
      restore: Effect.fn("Studio.restore")(function* (v) {
        const o = open; if (!o) return; o.desk.halt(); yield* remember(o, "", o.desk.core.text())
        const a = yield* load(o.desk.core, v.text, giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts), { who: "me" }); if (!a.ok) return yield* problem("This version can't be opened", a.errors[0]?.message ?? "Scar can't read it.")
        o.desk.refresh(); o.desk.count(); o.desk.select(null); o.desk.now = Math.min(o.desk.time, o.desk.view.seconds); o.desk.again(); o.desk.tell("open"); o.desk.tell("edit")
      }),
      pack: (footage_, write, on) => Effect.suspend(() => { const o = open; return o ? packing(o, footage_, write, on) : Effect.void }),
      export: Effect.fn("Studio.export")(function* (height, on, draft) { const o = order(height, draft); if (!o || !open) return yield* problem("There's nothing to export", "Open a video first."); const lost = lacking(open, o.text); if (lost.length) return yield* isLacking(lost); open.desk.halt(); yield* save; return yield* inOrder(o, on) }),
    })
  }))
}

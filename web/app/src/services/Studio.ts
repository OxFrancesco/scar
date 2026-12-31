// Opens a video and keeps it: brings the files to the workers and the core, saves after every change, and tells the page what it needs to draw.
import { Context, Effect, Fiber, Layer, PubSub, Stream } from "effect"
import { type Answer, Core, type Facts as FileFacts, type Happened, type Step, step } from "../../../core/core.ts"
import { Desk, type Sel } from "../page/desk.ts"
import { looking, seen } from "../page/looking.ts"
import { type Json, type Spot, pieceAt } from "../page/view.ts"
import { Smalls } from "../page/smalls.ts"
import type { ExportProgress } from "../stage/protocol.ts"
import { type Order, Export, type Ready } from "./Export.ts"
import { type Chosen, chosenMedia, chosenName, Footage, type MediaFile, type Ref } from "./Footage.ts"
import { type Problem, explain, problem, unplayable } from "./Problem.ts"
import { type Project, Projects, type Used } from "./Projects.ts"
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

interface Open { readonly desk: Desk; readonly smalls: Smalls; project: Project; readonly release: () => void; asks: ReadonlyArray<Ref>; /** Aborted once it's closed. */ readonly over: AbortController }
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
  readonly rename: (name: string) => Effect.Effect<void>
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
    const here = new Map<string, MediaFile>(), read = new WeakMap<Uint8Array, { by?: string; until?: number; done?: boolean } | null>()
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
    const failing = (name: string) => (e: { reason: string }) => explain(e, `open ${name}`, name)
    /** Hands a file to both workers and says what's in it. */
    const bring = Effect.fnUntraced(function* (name: string, file: MediaFile) {
      const known = yield* stage.pictures.ask("add", { name, file }).pipe(Effect.mapError(failing(name)))
      here.set(name, file); if (!known.playable) return yield* unplayable(name, known.codec)
      if (known.facts.kind === "sound" || known.facts.sound) yield* stage.ears.ask("add", { name, file }).pipe(Effect.mapError(failing(name)))
      return known.facts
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
      if (f.kind !== "video" || Math.min(f.width ?? 0, f.height ?? 0) <= 1088 || !footage.light) return
      const small = yield* footage.light(ref, o.over.signal)
      // Meanwhile another file may have come under the same name.
      if (!small || open !== o || o.project.files[name]?.ref.sum !== ref.sum) return
      yield* stage.pictures.ask("light", { name, file: small })
    }).pipe(Effect.ignore)
    const applyExternal = Effect.fnUntraced(function* (o: Open, next: Project) {
      if (open !== o) return
      clearTimeout(timer); const fresh: Array<[string, Ref, FileFacts]> = []
      for (const [n, u] of Object.entries(next.files)) {
        if (!here.has(n)) {
          const f = yield* footage.find(u.ref).pipe(Effect.orElseSucceed(() => ({ at: "gone" as const })))
          if (f.at === "here") {
            const facts = yield* bring(n, f.file).pipe(Effect.orElseSucceed(() => u.facts))
            o.desk.facts.set(n, facts); o.desk.core.facts(n, facts); o.desk.missing.delete(n)
            if (facts.kind === "sound" || facts.sound) yield* Effect.forkDetach(listen(o, n, u.ref))
            fresh.push([n, u.ref, facts])
          } else {
            o.desk.facts.set(n, u.facts); o.desk.core.facts(n, u.facts); o.desk.missing.add(n)
          }
        }
      }
      const a = yield* load(o.desk.core, next.timeline, giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts), { who: "Claude" })
      if (!a.ok) return
      o.project = { ...o.project, timeline: o.desk.core.text(), files: { ...o.project.files, ...next.files }, seconds: a.seconds }
      o.desk.refresh(); o.desk.count(); o.desk.again(); stage.pictures.tell("timeline", { text: o.desk.core.text() }); o.desk.tell("open")
      for (const [n, ref, f] of fresh) yield* Effect.forkDetach(lighten(o, n, ref, f))
      const all = o.desk.core.log(), delta = o.desk.core.log(kept)
      yield* projects.keepPast(o.project.id, delta, all).pipe(Effect.ignore)
      kept = all.at(-1)?.n ?? kept; saved = true; tell()
    })
    const begin = Effect.fnUntraced(function* (project: Project, core: Core, facts: ReadonlyMap<string, FileFacts>, missing: ReadonlyArray<string>, asks: ReadonlyArray<Ref>, initialSave = true) {
      yield* closeNow
      const desk = new Desk(core, stage.pictures, stage.ears), smalls = new Smalls(stage.pictures), over = new AbortController(), o: Open = { desk, smalls, project, asks, over, release: () => {} }
      for (const [n, f] of facts) { desk.facts.set(n, f); if (missing.includes(n)) stage.pictures.tell("facts", { name: n, facts: f }) } for (const n of missing) desk.missing.add(n)
      desk.refresh(); desk.count(); desk.now = Math.min(project.at, desk.view.seconds); stage.pictures.tell("timeline", { text: core.text() })
      const off = desk.on((k) => { if (k === "edit" || (k === "time" && !projects.watch)) later(k === "edit"); if (k !== "time") tell() }), hide = () => { if (document.visibilityState === "hidden" && !saved) void Effect.runPromise(save.pipe(Effect.ignore)) }; document.addEventListener("visibilitychange", hide); addEventListener("pagehide", hide)
      let watcher: Fiber.Fiber<void, never> | undefined
      seen.desk = desk; open = { ...o, release: () => { over.abort(); if (watcher) void Effect.runPromise(Fiber.interrupt(watcher)); off(); document.removeEventListener("visibilitychange", hide); removeEventListener("pagehide", hide); smalls.close(); desk.close() } }
      const mine = open; for (const [n, u] of Object.entries(project.files)) if (!missing.includes(n) && (u.facts.kind === "sound" || u.facts.sound)) yield* Effect.forkDetach(listen(mine, n, u.ref))
      for (const [n, u] of Object.entries(project.files)) if (!missing.includes(n)) yield* Effect.forkDetach(lighten(mine, n, u.ref, u.facts))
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
    const closeNow: Effect.Effect<void> = Effect.gen(function* () { if (!open) return; if (!saved) yield* save.pipe(Effect.ignore); const o = open; open = undefined; o.release(); here.clear(); for (const n of Object.keys(o.project.files)) { stage.pictures.tell("drop", { name: n }); stage.ears.tell("drop", { name: n }) } })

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

    const start: Shape["start"] = Effect.fn("Studio.start")(function* (files) {
      if (!files.length) return { gathering: { name: "", missing: [] } }
      for (const c of files) { const text = yield* Effect.promise(() => isTimeline(c)); if (text) { waiting = { name: stem(chosenName(c)), text, files: files.filter((x) => x !== c) }; return yield* tryGather } }
      const media = files.filter((c) => !TEXTS.test(chosenName(c))), texts = files.filter((c) => TEXTS.test(chosenName(c))); if (!media.length) return yield* problem("Choose the video too", "A transcript needs the recording it belongs to. Choose both files together.")
      const used: Record<string, Used> = {}, facts = new Map<string, FileFacts>(), clips: Json[] = [], audio: Json[] = []
      for (const c of media) {
        const ref = yield* footage.add(c), same = Object.entries(used).find(([, u]) => u.ref.sum === ref.sum)
        const name = same?.[0] ?? footage.srcOf?.(ref) ?? free(chosenName(c), (n) => n in used)
        const found = same ? undefined : yield* footage.find(ref)
        const f = same?.[1].facts ?? (yield* bring(name, found?.at === "here" ? found.file : chosenMedia(c)))
        used[name] = { ref, facts: f }; facts.set(name, f)
        if (f.kind === "sound") audio.push({ id: "music", src: name, volume: 0.3, duck: true, fadeOut: 2 }); else clips.push({ id: `clip-${clips.length + 1}`, src: name, ...(f.kind === "picture" ? { duration: 4 } : {}) })
      }
      if (!clips.length) return yield* problem("Choose a video or a picture", "Sound alone makes no video. Add the music once a video is open.")
      const said: Record<string, Uint8Array> = {}, words: Record<string, string> = {}, talk = Object.entries(used).find(([, u]) => u.facts.kind === "video" && u.facts.sound)?.[0]
      for (const t of texts) if (talk) { const ref = "pc" in t ? { sum: t.pc.sum, size: t.pc.size, name: t.pc.name } : undefined; const name = (ref && footage.srcOf?.(ref)) ?? free(chosenName(t), (n) => n in said || n in used); said[name] = yield* transcript(t); words[talk] = name }
      const doc = { clips, ...(audio.length ? { audio: audio.slice(0, 1) } : {}), ...(Object.keys(words).length ? { words } : {}), files: Object.fromEntries(Object.entries(used).map(([n, u]) => [n, u.ref])) }
      return yield* put(stem(chosenName(media[0]!)), JSON.stringify(doc), used, said, facts)
    })
    const put = Effect.fnUntraced(function* (name: string, text: string, used: Record<string, Used>, texts: Record<string, Uint8Array>, facts: ReadonlyMap<string, FileFacts>) {
      const id = projects.newId ? yield* projects.newId(name) : crypto.randomUUID()
      const core = yield* coreFor(text), give = giver(id, core, facts, texts), a = yield* load(core, text, give)
      if (!a.ok) return yield* problem(`${name} can't be opened`, a.errors.slice(0, 2).map((e) => e.message).join(" ") || "Scar can't read it.")
      yield* locked(id)
      return yield* begin({ id, name, changed: Date.now(), seconds: a.seconds, timeline: core.text(), files: used, texts, at: 0 }, core, facts, [], [])
    })
    const giver = (projectId: string, core: Core, facts: ReadonlyMap<string, FileFacts>, texts: Readonly<Record<string, Uint8Array>>) => {
      for (const [n, f] of facts) core.facts(n, f)
      return async (w: string) => {
        const t = texts[w]; if (t) { core.file(w, t); stage.pictures.tell("give", { name: w, bytes: t }); return true }
        if (footage.want && !w.endsWith(" levels")) {
          const got = await Effect.runPromise(footage.want(projectId, w).pipe(Effect.orElseSucceed(() => undefined)))
          if (got?.kind === "font") { core.font(w, got.family, got.src); core.file(got.src, got.bytes); stage.pictures.tell("give", { name: got.src, bytes: got.bytes }); stage.pictures.tell("give", { name: w, bytes: new TextEncoder().encode(`${got.family}\n${got.src}`) }); return true }
          if (got?.kind === "file") { core.file(w, got.bytes); stage.pictures.tell("give", { name: w, bytes: got.bytes }); return true }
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
      for (const n of need) { const c = by.get(base(n).toLowerCase())!; if (TEXTS.test(n) || TABLE.test(n)) texts[n] = yield* transcript(c); else { const ref = yield* footage.add(c), found = yield* footage.find(ref), f = yield* bring(n, found.at === "here" ? found.file : chosenMedia(c)); used[n] = { ref, facts: f }; facts.set(n, f) } }
      waiting = undefined; return yield* put(w.name, w.text, used, texts, facts)
    })
    const locked = (id: string) => Effect.callback<boolean>((resume) => { if (!navigator.locks) return resume(Effect.succeed(true)); void navigator.locks.request(`scar ${id}`, { ifAvailable: true }, (l) => { resume(Effect.succeed(!!l)); return l ? new Promise<void>((done) => { unlock?.(); unlock = done }) : undefined }) })
    let unlock: (() => void) | undefined

    const openIt: Shape["open"] = Effect.fn("Studio.open")(function* (id) {
      if (open?.project.id === id) return { open: id }
      const p = yield* projects.open(id); if (!p) return yield* problem("This video isn't here", "It was deleted, or made in another browser. Choose one from the list.")
      if (!(yield* locked(id))) return yield* problem(`${p.name} is open in another tab`, "Go on there, or close that tab and open it here again.")
      yield* closeNow; const core = yield* coreFor(p.timeline), facts = new Map(Object.entries(p.files).map(([n, u]) => [n, u.facts])), missing: string[] = [], asks: Ref[] = []
      for (const [n, u] of Object.entries(p.files)) { const f = yield* footage.find(u.ref); if (f.at === "here") yield* bring(n, f.file).pipe(Effect.tap((known) => Effect.sync(() => { facts.set(n, known) })), Effect.catch(() => Effect.sync(() => { missing.push(n) }))); else { missing.push(n); if (f.at === "asks") asks.push(u.ref) } }
      const a = yield* load(core, p.timeline, giver(id, core, facts, p.texts), { past: yield* projects.past(id).pipe(Effect.orElseSucceed(() => [])) }); if (!a.ok) return yield* problem(`${p.name} can't be opened`, a.errors[0]?.message ?? "Scar can't read it.")
      return yield* begin({ ...p, seconds: a.seconds }, core, facts, missing, asks, !projects.watch)
    })
    const back = Effect.fnUntraced(function* (o: Open, name: string, file: MediaFile) { const f = yield* bring(name, file); o.desk.facts.set(name, f); o.desk.missing.delete(name); o.smalls.forget(name); if (f.kind === "sound" || f.sound) yield* Effect.forkDetach(listen(o, name, o.project.files[name]!.ref)); yield* Effect.forkDetach(lighten(o, name, o.project.files[name]!.ref, f)) })
    const after = (o: Open) => { o.asks = o.asks.filter((r) => [...o.desk.missing].some((n) => o.project.files[n]?.ref.sum === r.sum)); o.desk.again(); o.desk.tell("files") }

    /** Makes a chosen file one of the video's. */
    const takeIn = Effect.fnUntraced(function* (o: Open, c: Chosen) {
      const d = o.desk
      // The same file twice is one file, used twice.
      const ref = yield* footage.add(c), same = Object.entries(o.project.files).find(([, u]) => u.ref.sum === ref.sum), name = same?.[0] ?? footage.srcOf?.(ref) ?? free(chosenName(c), (n) => n in o.project.files)
      const found = same ? undefined : yield* footage.find(ref)
      const f = same?.[1].facts ?? (yield* bring(name, found?.at === "here" ? found.file : chosenMedia(c)).pipe(Effect.tapError(() => footage.remove(ref).pipe(Effect.ignore))))
      d.facts.set(name, f); d.core.facts(name, f); o.project = { ...o.project, files: { ...o.project.files, [name]: { ref, facts: f } } }
      return { ref, same, name, f }
    })
    const keep: Shape["keep"] = Effect.fn("Studio.keep")(function* (file) {
      const o = open; if (!o) return undefined
      const { ref, same, name } = yield* takeIn(o, footage.keep ? yield* footage.keep(file) : { file }); if (!same) yield* Effect.forkDetach(listen(o, name, ref))
      return { src: name, known: step.footage(name, ref) }
    })
    const add: Shape["add"] = Effect.fn("Studio.add")(function* (files) {
      const o = open; if (!o) return; const d = o.desk
      for (const c of files) {
        const cname = chosenName(c)
        if (TEXTS.test(cname)) {
          const src = pieceAt(d.view, d.time)?.clip.src, talk = src && d.facts.get(src)?.sound ? src : Object.entries(o.project.files).find(([, u]) => u.facts.kind === "video" && u.facts.sound)?.[0]; if (!talk) return yield* problem("There's no speech to put words to", "Open a video with sound first, then its transcript.")
          const ref = "pc" in c ? { sum: c.pc.sum, size: c.pc.size, name: c.pc.name } : undefined
          const name = (ref && footage.srcOf?.(ref)) ?? free(cname, (n) => n in o.project.texts || n in o.project.files), bytes = yield* transcript(c); d.core.file(name, bytes); stage.pictures.tell("give", { name, bytes })
          if (!d.edit([step.set("words", { ...d.view.doc.words, [talk]: name })], { sel: null })) return yield* problem(`${cname} isn't a transcript Scar can read`, `${d.refused} It needs words with their times: JSON from Whisper or ElevenLabs, SRT or VTT.`)
          o.project = { ...o.project, texts: { ...o.project.texts, [name]: bytes } }; d.tell("open"); continue
        }
        const { ref, same, name, f } = yield* takeIn(o, c)
        const here = d.time, over = pieceAt(d.view, here), known = step.footage(name, ref)
        const ok = f.kind === "sound" ? d.edit([d.view.music ? step.set(`${d.view.music.address}.src`, name) : step.add("audio", { id: "music", src: name, volume: 0.3, duck: true, fadeOut: 2 }), known], { sel: { kind: "music" } })
          : f.kind === "picture" ? d.edit([step.add("layers", { type: "image", src: name, start: round(here), end: round(Math.min(d.view.seconds, here + 3)), at: "top-right", width: "36%", radius: 24, enter: "rise", exit: "fade" }), known])
          : d.edit([step.add("clips", { src: name }, over && over.clip.json.id ? { after: over.clip.id } : {}), known])
        if (!ok) return yield* problem(`${cname} can't be added`, d.refused)
        if (f.kind === "picture") { const l = d.view.layers[d.view.layers.length - 1]; if (l) d.select({ kind: "layer", id: l.id }) }
        if (!same && (f.kind === "sound" || f.sound)) yield* Effect.forkDetach(listen(o, name, ref))
        if (!same) yield* Effect.forkDetach(lighten(o, name, ref, f))
      }
      later(true)
    })
    const table: Shape["table"] = Effect.gen(function* () {
      const o = open, c = (yield* footage.choose("table", false))[0]; if (!o || !c) return undefined
      const cname = chosenName(c); if (!TABLE.test(cname)) return yield* problem(`${cname} isn't a colour table`, "Choose a file that ends in .cube.")
      // Served by the computer, it keeps the name it has there, because the export reads it from the disk.
      const ref = yield* footage.add(c), name = footage.srcOf?.(ref) ?? free(cname, (n) => n in o.project.texts || n in o.project.files), bytes = yield* transcript(c)
      o.desk.core.file(name, bytes); stage.pictures.tell("give", { name, bytes }); o.project = { ...o.project, texts: { ...o.project.texts, [name]: bytes } }; return name
    })
    const round = (x: number) => Math.round(x * 1000) / 1000
    const order = (height: number, draft?: boolean): Order | undefined => {
      const o = open, a = o?.desk.core.answer; if (!o || !a) return undefined; const h = Math.min(height, a.height), text = o.desk.core.text(); let n = 5381; for (let i = 0; i < text.length; i++) n = (n * 33 ^ text.charCodeAt(i)) >>> 0
      return { projectId: o.project.id, name: `${o.project.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "video"}.mp4`, height: h, width: Math.round(a.width * h / a.height), fps: a.fps, seconds: a.seconds, print: `${n} ${text.length} ${h} ${Object.values(o.project.files).map((u) => u.ref.sum).join(" ")}`, ...(draft ? { draft } : {}) }
    }
    looking(stage.pictures); yield* Effect.addFinalizer(() => closeNow)
    return Studio.of({
      facts: Stream.fromPubSub(news), now: () => open && { desk: open.desk, smalls: open.smalls }, bring: async (names) => { const o = open; if (!o) return false; const give = giver(o.project.id, o.desk.core, o.desk.facts, o.project.texts); let any = false; for (const n of names) any = await give(n) || any; return any }, start, add, table, keep, open: openIt, order,
      gather: Effect.fn("Studio.gather")(function* (files) { if (!waiting) return yield* start(files); waiting.files.push(...files); return yield* tryGather }),
      close: Effect.gen(function* () { yield* closeNow; unlock?.(); unlock = undefined }),
      found: Effect.fn("Studio.found")(function* (files) {
        const o = open; if (!o) return
        for (const c of files) {
          const cname = chosenName(c), ref = yield* footage.add(c), name = [...o.desk.missing].find((n) => o.project.files[n]?.ref.sum === ref.sum)
          if (name) { const got = yield* footage.find(ref); yield* back(o, name, got.at === "here" ? got.file : chosenMedia(c)); continue }
          const same = [...o.desk.missing].find((n) => base(n).toLowerCase() === cname.toLowerCase()); yield* footage.remove(ref).pipe(Effect.ignore)
          return yield* problem(same ? `This is another ${same}` : `${cname} isn't the file that's missing`, `It has other contents than the one this video was made with. Look for ${[...o.desk.missing].join(", ")}, as it was.`, "find")
        }
        after(o)
      }),
      allow: Effect.gen(function* () { const o = open; if (!o) return; yield* footage.allow(o.asks); for (const n of [...o.desk.missing]) { const u = o.project.files[n]!, f = yield* footage.find(u.ref); if (f.at === "here") yield* back(o, n, f.file); else if (f.at === "gone") o.asks = o.asks.filter((r) => r.sum !== u.ref.sum) } after(o) }),
      write: (model) => Stream.unwrap(Effect.gen(function* () {
        const o = open, talk = o && talkOf(o), file = talk && here.get(talk); if (!o || !talk || !file) return Stream.fail(problem("There's nothing to listen to", "Open a video with sound first."))
        // The small pictures wait, so that the speech model has the memory and the processor.
        stage.pictures.tell("rest", { on: true })
        return words.make({ file, ref: o.project.files[talk]!.ref }, model).pipe(Stream.tap((h) => "loading" in h ? Effect.void : Effect.sync(() => take(o, talk, h.json, h.said, h.src))), Stream.ensuring(Effect.sync(() => { stage.pictures.tell("rest", { on: false }); if (open === o) tell() })))
      })),
      rename: (name) => Effect.sync(() => { if (open && name.trim()) { open.project = { ...open.project, name: name.trim() }; tell(); later(true) } }),
      export: Effect.fn("Studio.export")(function* (height, on, draft) { const o = order(height, draft); if (!o || !open) return yield* problem("There's nothing to export", "Open a video first."); if (open.desk.missing.size) return yield* problem(`${[...open.desk.missing].join(", ")} isn't here`, "The export needs the original. Find it first, then export.", "find"); open.desk.halt(); yield* save; return yield* exporter.run(o, on) }),
    })
  }))
}

// The services backed by `scar edit` on this computer: timelines on disk, footage read in parts over localhost, whisper.cpp, and the native engine.
import { Effect, Layer, Queue, Stream } from "effect"
import { type Facts, sumOf } from "../../../core/core.ts"
import { type Job, Pc, type PcCodec, type PcOrder, PcError, type PcFile, type PcProject, type WordsJob } from "../../../core/pc.ts"
import { type Can, Export, type Order } from "./Export.ts"
import type { How } from "./Queue.ts"
import { type Added, type Chosen, Footage, type Found, type MediaFile, picked, type Ref, type Wanted } from "./Footage.ts"
import { Nobody } from "./Later.ts"
import { type Problem, problem } from "./Problem.ts"
import { type Group, type Project, Projects, type Used, type Version } from "./Projects.ts"
import { type Heard, type Model, type ModelId, Words } from "./Words.ts"

const stem = (n: string) => n.replace(/^.*[\\/]/, "").replace(/\.\w+$/, "")
const slug = (n: string) => n.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "video"
/** Sound from web/media counts from the first picture, so leave out `scar probe`'s offset. */
const stripOffset = (f: Facts | null): Facts => {
  if (!f) return { kind: "video" }
  const { offset: _, ...rest } = f
  return rest
}
const err = (e: unknown, title: string, fix: "find" | "export" | "none" = "none"): Problem => {
  if (e instanceof PcError) return problem(title, e.message, fix)
  return problem(title, e instanceof Error ? e.message : String(e), fix)
}
const tryPc = <A>(f: () => Promise<A>, title: string, fix: "find" | "export" | "none" = "none") =>
  Effect.tryPromise({ try: f, catch: (e) => err(e, title, fix) })

const PC_MODELS: ReadonlyArray<{ readonly id: ModelId; readonly whisper: string; readonly bytes: number }> = [
  { id: "fast", whisper: "base.en", bytes: 148e6 },
  { id: "better", whisper: "small.en", bytes: 488e6 },
]

/** An order in the words of the native engine. Less is better in its scales of quality, and each codec has one of its own. */
const CRF = { h264: { small: 24, good: 18, best: 14 }, h265: { small: 28, good: 22, best: 18 }, av1: { small: 38, good: 30, best: 22 }, vp9: { small: 36, good: 28, best: 20 } } as const
const asked = (h: How, name: string): PcOrder => {
  const about = { kind: h.kind as NonNullable<PcOrder["kind"]>, name: name.replace(/\.\w+$/, "") }
  if (h.at !== undefined) return { ...about, at: h.at, width: h.width, height: h.height }
  const range = h.from === undefined && h.to === undefined ? {} : { fps: h.fps, from: Math.round((h.from ?? 0) * h.fps), to: Math.max(0, Math.round((h.to ?? 86400) * h.fps) - 1) }
  if (/^(wav|mp3|m4a|flac)$/.test(h.kind)) return { ...about, ...range, ...(h.kind === "wav" || h.kind === "flac" ? {} : { audioBitrate: h.soundBits }) }
  const codec = h.codec ?? "h264"; return { ...about, ...range, codec, width: h.width, height: h.height, fps: h.fps, ...(codec === "prores" ? { profile: h.profile ?? "hq" } : h.bitrate ? { bitrate: h.bitrate } : { crf: CRF[codec][h.quality] }), ...(h.sound ? { audioBitrate: h.soundBits } : { muted: true }) }
}
/** What a file that's gone was, as far as the timeline tells: as long as the last moment that's used, and as large as the video. So the rest can be worked on. */
const guessed = (text: string, src: string): Facts => {
  try {
    const doc = JSON.parse(text) as { size?: [number, number]; fps?: number; clips?: ReadonlyArray<Record<string, unknown>>; layers?: ReadonlyArray<Record<string, unknown>>; audio?: ReadonlyArray<Record<string, unknown>> }, num = (x: unknown) => typeof x === "number" ? x : 0
    const seconds = Math.max(1, ...[...doc.clips ?? [], ...doc.layers ?? [], ...doc.audio ?? []].filter((x) => x.src === src || x.sound === src).map((x) => Math.max(num(x.out), num(x.in) + (num(x.end) - num(x.start)) * (num(x.speed) || 1)))) + 1, [width, height] = doc.size ?? [1920, 1080], sound = { codec: "aac", channels: 2, rate: 48000, seconds }
    return /\.(png|jpe?g|webp|avif|gif|svg)$/i.test(src) ? { kind: "picture", width, height } : /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(src) ? { kind: "sound", seconds, sound } : { kind: "video", width, height, fps: doc.fps ?? 30, seconds, sound }
  } catch { return { kind: "video" } }
}

export const PcLayers = (pc: Pc) => {
  const marks = new Map<string, string>()
  const bySum = new Map<string, PcFile>()
  const bySrc = new Map<string, PcFile>()
  let saving: Promise<void> = Promise.resolve(), folder: Promise<Group> | undefined
  const home = () => folder ??= pc.projects().then((r) => ({ id: "folder", name: r.folder }))

  const mediaOf = (f: PcFile): MediaFile => ({ ...pc.source(f.id), size: f.size, name: f.name })
  const remember = (f: PcFile): MediaFile => {
    if (f.sum) bySum.set(f.sum, f)
    bySrc.set(f.src, f)
    return mediaOf(f)
  }
  const toProject = (p: PcProject, inside?: Group): Project => {
    marks.set(p.name, p.mark)
    const files: Record<string, Used> = {}, known = (() => { try { return (JSON.parse(p.text) as { files?: Record<string, Ref> }).files ?? {} } catch { return {} } })()
    for (const f of p.files) {
      if (f.id !== null) {
        remember(f)
        files[f.src] = { ref: { sum: f.sum, size: f.size, name: f.name }, facts: stripOffset(f.facts) }
      } else {
        files[f.src] = { ref: known[f.src] ?? { sum: "", size: 0, name: f.src }, facts: guessed(p.text, f.src) }
      }
    }
    return { id: p.name, name: stem(p.name), changed: Date.now(), seconds: 0, timeline: p.text, files, texts: {}, at: 0, in: inside }
  }

  const projects = Layer.succeed(Projects, Projects.of({
    canRemove: false,
    list: tryPc(() => pc.projects(), "Couldn't list the timelines").pipe(
      Effect.map((r) => [...r.projects].sort((a, b) => b.changed - a.changed).map((p) => ({ id: p.name, name: stem(p.name), changed: p.changed, seconds: 0, in: { id: "folder", name: r.folder } }))),
    ),
    open: (id) => tryPc(async () => toProject(await pc.open(id), await home()), `${stem(id)} can't be opened`),
    home: tryPc(home, "Couldn't read the folder"),
    save: (p) => Effect.tryPromise({
      try: async () => {
        let done!: () => void
        const gate = new Promise<void>((r) => { done = r })
        const prev = saving; saving = gate
        await prev
        try {
          const mark = marks.get(p.id) ?? "new"
          const res = await pc.save(p.id, p.timeline, mark)
          if ("conflict" in res) {
            marks.set(p.id, res.conflict.mark)
            return { conflict: { text: res.conflict.text } }
          }
          marks.set(p.id, res.mark)
          return undefined
        } finally {
          done()
        }
      },
      catch: (e) => err(e, `${p.name} wasn't saved`),
    }),
    past: (id) => tryPc(() => pc.past(id), "Couldn't read undo history").pipe(Effect.orElseSucceed(() => [])),
    keepPast: (id, delta, all) => tryPc(() => pc.keepPast(id, all ?? delta), "Couldn't save undo history").pipe(Effect.asVoid, Effect.ignore),
    back: () => Effect.void,
    remove: () => Effect.fail(problem("Delete the file in your folder", "Scar doesn't remove timeline files from your computer.")),
    rename: (id, name) => tryPc(async () => { const to = `${name.replace(/[\\/\x00-\x1f\x7f]/g, "-").replace(/^[.\s]+|\s+$/g, "").slice(0, 150) || "video"}.json`; if (to === id) return id; const mark = await pc.rename(id, to); marks.delete(id); marks.set(to, mark); return to }, `${stem(id)} can't be renamed`),
    duplicate: (id, name) => tryPc(async () => { const { text } = await pc.open(id), { projects: all } = await pc.projects(), taken = new Set(all.map((p) => p.name.toLowerCase())), base = name.replace(/[\\/\x00-\x1f\x7f]/g, "-").replace(/^\.+/, "") || "video"; let to = `${base}.json`; for (let i = 2; taken.has(to.toLowerCase()); i++) to = `${base} ${i}.json`; const r = await pc.save(to, text, "new"); if ("conflict" in r) throw new Error(`${to} is there already`); return to }, `${stem(id)} can't be duplicated`),
    versions: (id) => tryPc(() => pc.versions<Version>(id), "Couldn't read the versions").pipe(Effect.orElseSucceed(() => [])),
    keepVersions: (id, all) => tryPc(() => pc.keepVersions(id, all), "The version wasn't kept").pipe(Effect.asVoid),
    newId: (name) => tryPc(async () => {
      const { projects: all } = await pc.projects()
      const taken = new Set(all.map((p) => p.name.toLowerCase()))
      const base = slug(name)
      let file = `${base}.json`
      for (let i = 2; taken.has(file.toLowerCase()); i++) file = `${base}-${i}.json`
      marks.set(file, "new")
      return file
    }, "Couldn't create a timeline"),
    watch: (id) => Stream.callback<Project>(Effect.fnUntraced(function* (queue) {
      const stop = new AbortController()
      yield* Effect.addFinalizer(() => Effect.sync(() => stop.abort()))
      yield* Effect.promise(async () => {
        try {
          while (!stop.signal.aborted) {
            const seen = marks.get(id)
            if (!seen || seen === "new") { await new Promise((r) => setTimeout(r, 400)); continue }
            const next = await pc.changed(id, seen, stop.signal)
            await saving
            if (stop.signal.aborted) break
            if (next === marks.get(id)) continue
            // The answer can come late, about a save from here that others have followed. Only a file that isn't the last one saved from here is somebody else's.
            let p: PcProject, mine: string | undefined
            do { mine = marks.get(id); p = await pc.open(id); await saving } while (marks.get(id) !== mine && !stop.signal.aborted)
            if (stop.signal.aborted) break
            if (p.mark === mine) continue
            Queue.offerUnsafe(queue, toProject(p, await home()))
          }
        } catch {
          // Aborted or server closed; stop watching quietly.
        } finally {
          Queue.endUnsafe(queue)
        }
      })
    })),
  }))

  const footage = Layer.succeed(Footage, Footage.of({
    choose: (kind, several) => Effect.tryPromise({
      try: async (): Promise<ReadonlyArray<Chosen>> => {
        try {
          const got = await pc.choose(kind === "transcript" ? "words" : kind === "music" ? "sound" : kind === "table" ? "table" : kind === "folder" ? "folder" : undefined)
          return got.map((f) => ({ pc: f, media: remember(f) }))
        } catch (e) {
          if (e instanceof PcError && e.status === 501) return picked(kind, several)
          throw e
        }
      },
      catch: (e) => err(e, "Couldn't open the file picker"),
    }),
    add: (c) => Effect.tryPromise({
      try: async (): Promise<Added> => {
        if ("pc" in c) { remember(c.pc); return { ref: { sum: c.pc.sum, size: c.pc.size, name: c.pc.name }, fresh: false } }
        const ref = await sumOf(c.file, c.file.name)
        const found = await pc.findBy(ref)
        if (!found) throw problem(`${c.file.name} isn't in a folder Scar can read`, "Put it in the project folder or in Videos, Downloads, Desktop, Pictures, Music or Documents, or pick it from the computer's dialog.", "find")
        remember(found)
        return { ref, fresh: false }
      },
      catch: (e) => e instanceof Error && "_tag" in e && (e as { _tag: string })._tag === "Problem" ? e as Problem : err(e, "Couldn't add that file", "find"),
    }),
    keep: (f) => tryPc(async (): Promise<Chosen> => { const got = await pc.keep(f.name, f); return { pc: got, media: remember(got) } }, "The recording wasn't saved"),
    find: (ref) => Effect.tryPromise({
      try: async (): Promise<Found> => {
        const hit = (ref.sum && bySum.get(ref.sum)) || (ref.sum ? await pc.findBy(ref) : undefined)
        if (hit) return { at: "here", file: remember(hit) }
        return { at: "gone" }
      },
      catch: () => problem("The file can't be read", "It may have moved or been deleted.", "find"),
    }),
    allow: () => Effect.void,
    remove: () => Effect.void,
    srcOf: (ref) => ref.sum ? bySum.get(ref.sum)?.src : undefined,
    factsOf: (ref) => { const f = ref.sum ? bySum.get(ref.sum)?.facts : undefined; return f ? stripOffset(f) : undefined },
    want: (project, name) => tryPc(async (): Promise<Wanted | undefined> => {
      const hit = await pc.find(project, name)
      if (!hit) return undefined
      if ("family" in hit) {
        const bytes = await pc.bytes(hit.file.id)
        return { kind: "font", family: hit.family, src: hit.file.src, bytes }
      }
      remember(hit)
      const bytes = await pc.bytes(hit.id)
      return { kind: "file", bytes }
    }, `Couldn't read ${name}`),
    unpack: (file, name, ref, on) => tryPc(async () => { remember(await pc.unpack(name, file, ref, on)) }, `${name} can't be put into the project's folder`),
    light: (ref, signal) => Effect.promise(async () => {
      const f = ref.sum ? bySum.get(ref.sum) : undefined; if (!f) return undefined
      // Without one the video itself is shown, as before.
      const got = await pc.light(f.id, signal).catch(() => undefined); return got && mediaOf(got)
    }),
    readBytes: (c) => tryPc(async () => "pc" in c ? pc.bytes(c.pc.id) : new Uint8Array(await c.file.arrayBuffer()), "Couldn't read the file"),
  }))

  const words = Layer.succeed(Words, Words.of({
    models: Effect.tryPromise({
      try: async (): Promise<ReadonlyArray<Model>> => {
        const m = await pc.models()
        return PC_MODELS.map((x) => ({
          id: x.id,
          bytes: x.bytes,
          here: m.here.includes(x.whisper),
          note: m.here.includes(x.whisper) ? "Ready on this computer (whisper.cpp)" : m.can ? `Downloads ${Math.round(x.bytes / 1e6)} MB once on this computer (whisper.cpp)` : "Install cmake and git on this computer to build whisper.cpp",
        }))
      },
      catch: () => PC_MODELS.map((x) => ({ id: x.id, bytes: x.bytes, here: false })),
    }).pipe(Effect.orElseSucceed(() => PC_MODELS.map((x) => ({ id: x.id, bytes: x.bytes, here: false })))),
    make: ({ ref }, model) => Stream.callback<Heard, Problem>(Effect.fnUntraced(function* (queue) {
      const stop = new AbortController()
      let jobId: number | undefined
      yield* Effect.addFinalizer(() => Effect.sync(() => { stop.abort(); if (jobId !== undefined) void pc.stop(jobId).catch(() => {}) }))
      yield* Effect.promise(async () => {
        try {
          const f = (ref.sum && bySum.get(ref.sum)) || (ref.sum ? await pc.findBy(ref) : undefined)
          if (!f) { void Effect.runPromise(Queue.fail(queue, problem("The recording isn't on this computer", "Open it again first.", "find"))); return }
          const pick = PC_MODELS.find((x) => x.id === model)?.whisper ?? "base.en"
          jobId = await pc.writeDown(f.id, { model: pick })
          while (!stop.signal.aborted) {
            const s = await pc.job<WordsJob>(jobId)
            if (stop.signal.aborted) break
            if (s.state === "running") {
              if (s.part !== null) Queue.offerUnsafe(queue, { part: s.part, json: "", said: 0 })
              await new Promise((r) => setTimeout(r, 300))
              continue
            }
            if (s.state === "stopped") { Queue.endUnsafe(queue); return }
            if (s.state === "failed") { void Effect.runPromise(Queue.fail(queue, problem("Transcription failed", s.errors.map((e) => e.message).join(" ") || "whisper.cpp failed."))); return }
            remember(s.file)
            const bytes = await pc.bytes(s.file.id)
            Queue.offerUnsafe(queue, { part: 1, json: new TextDecoder().decode(bytes), said: s.words, src: s.file.src })
            Queue.endUnsafe(queue)
            return
          }
        } catch (e) {
          if (!stop.signal.aborted) void Effect.runPromise(Queue.fail(queue, err(e, "Transcription failed")))
        }
      })
    })),
  }))

  let can: Promise<ReadonlyArray<PcCodec>> | undefined
  const exporter = Layer.succeed(Export, Export.of({
    bytes: (o: Order) => (o.width * o.height * o.fps * 0.08 + 192e3) / 8 * o.seconds * 1.04,
    shares: false,
    run: (o, on) => Effect.callback((resume) => {
      const stop = new AbortController()
      let jobId: number | undefined
      void (async () => {
        try {
          jobId = await pc.export(o.projectId, { text: o.text, ...(o.how ? asked(o.how, o.name) : { kind: "mp4", ...(o.draft ? { draft: true } : {}) }) })
          const began = performance.now()
          while (!stop.signal.aborted) {
            const s: Job = await pc.job(jobId)
            if (stop.signal.aborted) return
            if (s.state === "running") {
              const part = s.part ?? 0
              const elapsed = Math.max(0.001, (performance.now() - began) / 1000)
              on({ part, bytes: 0, speed: part > 0.01 ? part * o.seconds / elapsed : 0 })
              await new Promise((r) => setTimeout(r, 250))
              continue
            }
            if (s.state === "stopped") { resume(Effect.fail(problem("Export stopped", "Nothing half-written was left behind.", "export"))); return }
            if (s.state === "failed") { resume(Effect.fail(problem("The export failed", s.errors.map((e) => e.message).join(" ") || "Scar couldn't render this timeline.", "export"))); return }
            resume(Effect.succeed({ name: s.file, bytes: s.result.bytes ?? s.result.size ?? 0, folder: s.folder }))
            return
          }
        } catch (e) {
          if (!stop.signal.aborted) resume(Effect.fail(err(e, "The export failed", "export")))
        }
      })()
      return Effect.sync(() => { stop.abort(); if (jobId !== undefined) void pc.stop(jobId).catch(() => {}) })
    }),
    save: () => Effect.void,
    can: () => Effect.promise(() => can ??= pc.can().catch(() => { can = undefined; return ["h264" as const] })).pipe(Effect.map((codecs): Can => ({ codecs, kinds: ["mp4", "mov", "mkv", ...(codecs.includes("vp9") || codecs.includes("av1") ? ["webm" as const] : []), "wav", "mp3", "m4a", "flac", "png", "jpg", "webp"] }))),
    share: () => Effect.succeed(false),
  }))

  return Layer.mergeAll(projects, footage, words, exporter, Nobody)
}

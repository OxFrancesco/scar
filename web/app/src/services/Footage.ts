// Files of a video, named by what's in them. Where the bytes are is this service's business alone: here, on the person's own device.
import { Context, Effect, Layer } from "effect"
import { type Known, sumOf } from "../../../core/core.ts"
import type { PcFile } from "../../../core/pc.ts"
import type { Footage as MediaFile } from "../../../media/src/bytes.ts"
import { type Problem, problem } from "./Problem.ts"
import * as Store from "./Store.ts"

export type { MediaFile }
/** Footage by its content: the same on every device, and in the `files` of the timeline. */
export type Ref = Known
/** A file somebody chose: from the browser, or straight from the computer when served by `scar edit`. */
export type Chosen =
  | { readonly file: File; readonly handle?: FileSystemFileHandle | undefined }
  | { readonly pc: PcFile; readonly media: MediaFile }
export const chosenName = (c: Chosen) => "pc" in c ? c.pc.name : c.file.name
export const chosenMedia = (c: Chosen): MediaFile => "pc" in c ? c.media : c.file
/** Where it stands: ready, waiting for the person's yes, or nowhere to be found. */
export type Found = { readonly at: "here"; readonly file: MediaFile } | { readonly at: "asks" } | { readonly at: "gone" }
export type Kind = "video" | "music" | "picture" | "transcript" | "table" | "any"
export type Wanted =
  | { readonly kind: "font"; readonly family: string; readonly src: string; readonly bytes: Uint8Array }
  | { readonly kind: "file"; readonly bytes: Uint8Array }

interface Shape {
  readonly choose: (kind: Kind, several: boolean) => Effect.Effect<ReadonlyArray<Chosen>, Problem>
  readonly add: (c: Chosen) => Effect.Effect<Ref, Problem>
  /** Puts a recording where the project's files are, when served by `scar edit`. Elsewhere it stays with the browser, as a chosen file does. */
  readonly keep?: (f: File) => Effect.Effect<Chosen, Problem>
  readonly find: (ref: Ref) => Effect.Effect<Found, Problem>
  /** Asks the browser for files it wants a yes for. Has to come from a press. */
  readonly allow: (refs: ReadonlyArray<Ref>) => Effect.Effect<void, Problem>
  readonly remove: (ref: Ref) => Effect.Effect<void, Problem>
  /** How the computer names this file in a timeline, when served by `scar edit`. */
  readonly srcOf?: (ref: Ref) => string | undefined
  /** Fetches a small file or font the core asked for, when served by `scar edit`. */
  readonly want?: (project: string, name: string) => Effect.Effect<Wanted | undefined, Problem>
  /** A smaller copy of a large video, for looking at while editing, when there is or can be one. It may take minutes. */
  readonly light?: (ref: Ref, signal: AbortSignal) => Effect.Effect<MediaFile | undefined>
  /** Reads a chosen text file's bytes, whether from the browser or from the computer. */
  readonly readBytes?: (c: Chosen) => Effect.Effect<Uint8Array, Problem>
}
export class Footage extends Context.Service<Footage, Shape>()("scar/Footage") {}

const TYPES: Record<Kind, Record<string, string[]>> = {
  video: { "video/*": [".mp4", ".mov", ".m4v", ".mkv", ".webm"], "image/*": [".png", ".jpg", ".jpeg", ".webp"], "application/json": [".json"], "text/plain": [".srt", ".vtt"], "audio/*": [".mp3", ".m4a", ".wav"] },
  music: { "audio/*": [".mp3", ".m4a", ".wav", ".aac", ".ogg", ".flac"] }, picture: { "image/*": [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif"] }, transcript: { "application/json": [".json"], "text/plain": [".srt", ".vtt"] }, table: { "text/plain": [".cube"] }, any: {},
}
type Picker = (o: object) => Promise<FileSystemFileHandle[]>
interface Permitted { queryPermission?: (o: object) => Promise<PermissionState>; requestPermission?: (o: object) => Promise<PermissionState> }
interface Row extends Ref { readonly handle?: FileSystemFileHandle | undefined; readonly blob?: Blob; readonly copied?: boolean }

export const picked = async (kind: Kind, several: boolean): Promise<ReadonlyArray<Chosen>> => {
  const types = TYPES[kind], open = (window as { showOpenFilePicker?: Picker }).showOpenFilePicker
  if (open) {
    const handles = await open({ multiple: several, id: kind, ...(kind === "any" ? {} : { types: [{ description: { video: "Videos", music: "Music", picture: "Pictures", transcript: "Transcripts", table: "Colour tables", any: "" }[kind], accept: types }] }) }).catch((e: Error) => { if (e.name === "AbortError") return []; throw e })
    return Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() })))
  }
  return new Promise((done) => {
    const i = document.createElement("input"); i.type = "file"; i.multiple = several; i.hidden = true; if (kind !== "any") i.accept = Object.entries(types).flatMap(([t, e]) => [t, ...e]).join(",")
    const end = (files: ReadonlyArray<File>) => { i.remove(); done(files.map((file) => ({ file }))) }; i.onchange = () => end([...i.files ?? []]); i.oncancel = () => end([]); document.body.append(i); i.click()
  })
}

const SMALL = 48e6, folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("footage", { create: true })
/** Without a handle the browser forgets a file with the page. Then a copy stays here, when there's room for it twice over. */
const copy = async (file: File, sum: string) => {
  const { quota = 0, usage = 0 } = await navigator.storage.estimate(); if (quota - usage < file.size * 2 + 5e8) return false
  const h = await (await folder()).getFileHandle(sum, { create: true }); if (!h.createWritable) return false
  await file.stream().pipeTo(await h.createWritable()); return true
}
const broken = () => problem("The file can't be read", "It may have moved, or its drive is no longer connected. Choose it again.", "find")
const local = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: broken })

export const FootageHere = Layer.succeed(Footage, Footage.of({
  choose: (kind, several) => local(() => picked(kind, several)),
  add: Effect.fn("Footage.add")(function* (c: Chosen) {
    if ("pc" in c) return { sum: c.pc.sum, size: c.pc.size, name: c.pc.name }
    const { file, handle } = c
    const ref = yield* local(() => sumOf(file, file.name)), row: Row = handle ? { ...ref, handle } : file.size <= SMALL ? { ...ref, blob: file } : ref
    yield* Store.put("footage", row)
    if (!handle && file.size > SMALL) yield* Effect.forkDetach(local(() => copy(file, ref.sum)).pipe(Effect.flatMap((copied) => copied ? Store.put("footage", { ...row, copied }) : Effect.void), Effect.ignore))
    return ref
  }),
  find: Effect.fn("Footage.find")(function* (ref: Ref) {
    const row = yield* Store.get<Row>("footage", ref.sum); if (!row) return { at: "gone" } as Found
    if (row.blob) return { at: "here", file: new File([row.blob], ref.name, { type: row.blob.type }) } as Found
    if (row.copied) return yield* local(async () => await (await (await folder()).getFileHandle(ref.sum)).getFile()).pipe(Effect.map((f): Found => ({ at: "here", file: new File([f], ref.name) })), Effect.orElseSucceed((): Found => ({ at: "gone" })))
    const h = row.handle as (FileSystemFileHandle & Permitted) | undefined; if (!h) return { at: "gone" } as Found
    return yield* local(async (): Promise<Found> => (await h.queryPermission?.({ mode: "read" }) ?? "granted") === "granted" ? { at: "here", file: await h.getFile() } : { at: "asks" }).pipe(Effect.orElseSucceed((): Found => ({ at: "gone" })))
  }),
  allow: Effect.fn("Footage.allow")(function* (refs: ReadonlyArray<Ref>) {
    for (const ref of refs) { const row = yield* Store.get<Row>("footage", ref.sum), h = row?.handle as (FileSystemFileHandle & Permitted) | undefined; if (h?.requestPermission) yield* local(() => h.requestPermission!({ mode: "read" })).pipe(Effect.ignore) }
  }),
  remove: Effect.fn("Footage.remove")(function* (ref: Ref) { yield* Store.remove("footage", ref.sum); yield* Store.remove("levels", ref.sum); yield* local(async () => (await folder()).removeEntry(ref.sum)).pipe(Effect.ignore) }),
}))

// Files of a video, named by what's in them. Where the bytes are is this service's business alone: here, on the person's own device.
import { Context, Effect, Layer } from "effect"
import { type Problem, problem } from "./Problem.ts"
import * as Store from "./Store.ts"

/** Footage by its content: the same on every device. The rule for `sum` is in web/README.md. */
export interface Ref { readonly sum: string; readonly size: number; readonly name: string }
/** A file somebody chose, with the handle that finds it again where the browser gives one. */
export interface Chosen { readonly file: File; readonly handle?: FileSystemFileHandle | undefined }
/** Where it stands: ready, waiting for the person's yes, or nowhere to be found. */
export type Found = { readonly at: "here"; readonly file: File } | { readonly at: "asks" } | { readonly at: "gone" }
export type Kind = "video" | "music" | "picture" | "transcript" | "any"

interface Shape {
  readonly choose: (kind: Kind, several: boolean) => Effect.Effect<ReadonlyArray<Chosen>, Problem>
  readonly add: (c: Chosen) => Effect.Effect<Ref, Problem>
  readonly find: (ref: Ref) => Effect.Effect<Found, Problem>
  /** Asks the browser for files it wants a yes for. Has to come from a press. */
  readonly allow: (refs: ReadonlyArray<Ref>) => Effect.Effect<void, Problem>
  readonly remove: (ref: Ref) => Effect.Effect<void, Problem>
}
export class Footage extends Context.Service<Footage, Shape>()("scar/Footage") {}

const PIECE = 65536
export const sumOf = async (f: Blob) => {
  const size = f.size, head = new Uint8Array(8); new DataView(head.buffer).setBigUint64(0, BigInt(size), true)
  const parts = size <= PIECE * 64 ? [f] : Array.from({ length: 64 }, (_, i) => { const a = Math.floor(i * (size - PIECE) / 63); return f.slice(a, a + PIECE) })
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob([head, ...parts]).arrayBuffer())).subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")
}

const TYPES: Record<Kind, Record<string, string[]>> = {
  video: { "video/*": [".mp4", ".mov", ".m4v", ".mkv", ".webm"], "image/*": [".png", ".jpg", ".jpeg", ".webp"], "application/json": [".json"], "text/plain": [".srt", ".vtt"], "audio/*": [".mp3", ".m4a", ".wav"] },
  music: { "audio/*": [".mp3", ".m4a", ".wav", ".aac", ".ogg", ".flac"] }, picture: { "image/*": [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif"] }, transcript: { "application/json": [".json"], "text/plain": [".srt", ".vtt"] }, any: {},
}
type Picker = (o: object) => Promise<FileSystemFileHandle[]>
interface Permitted { queryPermission?: (o: object) => Promise<PermissionState>; requestPermission?: (o: object) => Promise<PermissionState> }
interface Row extends Ref { readonly handle?: FileSystemFileHandle | undefined; readonly blob?: Blob; readonly copied?: boolean }

const picked = async (kind: Kind, several: boolean): Promise<ReadonlyArray<Chosen>> => {
  const types = TYPES[kind], open = (window as { showOpenFilePicker?: Picker }).showOpenFilePicker
  if (open) {
    const handles = await open({ multiple: several, id: kind, ...(kind === "any" ? {} : { types: [{ description: { video: "Videos", music: "Music", picture: "Pictures", transcript: "Transcripts", any: "" }[kind], accept: types }] }) }).catch((e: Error) => { if (e.name === "AbortError") return []; throw e })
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
  add: Effect.fn("Footage.add")(function* ({ file, handle }: Chosen) {
    const sum = yield* local(() => sumOf(file)), ref: Ref = { sum, size: file.size, name: file.name }, row: Row = handle ? { ...ref, handle } : file.size <= SMALL ? { ...ref, blob: file } : ref
    yield* Store.put("footage", row)
    if (!handle && file.size > SMALL) yield* Effect.forkDetach(local(() => copy(file, sum)).pipe(Effect.flatMap((copied) => copied ? Store.put("footage", { ...row, copied }) : Effect.void), Effect.ignore))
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

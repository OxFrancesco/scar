// The browser's own database, as effects. Only the local answers of the other services use it.
import { Effect } from "effect"
import { type Problem, problem } from "./Problem.ts"

const STORES = ["projects", "footage", "levels"] as const
export type StoreName = (typeof STORES)[number]
let opened: Promise<IDBDatabase> | undefined
const base = () => opened ??= new Promise((done, failed) => {
  const r = indexedDB.open("scar", 1); r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: s === "projects" ? "id" : "sum" }) }
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = undefined }; done(r.result) }; r.onerror = () => { opened = undefined; failed(r.error) }
})
const run = <A>(store: StoreName, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<A>): Effect.Effect<A, Problem> => Effect.tryPromise({
  try: async () => { const db = await base(); return new Promise<A>((done, failed) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => done(r.result); t.onabort = t.onerror = () => failed(t.error ?? r.error) }) },
  catch: (e) => e instanceof Error && e.name === "QuotaExceededError" ? problem("There's no room on this device", "The last change isn't saved. Delete something, then change anything to save again.") : problem("This browser can't save here", "It doesn't let pages keep anything, as in a private window. Open Scar in a normal window, or your work is gone when you close it."),
})
export const get = <A>(store: StoreName, key: string) => run<A | undefined>(store, "readonly", (s) => s.get(key))
export const all = <A>(store: StoreName) => run<A[]>(store, "readonly", (s) => s.getAll())
export const put = (store: StoreName, value: unknown) => run(store, "readwrite", (s) => s.put(value)).pipe(Effect.asVoid)
export const remove = (store: StoreName, key: string) => run(store, "readwrite", (s) => s.delete(key)).pipe(Effect.asVoid)

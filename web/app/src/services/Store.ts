// The browser's own database, as effects. Only the local answers of the other services use it.
import { Effect } from "effect"
import { type Problem, problem } from "./Problem.ts"

/** What came later has a database of its own. A tab that still runs an older page can go on saving in the first one, which it couldn't with a higher number. */
const BASES = { scar: { number: 3, stores: ["projects", "footage", "levels", "past", "heard"] }, "scar-more": { number: 1, stores: ["versions", "exports"] } } as const
type Base = keyof typeof BASES
export type StoreName = (typeof BASES)[Base]["stores"][number]
const baseOf = (s: StoreName): Base => s === "versions" || s === "exports" ? "scar-more" : "scar", opened = new Map<Base, Promise<IDBDatabase>>()
const opening = (name: Base, number: number | undefined) => new Promise<IDBDatabase>((done, failed) => {
  const r = indexedDB.open(name, number); r.onupgradeneeded = () => { for (const s of BASES[name].stores) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: s === "past" ? ["id", "n"] : s === "projects" || s === "versions" || s === "exports" ? "id" : "sum" }) }
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened.delete(name) }; done(r.result) }; r.onerror = () => failed(r.error)
})
const base = (name: Base) => {
  let b = opened.get(name); if (b) return b
  // A newer page may have been here already. What this one needs is still there.
  opened.set(name, b = opening(name, BASES[name].number).catch((e: Error) => { if (e.name !== "VersionError") throw e; return opening(name, undefined) })); b.catch(() => opened.delete(name)); return b
}
const run = <A>(store: StoreName, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<A>): Effect.Effect<A, Problem> => Effect.tryPromise({
  try: async () => { const db = await base(baseOf(store)); return new Promise<A>((done, failed) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => done(r.result); t.onabort = t.onerror = () => failed(t.error ?? r.error) }) },
  catch: (e) => e instanceof Error && e.name === "QuotaExceededError" ? problem("There's no room on this device", "The last change isn't saved. Delete something, then change anything to save again.") : problem("This browser can't save here", "It doesn't let pages keep anything, as in a private window. Open Scar in a normal window, or your work is gone when you close it."),
})
export const get = <A>(store: StoreName, key: string) => run<A | undefined>(store, "readonly", (s) => s.get(key))
export const all = <A>(store: StoreName) => run<A[]>(store, "readonly", (s) => s.getAll())
export const put = (store: StoreName, value: unknown) => run(store, "readwrite", (s) => s.put(value)).pipe(Effect.asVoid)
/** Changes one row in one go, so nobody else's change comes in between. Without a row nothing happens, and `f` can leave it as it is by giving nothing. */
export const update = <A>(store: StoreName, key: string, f: (row: A) => A | undefined) => run<unknown>(store, "readwrite", (s) => { const r = s.get(key); r.onsuccess = () => { const next = r.result === undefined ? undefined : f(r.result as A); if (next !== undefined) s.put(next) }; return r }).pipe(Effect.map((was) => was !== undefined))
/** The rows of one project, by their number. */
const rows = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity])
export const past = <A>(id: string) => run<A[]>("past", "readonly", (s) => s.getAll(rows(id)))
export const putAll = (store: StoreName, values: ReadonlyArray<unknown>) => run<number>(store, "readwrite", (s) => { for (const v of values) s.put(v); return s.count() }).pipe(Effect.asVoid)
export const removePast = (id: string) => run("past", "readwrite", (s) => s.delete(rows(id))).pipe(Effect.asVoid)
export const remove = (store: StoreName, key: string) => run(store, "readwrite", (s) => s.delete(key)).pipe(Effect.asVoid)

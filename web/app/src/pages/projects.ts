// What can be done with a whole project: another name, a second one like it, how it was before, and all of it as one file.
import type { Effect } from "effect"
import { clock } from "../page/picture.ts"
import { type Problem, explain, size } from "../services/Problem.ts"
import type { Version } from "../services/Projects.ts"
import { type Choice, choices } from "./choices.ts"
import { button, el } from "./kit.ts"

export interface Doing {
  readonly run: <A>(e: Effect.Effect<A, Problem>) => Promise<A | undefined>
  /** Whether it went well. */
  readonly finished: (e: Effect.Effect<void, Problem>) => Promise<boolean>
  readonly rename: (id: string, name: string) => Effect.Effect<string, Problem>
  /** Nothing where only one video is open. */
  readonly duplicate: ((id: string, name: string) => Effect.Effect<string, Problem>) | undefined
  readonly versions: Effect.Effect<ReadonlyArray<Version>, Problem>; readonly keepVersion: (name: string) => Effect.Effect<void, Problem>; readonly restore: (v: Version) => Effect.Effect<void, Problem>
  readonly pack: (footage: boolean, write: (b: Uint8Array<ArrayBuffer>) => Promise<void>, on: (part: number) => void) => Effect.Effect<void, Problem>
  readonly say: (p: Problem) => void
  /** A project has another name, or there's one more. `id` is what it goes by now. */
  readonly changed: (id: string) => void
}
const place = (box: HTMLElement, at: HTMLElement) => { document.body.append(box); box.showPopover(); const r = at.getBoundingClientRect(), b = box.getBoundingClientRect(); box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - b.width - 8))}px`; box.style.top = `${r.bottom + 4 + b.height > innerHeight - 8 ? Math.max(8, r.top - b.height - 4) : r.bottom + 4}px` }
/** Asks for a name under a button. */
const askName = (at: HTMLElement, label: string, was: string, go: string, done: (name: string) => void) => {
  const i = el("input", "field"), box = el("form", "choices-at asks"), ok = button(go, () => {}, { kind: "secondary" }); i.value = was; i.ariaLabel = label; ok.type = "submit"; box.popover = "auto"; box.append(i, ok); i.onkeydown = (e) => { if (e.key !== "Escape") e.stopPropagation() }
  box.onsubmit = (e) => { e.preventDefault(); const n = i.value.trim(); box.hidePopover(); if (n) done(n) }; box.addEventListener("toggle", (e) => { if ((e as ToggleEvent).newState === "closed") box.remove() }); place(box, at); i.focus(); i.select()
}
const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), TODAY = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const when = (t: number) => new Date(t).toDateString() === new Date().toDateString() ? `Today, ${TODAY.format(t)}` : DAY.format(t)
const versions = async (at: HTMLElement, x: Doing) => {
  const all = await x.run(x.versions); if (!all) return; const r = at.getBoundingClientRect()
  choices(r.left, r.bottom + 4, [{ label: "Keep this version", icon: "add", run: () => askName(at, "Name of the version", "", "Keep", (n) => void x.run(x.keepVersion(n))) }, ...(all.length ? ["line" as const] : []), ...all.map((v): Choice => ({ label: v.name || when(v.at), keys: v.name ? when(v.at) : clock(v.seconds, false), run: () => void x.run(x.restore(v)) }))], "Versions")
}

type Picker = (o: object) => Promise<FileSystemFileHandle>
/** Where the file goes: to the place somebody chooses, or through the page's own storage to the downloads. */
const place_ = async (name: string) => {
  const pick = (window as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (pick) { const h = await pick({ suggestedName: name, types: [{ description: "Scar project", accept: { "application/octet-stream": [".scar"] } }] }).catch((e: Error) => { if (e.name === "AbortError") return undefined; throw e }); if (!h) return undefined; const w = await h.createWritable(); return { write: (b: Uint8Array<ArrayBuffer>) => w.write(b), done: () => w.close(), drop: () => w.abort().catch(() => {}) } }
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true }), h = await dir.getFileHandle(name, { create: true }), w = await h.createWritable()
  return { write: (b: Uint8Array<ArrayBuffer>) => w.write(b), drop: async () => { await w.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}) }, done: async () => { await w.close(); const a = document.createElement("a"), url = URL.createObjectURL(await h.getFile()); a.href = url; a.download = name; a.click(); setTimeout(() => { URL.revokeObjectURL(url); void dir.removeEntry(name).catch(() => {}) }, 60e3) } }
}
const save = async (at: HTMLElement, x: Doing, name: string, footage: boolean) => {
  const to = await place_(`${name.replace(/[\\/\x00-\x1f\x7f]/g, "-") || "video"}.scar`).catch((e: unknown) => { x.say(explain(e, "save the project")); return undefined }); if (!to) return
  const bar = el("i"), meter = el("div", "meter", bar), far = el("span", "num"), box = el("div", "choices-at asks going-on", el("div", "row", el("span", "", "Saving the project"), far), meter); let bytes = 0; meter.role = "progressbar"; box.popover = "manual"; place(box, at)
  const ok = await x.finished(x.pack(footage, async (b) => { bytes += b.length; await to.write(b) }, (part) => { bar.style.transform = `scaleX(${part.toFixed(4)})`; far.textContent = `${Math.floor(part * 100)}%` })).catch(() => false)
  await (ok ? to.done() : to.drop()); far.textContent = ok ? size(bytes) : ""; box.remove()
}
/** The list under a project's name. `open` is for the one that's being worked on. */
export const projectMenu = (at: HTMLElement, id: string, name: string, open: boolean, x: Doing) => {
  const r = at.getBoundingClientRect(), list: Array<Choice | "line"> = [{ label: "Rename", icon: "edit", run: () => askName(at, "Name", name, "Rename", async (n) => { const to = await x.run(x.rename(id, n)); if (to) x.changed(to) }) }]
  if (x.duplicate) { const twice = x.duplicate; list.push({ label: "Duplicate", icon: "add", run: async () => { if (await x.run(twice(id, `${name} copy`))) x.changed(id) } }) }
  if (open) list.push({ label: "Versions", icon: "undo", run: () => void versions(at, x) }, "line", { label: "Save as one file", icon: "bring", run: () => void save(at, x, name, true) }, { label: "Save without footage", run: () => void save(at, x, name, false) })
  choices(r.left, r.bottom + 4, list, name)
}

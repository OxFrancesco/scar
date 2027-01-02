// What can be done with a project and with the videos in it: other names, one more of them, how one was before, and both ways out. A whole project goes into one
// file with its clips, and a single video into the JSON that `scar` renders beside them.
import type { Effect } from "effect"
import { clock } from "../page/picture.ts"
import { type Problem, explain, size } from "../services/Problem.ts"
import type { Version } from "../services/Projects.ts"
import { type Choice, choices } from "./choices.ts"
import { button, el, icon } from "./kit.ts"

type Write = (b: Uint8Array<ArrayBuffer>) => Promise<void>
interface Take { readonly id: string; readonly name: string }
export interface Doing {
  readonly run: <A>(e: Effect.Effect<A, Problem>) => Promise<A | undefined>
  /** Whether it went well. */
  readonly finished: (e: Effect.Effect<void, Problem>) => Promise<boolean>
  readonly say: (p: Problem) => void
  /** A project or a video has another name, or there's one more. `id` is what it goes by now. */
  readonly changed: (id: string) => void
  /** Whether the project is a folder of this computer. */
  readonly here: boolean
  readonly videos: Effect.Effect<ReadonlyArray<Take>, Problem>
  readonly go: (id: string) => void
  /** Nothing where only one video is open. */
  readonly fresh: (() => void) | undefined; readonly duplicate: ((id: string, name: string) => Effect.Effect<string, Problem>) | undefined
  readonly remove: ((ids: ReadonlyArray<string>, name: string) => void) | undefined
  readonly rename: (id: string, name: string) => Effect.Effect<string, Problem>; readonly renameProject: ((group: string, name: string) => Effect.Effect<void, Problem>) | undefined
  readonly versions: Effect.Effect<ReadonlyArray<Version>, Problem>; readonly keepVersion: (name: string) => Effect.Effect<void, Problem>; readonly restore: (v: Version) => Effect.Effect<void, Problem>
  readonly pack: (group: string, footage: boolean, write: Write, on: (part: number) => void) => Effect.Effect<void, Problem>
  readonly sheet: (id: string) => Effect.Effect<{ readonly name: string; readonly text: string; readonly smalls: ReadonlyArray<readonly [string, Uint8Array]> }, Problem>
}
export interface On { readonly id: string; readonly video: string; readonly group: string; readonly project: string; /** It's being worked on. */ readonly open: boolean }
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
  choices(r.left, r.bottom + 4, [{ label: "Save version", icon: "add", run: () => askName(at, "Version name", "", "Save", (n) => void x.run(x.keepVersion(n))) }, ...(all.length ? ["line" as const] : []), ...all.map((v): Choice => ({ label: v.name || when(v.at), keys: v.name ? when(v.at) : clock(v.seconds, false), run: () => void x.run(x.restore(v)) }))], "Versions")
}

// ---- out of here
type Picker = (o: object) => Promise<FileSystemFileHandle>
/** Where a file goes: to the place somebody chooses, or through the page's own storage to the downloads. */
const place_ = async (name: string, what: string, type: string) => {
  const pick = (window as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (pick) { const h = await pick({ suggestedName: name, types: [{ description: what, accept: { [type]: [name.slice(name.lastIndexOf("."))] } }] }).catch((e: Error) => { if (e.name === "AbortError") return undefined; throw e }); if (!h) return undefined; const w = await h.createWritable(); return { name: h.name, write: (b: Uint8Array<ArrayBuffer>) => w.write(b), done: () => w.close(), drop: () => w.abort().catch(() => {}) } }
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true }), h = await dir.getFileHandle(name, { create: true }), w = await h.createWritable()
  return { name, write: (b: Uint8Array<ArrayBuffer>) => w.write(b), drop: async () => { await w.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}) }, done: async () => { await w.close(); const a = document.createElement("a"), url = URL.createObjectURL(await h.getFile()); a.href = url; a.download = name; a.click(); setTimeout(() => { URL.revokeObjectURL(url); void dir.removeEntry(name).catch(() => {}) }, 60e3) } }
}
const plain = (name: string) => name.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, "-").trim() || "video", quoted = (s: string) => /^[\w.-]+$/.test(s) ? s : `"${s.replace(/(["\\$`])/g, "\\$1")}"`
/** A command that somebody can take along. */
const command = (line: string) => {
  const b = button("Copy", () => void navigator.clipboard?.writeText(line).then(() => { b.replaceChildren(icon("done")); b.ariaLabel = "Copied"; setTimeout(() => { b.replaceChildren(icon("copy")); b.ariaLabel = "Copy" }, 1400) }).catch(() => {}), { icon: "copy", only: true }); return el("div", "line", el("code", "", line), b)
}
/** The dialog with both ways out. Afterwards it says how to go on with the file in a terminal. */
export const exporting = async (x: Doing, group: string, project: string, id: string) => {
  const takes = await x.run(x.videos); if (!takes) return
  const box = el("dialog", "out"), form = el("form", "out-in"), head = el("h2", "", "Export project"), body = el("div", "ways"), foot = el("div", "foot"), cancel = button("Cancel", () => box.close(), { kind: "secondary" }), go = button("Export", () => {}, { kind: "default" }); go.type = "submit"; box.ariaLabel = "Export project"
  let way: "project" | "timeline" = "project", of = takes.some((t) => t.id === id) ? id : takes[0]?.id ?? id, busy = false
  const way_ = (value: typeof way, label: string, words: string, ...more: HTMLElement[]) => { const i = el("input"), l = el("label", "way", i, el("span", "", el("b", "", label), el("small", "", words))), w = el("div", "", l, ...more); i.type = "radio"; i.name = "way"; i.value = value; i.checked = way === value; i.onchange = () => { way = value; show() }; return w }
  const clips = el("input"), withClips = el("label", "sub", clips, el("span", "", "Include clips")), which = el("select", "sub"); clips.type = "checkbox"; clips.checked = true; which.ariaLabel = "Video"; which.append(...takes.map((t) => { const o = el("option", "", t.name); o.value = t.id; return o })); which.value = of; which.onchange = () => { of = which.value }
  const show = () => { withClips.hidden = way !== "project"; which.hidden = way !== "timeline" || takes.length < 2 }
  body.append(way_("project", "Project file", x.here ? "This video and its clips in one .scar file." : "All videos and clips in one .scar file.", withClips), way_("timeline", "Timeline", "One video's edit as JSON for the Scar command line.", which)); foot.append(cancel, go); form.append(head, body, foot); box.append(form); show()
  /** What's there now, and how `scar` makes the same video from it. */
  const done = (title: string, words: string, lines: ReadonlyArray<string>) => { const close = button("Done", () => box.close(), { kind: "default" }); head.textContent = title; body.className = "told"; body.replaceChildren(el("p", "", words), ...lines.map(command)); foot.replaceChildren(close); close.focus() }
  const stop = (e: Event) => { if (busy) e.preventDefault() }
  form.onsubmit = async (e) => {
    e.preventDefault(); if (busy) return; const wrong = (e: unknown) => { box.close(); x.say(explain(e, "export the project")) }
    try {
      if (way === "timeline") {
        const s = await x.run(x.sheet(of)); if (!s) return box.close(); const text = new TextEncoder().encode(s.text), json = `${s.name}.json`
        // With transcripts or colour tables it takes more than one file, so they come as a zip.
        const { pack } = await import("../services/Bundle.ts"), to = await place_(s.smalls.length ? `${s.name}.zip` : json, s.smalls.length ? "Zip" : "Scar timeline", s.smalls.length ? "application/zip" : "application/json"); if (!to) return
        if (s.smalls.length) await pack([[json, text] as const, ...s.smalls].map(([name, b]) => { const body = new Blob([b as Uint8Array<ArrayBuffer>]); return { name, body, size: body.size } }), to.write, () => {}); else await to.write(text)
        await to.done(); return done(`${to.name} is ready`, s.smalls.length ? "Extract it into the folder with your clips. Run this to export the same video:" : "Put it in the folder with your clips. Run this to export the same video:", [`scar render ${quoted(s.smalls.length ? json : to.name)} ${quoted(`${s.name}.mp4`)}`])
      }
      const to = await place_(`${plain(project)}.scar`, "Scar project", "application/octet-stream"); if (!to) return
      const bar = el("i"), meter = el("div", "meter", bar), far = el("span", "num", "0%"), stopping = new AbortController(); let bytes = 0; meter.role = "progressbar"; busy = true; body.className = "told"; body.replaceChildren(el("div", "row", el("span", "", "Exporting"), far), meter); foot.hidden = true; void stopping
      const ok = await x.finished(x.pack(group, clips.checked, async (b) => { bytes += b.length; await to.write(b) }, (part) => { bar.style.transform = `scaleX(${part.toFixed(4)})`; far.textContent = `${Math.floor(part * 100)}%` })); busy = false; foot.hidden = false
      if (!ok) { await to.drop(); return box.close() } await to.done()
      const folder = to.name.replace(/\.scar$/i, ""); done(`${to.name} is ready`, `${size(bytes)}. Open it in Scar on any computer, or unpack it in a terminal:`, [`scar unpack ${quoted(to.name)}`, `scar edit ${quoted(folder)}`])
    } catch (e) { busy = false; wrong(e) }
  }
  box.oncancel = stop; box.onkeydown = (e) => e.stopPropagation(); box.onclick = (e) => { if (e.target === box && !busy) box.close() }; box.onclose = () => setTimeout(() => box.remove(), 200); document.body.append(box); box.showModal(); go.focus()
}

// ---- the lists
const videosOf = async (x: Doing, on: On): Promise<ReadonlyArray<Choice | "line">> => { const all = await x.run(x.videos) ?? []; return [...all.map((v): Choice => ({ label: v.name, ...(v.id === on.id ? { icon: "done" as const } : {}), run: () => { if (v.id !== on.id) x.go(v.id) } })), ...(x.fresh ? [{ label: "New video", icon: "add" as const, run: x.fresh }] : []), "line"] }
const ofVideo = (at: HTMLElement, on: On, name: string, x: Doing, last: boolean): ReadonlyArray<Choice | "line"> => [
  { label: x.renameProject ? "Rename video" : "Rename", icon: "edit", run: () => askName(at, "Video name", name, "Rename", async (n) => { const to = await x.run(x.rename(on.id, n)); if (to) x.changed(to) }) },
  ...(x.duplicate ? [{ label: "Duplicate video", icon: "copy" as const, run: async () => { const to = await x.run(x.duplicate!(on.id, `${name} copy`)); if (to) on.open ? x.go(to) : x.changed(on.id) } }] : []),
  ...(on.open ? [{ label: "Versions", icon: "undo" as const, run: () => void versions(at, x) }] : []),
  ...(x.remove && !last ? ["line" as const, { label: "Delete video", icon: "bin" as const, remove: true, run: () => x.remove!([on.id], name) }] : []),
]
/** The list under a video's name: the others of its project, and what can be done with this one. */
export const videoMenu = async (at: HTMLElement, v: { readonly id: string; readonly name: string } & Omit<On, "video">, x: Doing) => {
  const on = { ...v, video: v.name }, r = at.getBoundingClientRect(), all = v.open ? await videosOf(x, on) : []
  choices(r.left, r.bottom + 4, [...all, ...ofVideo(at, on, v.name, x, all.length < 4)], v.name)
}
/** The list under a project's name. On a small screen it has the videos too. */
export const projectMenu = async (at: HTMLElement, on: On & { readonly both: boolean }, x: Doing) => {
  const r = at.getBoundingClientRect(), videos = on.both ? await videosOf(x, on) : [], list: Array<Choice | "line"> = [...videos, ...(on.both ? [...ofVideo(at, on, on.video, x, true), "line" as const] : [])]
  if (x.renameProject) list.push({ label: "Rename project", icon: "edit", run: () => askName(at, "Project name", on.project, "Rename", async (n) => { await x.run(x.renameProject!(on.group, n)); x.changed(on.id) }) })
  list.push({ label: "Export project", icon: "bring", run: () => void exporting(x, on.group, on.project, on.id) })
  if (x.remove && !on.open) list.push("line", { label: "Delete project", icon: "bin", remove: true, run: async () => { const all = await x.run(x.videos); if (all) x.remove!(all.map((v) => v.id), on.project) } })
  choices(r.left, r.bottom + 4, list, on.project)
}

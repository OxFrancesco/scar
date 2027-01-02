// The media pool: all footage of the project in bins. A small picture runs under the pointer, a double click opens a file in the source viewer, and dragging takes
// it into the video.
import { empty } from "../../../ui/scenes.ts"
import { Effect } from "effect"
import { step } from "../../../../../core/core.ts"
import { loop, wake } from "../../../page/feel.ts"
import { type Brought, type Item, MASTER, about, binName, binsOf, call, dissolve, drop, itemsOf, make, nest, parentOf, pathOf, put, subOf, usedIn, usesOf } from "../../../services/Pool.ts"
import { inFolder, isMedia } from "../../../services/Footage.ts"
import { codecName, size as bytesOf } from "../../../services/Problem.ts"
import { clock } from "../../../page/picture.ts"
import { DOTS } from "../../../page/tracks.ts"
import { type Choice, choices, under } from "../../choices.ts"
import { command, written } from "../../commands.ts"
import { button, el, icon } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { carry, draggable } from "../drag.ts"
import { change, onStock, openSource, stock, thumb, use } from "../stock.ts"
import { editSub } from "../subclip.ts"

type Sort = "added" | "name" | "length" | "size" | "kind"
const SORTS: ReadonlyArray<readonly [Sort, string]> = [["added", "Added"], ["name", "Name"], ["length", "Duration"], ["size", "File size"], ["kind", "Type"]], NAMES = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
/** How the pool was left, for the next time this tab opens. */
const left = { bin: MASTER, sort: "added" as Sort, rows: false }
try { Object.assign(left, JSON.parse(localStorage.getItem("scar-pool") ?? "{}"), { bin: MASTER }) } catch { /* it starts as it is */ }
const keep = () => { try { localStorage.setItem("scar-pool", JSON.stringify({ sort: left.sort, rows: left.rows })) } catch { /* only for this time then */ } }
const says = (f: { width?: number | undefined; height?: number | undefined; fps?: number | undefined }) => [f.width && f.height ? `${f.width} × ${f.height}` : "", f.fps ? `${+f.fps.toFixed(2)} fps` : ""].filter(Boolean).join(", ")

export const media: Fill = (room, node) => {
  const d = room.desk, doc = () => d.view.doc, bins = () => binsOf(doc()), save = (next: ReturnType<typeof bins>, together?: string) => d.edit([step.set("bins", next)], together ? { together } : {})
  const search = el("input", "field"), grid = el("div", "pool"), path = el("nav", "path"), about_ = el("div", "about"), tiles = new Map<string, Tile>(); let query = "", anchor = "", naming = "", key = ""
  interface Tile { readonly el: HTMLElement; readonly cv: HTMLCanvasElement; readonly at: HTMLElement; readonly name: HTMLElement; readonly more: HTMLElement; readonly part: HTMLElement; readonly flags: HTMLElement; drawn: boolean; near: boolean; over: number | undefined }
  search.type = "search"; search.placeholder = "Search"; search.ariaLabel = "Search media pool"; search.oninput = () => { query = search.value.trim().toLowerCase(); draw() }; search.onkeydown = (e) => { if (e.key === "Escape" && search.value) { e.stopPropagation(); search.value = query = ""; draw() } }
  grid.role = "listbox"; grid.ariaLabel = "Media"; grid.ariaMultiSelectable = "true"; grid.tabIndex = 0
  const here = () => bins().some((b) => b.id === left.bin) ? left.bin : MASTER
  const view = button("Grid or list view", () => { left.rows = !left.rows; keep(); draw(true) }, { icon: "rows", only: true }), order = button("Sort", () => under(order, SORTS.map(([id, label]) => ({ label, ...(left.sort === id ? { icon: "done" as const } : {}), run: () => { left.sort = id; keep(); draw() } }))), { icon: "sort", only: true })
  const fresh = () => { const m = make(bins(), "New bin", here()); if (save(m.bins)) { naming = m.id; draw(true) } }, bin = button(`New bin  ${written("media.bin")}`, fresh, { icon: "bin_new", only: true })
  const bring = button("Import", () => under(bring, [{ label: "Files", icon: "video", keys: written("media.import"), run: () => room.pool.choose(here()) }, { label: "Folder", icon: "folder", run: () => room.pool.choose(here(), true) }]), { icon: "bring", kind: "secondary" })
  node.classList.add("media"); node.dataset.drops = "media"; node.append(el("div", "pool-top", el("div", "", bring, el("i"), bin, order, view), search), path, grid, about_)

  // ---- what's in it
  const shown = (): ReadonlyArray<Item> => {
    const at = here(), files = itemsOf(doc()), words = query.split(/\s+/).filter(Boolean), facts = (i: Item) => room.pool.known(i.src)
    const some = words.length ? files.filter((i) => { const f = facts(i)?.facts, text = `${i.name} ${i.src} ${(i.flags ?? []).map((c) => `${c} flag`).join(" ")} ${f?.kind ?? ""} ${f?.codec ? codecName(f.codec) : ""}`.toLowerCase(); return words.every((w) => text.includes(w)) }) : files.filter((i) => i.bin === at || at === MASTER && !bins().some((b) => b.id === i.bin))
    const by: Record<Sort, (a: Item, b: Item) => number> = { added: () => 0, name: (a, b) => NAMES.compare(a.name, b.name), length: (a, b) => (facts(a)?.facts.seconds ?? 0) - (facts(b)?.facts.seconds ?? 0), size: (a, b) => (facts(a)?.ref.size ?? 0) - (facts(b)?.ref.size ?? 0), kind: (a, b) => NAMES.compare(`${facts(a)?.facts.kind} ${a.name}`, `${facts(b)?.facts.kind} ${b.name}`) }
    return left.sort === "added" ? some : [...some].sort(by[left.sort])
  }
  const chosen = () => stock(d).chosen, choose = (all: ReadonlyArray<string>) => { const order = shown().map((i) => i.src); change(d, { chosen: order.filter((s) => all.includes(s)), from: "pool" }) }
  const pick = (src: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const order = shown().map((i) => i.src), was = chosen()
    if (e.shiftKey && anchor) { const [a, b] = [order.indexOf(anchor), order.indexOf(src)].sort((x, y) => x - y) as [number, number]; choose(order.slice(Math.max(0, a), b + 1)) } else if (e.metaKey || e.ctrlKey) { choose(was.includes(src) ? was.filter((s) => s !== src) : [...was, src]); anchor = src } else { choose([src]); anchor = src }
  }
  const remove = (srcs: ReadonlyArray<string>) => {
    const used = usedIn(doc()), busy = srcs.filter((s) => used.has(s)); if (busy.length) return room.say(busy.length === 1 ? `${itemsOf(doc()).find((i) => i.src === busy[0])!.name} is in the video` : `${busy.length} of these are in the video`, "Remove it from the timeline before removing it from the media pool.")
    if (srcs.includes(stock(d).open ?? "")) change(d, { open: undefined, source: false }); change(d, { chosen: chosen().filter((s) => !srcs.includes(s)) }); save(drop(bins(), srcs))
  }
  /** Writes a name in its own place. Escape leaves it as it was. */
  const rename = (at: HTMLElement, was: string, done: (name: string) => void) => { const i = el("input", "rename"); i.value = was; i.ariaLabel = "Name"; let over = false; const end = (ok: boolean) => { if (over) return; over = true; const v = i.value.trim(); i.replaceWith(at); if (ok && v && v !== was) done(v); grid.focus({ preventScroll: true }) }; i.onblur = () => end(true); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") end(true); else if (e.key === "Escape") end(false) }; i.onpointerdown = (e) => e.stopPropagation(); i.ondblclick = (e) => e.stopPropagation(); at.replaceWith(i); i.focus(); i.select() }
  const nameFile = (i: Item) => { const t = tiles.get(i.src); if (t) rename(t.name, i.name, (n) => save(about(bins(), i.src, { name: n }))) }
  const flag = (srcs: ReadonlyArray<string>) => d.cutter.flag(srcs.map((s) => subOf(doc(), s)?.of ?? s))
  const move = (srcs: ReadonlyArray<string>, to: string) => save(put(bins(), srcs, to))
  const menuFor = (i: Item, x: number, y: number) => {
    if (!chosen().includes(i.src)) { choose([i.src]); anchor = i.src } const all = chosen(), state = room.pool.state(i.src), at = here(), to = bins().filter((b) => b.id !== i.bin)
    const list: Array<Choice | "line"> = [{ label: "Open", run: () => openSource(d, i.src), off: state !== "here" }, { label: "Append at end", icon: "append", keys: written("edit.append"), run: () => use(room, "append", all) }, "line", { label: "Rename", icon: "edit", run: () => nameFile(i) }, ...(i.sub ? [{ label: "Edit subclip", run: () => editSub(room, i.src) }] : []), { label: "Flag", keys: written("flag"), run: () => void flag(all) }]
    if (to.length) list.push({ label: "Move to bin", icon: "folder", run: () => choices(x, y, to.map((b) => ({ label: pathOf(bins(), b.id).map(binName).join(" / "), run: () => move(all, b.id) }))) })
    if (state === "gone" || state === "asks") list.push({ label: "Relink file", icon: "search", run: () => room.pool.find(i.src) })
    void at; list.push("line", { label: "Remove", icon: "bin", remove: true, run: () => remove(all) }); choices(x, y, list, i.name)
  }

  // ---- drawing it
  const eye = new IntersectionObserver((all) => { for (const x of all) { const t = tiles.get((x.target as HTMLElement).dataset.src!); if (t) { t.near = x.isIntersecting; t.drawn = false } } wake() }, { root: null, rootMargin: "200px" })
  const tile = (i: Item): Tile => {
    const cv = el("canvas"), at = el("i", "at"), name = el("span", "name"), more = el("span", "num"), part = el("i", "marked"), flags = el("span", "flags"), pic = el("div", "pic", cv, part, flags, at), box = el("div", "item", pic, name, more), t: Tile = { el: box, cv, at, name, more, part, flags, drawn: false, near: false, over: undefined }
    box.role = "option"; box.dataset.src = i.src; eye.observe(box); const now = () => itemsOf(doc()).find((x) => x.src === i.src) ?? i
    pic.onpointermove = (e) => { const r = pic.getBoundingClientRect(), f = room.pool.known(i.src)?.facts; if (f?.kind === "picture" || !f?.seconds || e.buttons) return; t.over = Math.min(Math.max(0, (e.clientX - r.left) / r.width), 0.999) * f.seconds; at.style.transform = `translateX(${e.clientX - r.left}px)`; at.style.opacity = "1"; if (f.kind === "video") exact(i.src, t.over); t.drawn = false; wake() }
    pic.onpointerleave = () => { t.over = undefined; t.drawn = false; at.style.opacity = "0"; forget(); wake() }
    let again = false; box.onpointerdown = (e) => { if (e.button) return; again = chosen().length === 1 && chosen()[0] === i.src; if (!chosen().includes(i.src) || e.shiftKey || e.metaKey || e.ctrlKey) pick(i.src, e) }
    box.onclick = (e) => { if (!e.shiftKey && !e.metaKey && !e.ctrlKey && chosen().length > 1) pick(i.src, e); if (again && e.target === name && e.detail === 1) { clearTimeout(slow); slow = window.setTimeout(() => nameFile(now()), 420) } }
    box.ondblclick = () => { clearTimeout(slow); const s = room.pool.state(i.src); if (s === "here") openSource(d, i.src); else if (s === "gone" || s === "asks") room.pool.find(i.src) }
    box.oncontextmenu = (e) => { e.preventDefault(); menuFor(now(), e.clientX, e.clientY) }
    draggable(box, (e) => { clearTimeout(slow); const s = chosen(); if (room.pool.state(i.src) !== "gone") carry(room, e, s, cv, (id) => move(s, id)) }); return t
  }
  let slow = 0
  /** The picture that's exactly under the pointer. The newest question wins. */
  let sharp: { src: string; t: number; b: ImageBitmap } | undefined, asking = false, next: { src: string; t: number } | undefined
  const forget = () => { sharp?.b.close(); sharp = undefined; next = undefined }
  const exact = (src: string, t: number) => { next = { src, t }; if (asking) return; asking = true; const go = (): void => { const n = next; next = undefined; if (!n) { asking = false; return } const s = subOf(doc(), n.src); void Effect.runPromise(room.pictures.ask("sides", { a: { file: s?.of ?? n.src, t: n.t + (s?.start ?? 0) }, b: null, width: 320 })).then((x) => { if (!x?.a) return; const o = tiles.get(n.src); if (o?.over === undefined) return x.a.close(); sharp?.b.close(); sharp = { ...n, b: x.a }; o.drawn = false; wake() }, () => {}).finally(go) }; go() }
  const off = loop(() => {
    for (const [src, t] of tiles) { if (t.drawn || !t.near) continue; const f = room.pool.known(src)?.facts, i = t.over ?? itemsOf(doc()).find((i) => i.src === src)?.in ?? (f?.seconds ?? 0) / 10; t.drawn = thumb(room, t.cv, src, i, true, t.over !== undefined && sharp?.src === src ? sharp.b : null) } return false
  })
  const tell = (i: Item, t: Tile) => {
    const k = room.pool.known(i.src), f = k?.facts, s = room.pool.state(i.src), long = f?.kind !== "picture" && f?.seconds ? f.seconds : 0
    if (t.name.textContent !== i.name) t.name.textContent = i.name; t.name.title = i.name; t.more.textContent = s === "gone" ? "Missing" : s === "asks" ? "Needs permission" : s === "making" ? "Making proxy" : s === "broken" ? "Unsupported" : long ? clock(long, false) : ""
    t.el.classList.toggle("lost-one", s !== "here"); const on = chosen().includes(i.src); t.el.ariaSelected = String(on); const a = i.in ?? 0, b = i.out ?? long
    const colours = i.flags ?? []; if (t.flags.dataset.of !== colours.join()) { t.flags.dataset.of = colours.join(); t.flags.title = colours.join(", "); t.flags.replaceChildren(...colours.map((c) => { const f = el("i"); f.style.background = DOTS[c] ?? DOTS.blue!; return f })) }
    t.part.style.display = long && (i.in !== undefined || i.out !== undefined) ? "block" : "none"; if (long) Object.assign(t.part.style, { left: `${100 * a / long}%`, width: `${100 * Math.max(0, b - a) / long}%` })
  }
  const folderOf = (id: string, name: string) => {
    const label = el("span", "name", name), b = el("div", "item bin-item", el("div", "pic", icon("folder")), label, el("span", "num")); b.dataset.bin = id; b.role = "option"; b.tabIndex = -1; b.ondblclick = () => go(id)
    const other = () => rename(label, name, (n) => save(call(bins(), id, n)))
    b.oncontextmenu = (e) => { e.preventDefault(); choices(e.clientX, e.clientY, [{ label: "Open", run: () => go(id) }, { label: "Rename", icon: "edit", run: other }, "line", { label: "Remove", icon: "bin", remove: true, run: () => save(dissolve(bins(), id)) }], name) }
    draggable(b, (e) => { const cv = el("canvas"); cv.width = 1; carry(room, e, [], cv, (to) => save(nest(bins(), id, to))) })
    if (naming === id) { naming = ""; queueMicrotask(other) } return b
  }
  const go = (id: string) => { left.bin = id; query = search.value = ""; draw(true); grid.scrollTop = 0; grid.focus({ preventScroll: true }) }
  const draw = (all = false) => {
    const at = here(), files = shown(), inner = query ? [] : bins().filter((b) => b.id !== MASTER && parentOf(bins(), b.id) === at), trail = query ? [] : pathOf(bins(), at)
    const k = JSON.stringify([at, left.rows, query, files.map((i) => i.src), inner, trail.map((b) => [b.id, b.name])])
    if (k !== key || all) {
      key = k; grid.classList.toggle("as-rows", left.rows); view.replaceChildren(icon(left.rows ? "grid" : "rows"))
      path.replaceChildren(...(trail.length > 1 ? trail.flatMap((b, i) => { const x = el("button", "", binName(b)); x.type = "button"; x.dataset.bin = b.id; x.onclick = () => go(b.id); if (i === trail.length - 1) x.ariaCurrent = "true"; return i ? [el("span", "", "/"), x] : [x] }) : []))
      const want = new Set(files.map((i) => i.src)); for (const [s, t] of tiles) if (!want.has(s)) { eye.unobserve(t.el); t.el.remove(); tiles.delete(s) }
      grid.replaceChildren(...inner.sort((a, b) => NAMES.compare(binName(a), binName(b))).map((b) => folderOf(b.id, binName(b))), ...files.map((i) => { let t = tiles.get(i.src); if (!t) tiles.set(i.src, t = tile(i)); t.drawn = false; return t.el }), ...(!files.length && !inner.length ? [query ? empty("search", "No clips match.") : at === MASTER ? el("p", "nothing", "Imported clips appear here.") : empty("clips", "Drop clips into this bin.")] : []))
    }
    for (const i of files) { const t = tiles.get(i.src)!; tell(i, t); if (!t.drawn) wake() } detail()
  }
  /** What the chosen file is, and where the video has it. */
  const detail = () => {
    const [src] = chosen(), i = chosen().length === 1 ? itemsOf(doc()).find((x) => x.src === src) : undefined, k = i && room.pool.known(i.src); about_.hidden = !k; if (!i || !k) return about_.replaceChildren()
    const f = k.facts, s = room.pool.state(i.src), uses = usesOf(d.view, i.src), sound = f.sound && [codecName(f.sound.codec ?? ""), f.sound.rate ? `${+(f.sound.rate / 1000).toFixed(1)} kHz` : "", f.sound.channels === 1 ? "mono" : f.sound.channels === 2 ? "stereo" : f.sound.channels ? `${f.sound.channels} channels` : ""].filter(Boolean).join(", ")
    const row = (a: string, b: string | false | undefined | null): HTMLElement | null => b ? el("div", "", el("span", "", a), el("span", "num", b)) : null, own = (i.sub?.of ?? i.src).replace(/^.*[\\/]/, "")
    const all: ReadonlyArray<HTMLElement | null | undefined | false | ""> = [
      own !== i.name && row("File", own), f.kind !== "sound" && row("Resolution", says(f)), f.kind !== "sound" && f.codec && row("Codec", `${codecName(f.codec)}${f.hdr ? ", HDR" : ""}`), row("Audio", sound), row("Size", k.ref.size > 0 && bytesOf(k.ref.size)),
      uses.length > 0 && el("div", "", el("span", "", "Uses"), el("span", "uses", ...uses.slice(0, 12).map((t) => { const b = el("button", "num", clock(t)); b.type = "button"; b.onclick = () => { change(d, { source: false }); d.seek(t) }; return b }))),
      s === "making" && el("p", "", "Generating a proxy because this browser cannot play the original."), s === "broken" && el("p", "", "Unsupported format and proxy generation failed. Convert to H.264 and re-import."),
      (s === "gone" || s === "asks") && button(s === "asks" ? "Allow access" : "Relink file", () => room.pool.find(i.src), { kind: "secondary" }),
    ]
    about_.replaceChildren(...all.filter((x) => !!x))
  }

  // ---- keys, while the pool has them
  const mine = () => node.contains(document.activeElement) && document.activeElement !== search
  grid.onkeydown = (e) => {
    const order = shown().map((i) => i.src), at = order.indexOf(chosen().at(-1) ?? ""), across = left.rows ? 1 : 2, by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key]
    if (e.target !== grid || e.metaKey || e.ctrlKey || e.altKey) return
    if (by && order.length) { e.preventDefault(); e.stopPropagation(); const n = order[Math.min(Math.max(0, at < 0 ? 0 : at + by), order.length - 1)]!; pick(n, e); tiles.get(n)?.el.scrollIntoView({ block: "nearest" }) } else if (e.key === "Enter" && at >= 0) { e.preventDefault(); openSource(d, order[at]!) }
  }
  // Arrows belong to the pool while it has the focus, and the studio's own keys would take them first.
  const first = (e: KeyboardEvent) => { if (e.target === grid && /^Arrow|^Enter$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { grid.onkeydown!(e); e.stopImmediatePropagation() } }
  addEventListener("keydown", first, true)
  grid.onpointerdown = (e) => { if (e.target === grid) choose([]); if (!(e.target as Element).closest("input")) queueMicrotask(() => grid.focus({ preventScroll: true })) }
  const erase = () => { if (!mine() || !chosen().length) return false; remove(chosen()); return true }
  const offs = [
    command("media.import", () => room.pool.choose(here())), command("media.bin", fresh), command("select.all", () => { if (!mine()) return false; choose(shown().map((i) => i.src)); return true }), command("flag", () => mine() && chosen().length > 0 && flag(chosen())), command("delete", erase), command("delete.ripple", erase),
    d.on((k) => { if (k === "edit" || k === "open" || k === "files") { if (k === "files") for (const t of tiles.values()) t.drawn = false; draw() } }), onStock(d, () => { for (const i of shown()) { const t = tiles.get(i.src); if (t) tell(i, t) } detail() }),
  ]

  // ---- files and folders let go over it
  node.ondragover = (e) => { if (![...e.dataTransfer?.types ?? []].includes("Files")) return; e.preventDefault(); node.classList.add("into") }
  node.ondragleave = (e) => { if (!node.contains(e.relatedTarget as Node | null)) node.classList.remove("into") }
  node.ondrop = async (e) => {
    if (![...e.dataTransfer?.types ?? []].includes("Files")) return; e.preventDefault(); node.classList.remove("into"); const to = (e.target as Element).closest<HTMLElement>("[data-bin]")?.dataset.bin ?? here()
    type Item = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }
    // The browser forgets what was dropped at the first wait, so everything is asked for at once.
    const all = [...e.dataTransfer?.items ?? []].filter((i) => i.kind === "file").map((i: Item) => ({ file: i.getAsFile(), entry: i.webkitGetAsEntry?.() ?? null, handle: i.getAsFileSystemHandle?.().catch(() => null) })), files: Brought[] = []
    for (const x of all) {
      const h = await x.handle
      if (h?.kind === "directory") for (const chosen of await inFolder(h as FileSystemDirectoryHandle)) files.push({ chosen, folders: "file" in chosen ? chosen.folders ?? [] : [] })
      else if (!h && x.entry?.isDirectory) for (const f of await inside(x.entry as FileSystemDirectoryEntry)) files.push(f)
      else if (x.file) files.push({ chosen: { file: x.file, ...(h ? { handle: h as FileSystemFileHandle } : {}) } })
    }
    if (files.length) room.pool.bring(files, to); else room.say("No media found", "Drop video, image, or audio files, or a folder containing them.")
  }
  draw(true); return () => { off(); removeEventListener("keydown", first, true); for (const o of offs) o(); eye.disconnect(); forget(); clearTimeout(slow); node.classList.remove("media", "into"); delete node.dataset.drops; node.ondragover = node.ondragleave = node.ondrop = null }
}
/** The footage of a dropped folder in browsers that give no handles. */
const inside = async (dir: FileSystemDirectoryEntry, folders: ReadonlyArray<string> = [dir.name]): Promise<ReadonlyArray<Brought>> => {
  const r = dir.createReader(), all: Brought[] = []
  for (;;) { const some = await new Promise<FileSystemEntry[]>((done, failed) => r.readEntries(done, failed)); if (!some.length) return all; for (const x of some) { if (x.isDirectory) all.push(...await inside(x as FileSystemDirectoryEntry, [...folders, x.name])); else if (isMedia(x.name)) all.push({ chosen: { file: await new Promise<File>((done, failed) => (x as FileSystemFileEntry).file(done, failed)) }, folders }) } }
}

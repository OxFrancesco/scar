// Stills to compare with and to take a grade from, and looks: Scar's own and the .cube files of this video. Stills stay in this browser, with the video.
import { Effect } from "effect"
import { button, el, nothing } from "../kit.ts"
import { written } from "../commands.ts"
import type { Grader, Node } from "./grader.ts"
import { lutName } from "./nodes.ts"

export interface Still { readonly key: string; readonly project: string; readonly made: number; readonly picture: Blob; readonly grade: { readonly nodes?: ReadonlyArray<Node> } }
let opened: Promise<IDBDatabase> | undefined
const base = () => opened ??= new Promise((done, failed) => { const r = indexedDB.open("scar-stills", 1); r.onupgradeneeded = () => { r.result.createObjectStore("stills", { keyPath: "key" }).createIndex("project", "project") }; r.onsuccess = () => done(r.result); r.onerror = () => { opened = undefined; failed(r.error) } })
const ask = async <A>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<A>) => { const db = await base(); return new Promise<A>((done, failed) => { const r = f(db.transaction("stills", mode).objectStore("stills")); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error) }) }

/** The stills of the open video, and the one that's compared with the picture. */
export class Gallery {
  all: Still[] = []; chosen = -1; /** Where the line stands, 0 to 1 across, or nothing when it's put away. */ wipe: number | null = null; turned = false
  readonly pictures = new Map<string, ImageBitmap>(); private readonly project: string; private readonly ears = new Set<() => void>()
  constructor(private readonly g: Grader) { this.project = g.room.order(1)?.projectId ?? ""; void ask("readonly", (s) => s.index("project").getAll(this.project)).then((all) => { this.all = (all as Still[]).sort((a, b) => a.made - b.made); this.tell() }, () => {}) }
  on(f: () => void) { this.ears.add(f); f(); return () => void this.ears.delete(f) }
  tell() { for (const f of [...this.ears]) f() }
  async keep() {
    const d = this.g.desk, b = await Effect.runPromise(this.g.room.pictures.ask("still", { t: d.time, width: 1920 })).catch(() => null); if (!b) return
    const c = new OffscreenCanvas(b.width, b.height); c.getContext("2d")!.drawImage(b, 0, 0); const s: Still = { key: crypto.randomUUID(), project: this.project, made: Date.now(), picture: await c.convertToBlob({ type: "image/webp", quality: 0.95 }), grade: this.g.gradeOf(this.g.target) }
    this.pictures.set(s.key, b); this.all.push(s); this.chosen = this.all.length - 1; this.tell(); await ask("readwrite", (x) => x.put(s)).catch(() => this.g.room.say("The still can't be kept", "It's here until you close this page. This browser has no room for it, or doesn't let pages keep anything."))
  }
  async open(i: number) { const s = this.all[i]; if (!s) return; this.chosen = i; if (!this.pictures.has(s.key)) this.pictures.set(s.key, await createImageBitmap(s.picture)); this.tell() }
  async compare() { if (this.wipe !== null) { this.wipe = null; return this.tell() } if (!this.all.length) return; if (this.chosen < 0) this.chosen = this.all.length - 1; await this.open(this.chosen); this.wipe = 0.5; this.tell() }
  async next(by: number) { if (this.all.length) await this.open((Math.max(0, this.chosen) + by + this.all.length) % this.all.length) }
  remove(i: number) { const s = this.all[i]; if (!s) return; this.all.splice(i, 1); this.pictures.get(s.key)?.close(); this.pictures.delete(s.key); this.chosen = Math.min(i, this.all.length - 1); if (!this.all.length) this.wipe = null; void ask("readwrite", (x) => x.delete(s.key)).catch(() => {}); if (this.wipe !== null) void this.open(this.chosen); else this.tell() }
  get picture() { const s = this.all[this.chosen]; return s && this.pictures.get(s.key) }
}

export const stills = (g: Grader, gallery: Gallery, node: HTMLElement) => {
  const grid = el("div", "tiles"), none = nothing("Keep a still of the picture to compare others with it, or to use its grade again."), keep = button("Keep a Still", () => void gallery.keep(), { icon: "still", kind: "secondary" }); keep.title = `Keep a Still  ${written("grade.still")}`
  const compare = button("Compare", () => void gallery.compare(), { icon: "wipe" }), use = button("Use Grade", () => { const s = gallery.all[gallery.chosen], t = g.target; if (s && t) g.give(g.chosen.size ? g.items.filter((x) => g.chosen.has(x.id)) : [t], s.grade) }), drop = button("Delete Still", () => gallery.remove(gallery.chosen), { icon: "bin", only: true }), acts = el("div", "bar-row", el("div", "pair", compare, use), drop); compare.title = `Compare  ${written("grade.wipe")}`
  node.append(el("div", "bar-row", keep), none, grid, acts); const urls = new Map<string, string>()
  const off = gallery.on(() => {
    none.hidden = gallery.all.length > 0; acts.hidden = gallery.chosen < 0 || !gallery.all.length; compare.ariaPressed = String(gallery.wipe !== null)
    grid.replaceChildren(...gallery.all.map((s, i) => { let u = urls.get(s.key); if (!u) urls.set(s.key, u = URL.createObjectURL(s.picture)); const img = el("img"), b = el("button", "tile", img); img.src = u; img.alt = ""; b.type = "button"; b.ariaLabel = `Still ${i + 1}`; b.ariaPressed = String(i === gallery.chosen); b.onclick = () => void gallery.open(i); b.ondblclick = () => { if (gallery.wipe === null) void gallery.compare() }; return b }))
  })
  return () => { off(); for (const u of urls.values()) URL.revokeObjectURL(u) }
}

const LOOKS = ["warm-film", "cold-night", "bleach", "faded-print", "teal-and-orange", "soft-pastel", "hard-mono", "old-sepia", "golden-hour", "moonlight", "cross-processed", "neon"], added = new Set<string>()
/** Every look on the picture that's shown now. Pictures come one after another, while nothing else happens. */
export const looks = (g: Grader, node: HTMLElement) => {
  const grid = el("div", "tiles"), more = button("Add a .cube File", () => void g.room.table().then((n) => { if (!n) return; added.add(n); g.change((x) => ({ ...x, lut: n })); fill() }), { icon: "add", kind: "secondary" }); node.append(el("div", "bar-row", more), grid)
  const names = () => { const own = new Set(added); for (const t of g.items) for (const n of g.nodesOf(t)) if (n.lut && !LOOKS.includes(n.lut)) own.add(n.lut); return [...own, ...LOOKS] }
  const tiles = new Map<string, { el: HTMLButtonElement; sheet: HTMLCanvasElement }>(); let turn = 0, timer = 0, was = "", gone = false
  const fill = () => {
    for (const n of names()) if (!tiles.has(n)) { const sheet = el("canvas"), b = el("button", "tile", sheet, el("span", "", lutName(n))); sheet.width = 240; sheet.height = 135; b.type = "button"; b.onclick = () => g.change((x) => { const { lut, ...rest } = x; return lut === n ? rest : { ...rest, lut: n } }); tiles.set(n, { el: b, sheet }) }
    const order = names().map((n) => tiles.get(n)!.el); if (order.length !== grid.childElementCount) grid.replaceChildren(...order); for (const [n, t] of tiles) t.el.ariaPressed = String(g.node.lut === n)
  }
  const draw = async () => {
    const mine = ++turn, t = g.target; if (!t || g.desk.player.on) return; const doc = JSON.parse(g.desk.core.text()) as { clips: Array<Record<string, unknown>>; layers?: Array<Record<string, unknown>> }, at = g.index, list = t.clip ? doc.clips : doc.layers!, i = t.clip?.index ?? t.layer!.index
    for (const [n, x] of tiles) {
      const nodes = g.nodes.map((q, k) => k === at ? { ...q, lut: n } : q); list[i] = { ...list[i], grade: { nodes } }
      const b = await Effect.runPromise(g.room.pictures.ask("still", { t: g.desk.time, width: 240, quick: true, with: JSON.stringify(doc) })).catch(() => null); if (mine !== turn || gone) { b?.close(); return } if (!b) return
      x.sheet.height = Math.round(240 * b.height / b.width); x.sheet.getContext("2d")!.drawImage(b, 0, 0, x.sheet.width, x.sheet.height); b.close()
    }
  }
  const off = g.on(() => { fill(); const { lut: _, ...rest } = g.node, now = `${g.target?.who} ${g.index} ${g.desk.time} ${tiles.size} ${JSON.stringify([rest, g.nodes.length])}`; if (now === was || g.desk.busy) return; was = now; turn++; clearTimeout(timer); timer = window.setTimeout(() => void draw(), 350) })
  return () => { gone = true; turn++; clearTimeout(timer); off() }
}

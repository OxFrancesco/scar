// Every clip with its grade in small, as they follow each other. A press goes to one, Ctrl or Shift chooses several, and a middle click takes a clip's grade.
import { Effect } from "effect"
import { el } from "../kit.ts"
import type { Grader, Target } from "./grader.ts"

export const strip = (g: Grader, node: HTMLElement) => {
  const row = el("div", "strip"); node.append(row); row.role = "listbox"; row.ariaLabel = "Clips"; row.ariaMultiSelectable = "true"
  const tiles = new Map<string, { el: HTMLButtonElement; sheet: HTMLCanvasElement; key: string }>(); let busy = false, gone = false, timer = 0, was: number | undefined
  const keyOf = (t: Target) => JSON.stringify({ ...t.json, id: 0 })
  const go = (t: Target, e: MouseEvent) => {
    const all = g.items, last = all.findIndex((x) => x.who === g.target?.who)
    if (e.ctrlKey || e.metaKey) { if (!g.chosen.size && g.target) g.chosen.add(g.target.id); if (!g.chosen.delete(t.id)) g.chosen.add(t.id); if (g.chosen.size < 2) g.chosen.clear(); return g.tell() }
    if (e.shiftKey && last >= 0) { const at = all.findIndex((x) => x.who === t.who); g.chosen.clear(); for (const x of all.slice(Math.min(last, at), Math.max(last, at) + 1)) g.chosen.add(x.id); return g.tell() }
    g.chosen.clear(); g.desk.select(t.layer ? { kind: "layer", id: t.id } : { kind: "clip", id: t.id }); if (g.desk.time < t.start || g.desk.time >= t.end - 1e-3) g.desk.seek(t.start + Math.min(0.02, (t.end - t.start) / 2)); g.tell()
  }
  /** One small picture after another, and only while nothing is held or plays. */
  const draw = async () => {
    if (busy) return; busy = true
    try { while (!gone && !g.desk.busy && !g.desk.player.on) {
      const t = g.items.find((x) => { const s = tiles.get(x.id); return s && s.key !== keyOf(x) }); if (!t) break; const s = tiles.get(t.id)!, key = keyOf(t)
      const b = await Effect.runPromise(g.room.pictures.ask("still", { t: t.start + (t.end - t.start) * 0.4, width: t.layer ? 640 : 160, quick: true })).catch(() => null); if (gone) { b?.close(); return } if (!b) break
      s.key = key; const a = g.desk.core.answer!, at = Math.min(a.frames - 1, Math.floor((t.start + (t.end - t.start) * 0.4) * a.fps)), box = t.layer && g.desk.core.boxes(at).find((x) => x.layer === t.layer!.index), n = b.width / a.width, from = box ? [box.x * n, box.y * n, box.w * n, box.h * n] as const : [0, 0, b.width, b.height] as const
      // A layer fills its tile, whatever lies around it on the frame.
      const w = s.sheet.width, h = s.sheet.height, k = Math.min(w / from[2], h / from[3]), c = s.sheet.getContext("2d")!; c.clearRect(0, 0, w, h); c.drawImage(b, ...from, (w - from[2] * k) / 2, (h - from[3] * k) / 2, from[2] * k, from[3] * k); b.close()
    } } finally { busy = false }
  }
  const show = () => {
    // While a wheel is held nothing here changes, and looking where the tiles are would cost time.
    if (g.desk.busy && row.childElementCount) return
    const all = g.items, now = g.target?.who, names = new Set(all.map((t) => t.id)); for (const k of tiles.keys()) if (!names.has(k)) tiles.delete(k)
    const order = all.map((t) => {
      let s = tiles.get(t.id); if (!s) { const sheet = el("canvas"), b = el("button", "shot", sheet, el("span", "", "")); sheet.width = 160; sheet.height = 90; b.type = "button"; b.role = "option"; tiles.set(t.id, s = { el: b, sheet, key: "" }) }
      const name = String(t.json.src ?? (t.layer ? "Adjustment" : "Card")).replace(/^.*[\\/]/, "").replace(/\.\w+$/, ""); s.el.lastElementChild!.textContent = name; s.el.title = name; s.el.onclick = (e) => go(t, e); s.el.onmousedown = (e) => { if (e.button === 1) e.preventDefault() }; s.el.onauxclick = (e) => { if (e.button === 1 && g.target) { e.preventDefault(); g.give([g.target], g.gradeOf(t)) } }
      s.el.ariaCurrent = t.who === now ? "true" : null; s.el.ariaSelected = String(g.chosen.has(t.id)); return s.el
    })
    if (order.length !== row.childElementCount || order.some((e, i) => row.children[i] !== e)) row.replaceChildren(...order)
    if (now !== was) { was = now; row.querySelector<HTMLElement>("[aria-current]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }) } clearTimeout(timer); timer = window.setTimeout(() => void draw(), 250)
  }
  const off = g.on(show); return () => { gone = true; clearTimeout(timer); off() }
}

// The inspector's picture settings, laid out like Resolve's Video tab: Transform, Cropping, Dynamic zoom, Composite, and a mask.
import { empty } from "../../../ui/scenes.ts"
import { step } from "../../../../../core/core.ts"
import type { Desk } from "../../../page/desk.ts"
import { command } from "../../commands.ts"
import { type Control, button, el, follow, hand, menu, nothing, number, toggle } from "../../kit.ts"
import type { Fill } from "../../room.ts"
import { handles } from "../handles.ts"
import { type Row, dial, fold } from "./dial.ts"
import { type Chosen, type Dial, type Ease, chosenOf, goKey, keyHere, keyed, mode, movesOf, resetting, touched, writes } from "./moving.ts"
import { loop } from "../../../page/feel.ts"

export const BLENDS = [["normal", "Normal"], ["multiply", "Multiply"], ["screen", "Screen"], ["overlay", "Overlay"], ["soft-light", "Soft light"], ["hard-light", "Hard light"], ["add", "Add"], ["darken", "Darken"], ["lighten", "Lighten"], ["difference", "Difference"], ["color-dodge", "Colour dodge"], ["color-burn", "Colour burn"]] as const
const SHAPES = [["none", "None"], ["rectangle", "Rectangle"], ["ellipse", "Ellipse"], ["polygon", "Polygon"]] as const
const PLACE: ReadonlyArray<Dial> = ["x", "y", "scale", "scaleX", "scaleY", "rotation", "anchorX", "anchorY"], CROP: ReadonlyArray<Dial> = ["cropLeft", "cropRight", "cropTop", "cropBottom", "cropSoft"]
type Flip = "across" | "down" | "both"
export interface Mask { readonly shape: "rectangle" | "ellipse" | "polygon"; readonly x?: number; readonly y?: number; readonly width?: number; readonly height?: number; readonly rotation?: number; readonly radius?: number; readonly points?: ReadonlyArray<readonly [number, number]>; readonly soft?: number; readonly invert?: boolean }
export const maskOf = (c: Chosen) => c.json.mask as Mask | undefined
interface View { readonly t: number; readonly scale: number; readonly x?: number; readonly y?: number; readonly ease?: Ease }
/** The start and the end of a dynamic zoom: `zoom` with two keys, one on the first moment and one on the last. */
export const zoomOf = (c: Chosen): readonly [View, View] | undefined => { const z = c.json.zoom; return Array.isArray(z) && z.length === 2 && Math.abs((z[0] as View).t) < 0.05 ? z as unknown as readonly [View, View] : undefined }

export const transform: Fill = (room, node) => {
  const d: Desk = room.desk, now = (f: (c: Chosen) => void) => { const c = chosenOf(d); if (c) f(c) }, rows: Row[] = [], add = (r: Row) => { rows.push(r); return r.el }
  const px = { min: -20000, max: 20000, step: 1, digits: 0, per: 1 }, times = { min: 0, max: 100, step: 0.01, digits: 2, per: 0.005 }, part = { min: -10, max: 10, step: 0.01, digits: 2, per: 0.005 }, cut = { min: 0, max: 20000, step: 1, digits: 0, per: 1 }
  // Flipping stays as it is all the time, so it has no keys.
  const flip = (way: "across" | "down") => { const b = button(way === "across" ? "Flip horizontal" : "Flip vertical", () => now((c) => { const f = c.json.flip as Flip | undefined, on = f === way || f === "both", other = way === "across" ? "down" : "across", has = f === other || f === "both"; d.edit([step.set(`${c.address}.flip`, on ? has ? other : null : has ? "both" : way)]) }), { icon: way, only: true }); return b }
  const across = flip("across"), down = flip("down")
  const blur = number("Motion blur", { min: 0, max: 1, step: 0.01, digits: 2, per: 0.004, rest: 0 }, hand(d, (v) => { const c = chosenOf(d); return c ? [writes(c, { ...movesOf(c), blur: v })] : [] }))
  const move = fold("Transform", true, { desk: d, on: (c) => PLACE.some((k) => movesOf(c)[k] !== undefined) || c.json.flip !== undefined, steps: (c) => [...resetting(c, PLACE), step.set(`${c.address}.flip`, null)] },
    add(dial(d, "scale", times)), add(dial(d, "scaleX", times)), add(dial(d, "scaleY", times)), add(dial(d, "x", px)), add(dial(d, "y", px)), add(dial(d, "rotation", { min: -20000, max: 20000, step: 0.1, digits: 1, per: 0.5, unit: "°" })), add(dial(d, "anchorX", part)), add(dial(d, "anchorY", part)),
    el("div", "row", el("span", "", "Flip"), el("div", "pair", across, down)), blur.el)
  const crop = fold("Cropping", false, { desk: d, on: (c) => CROP.some((k) => movesOf(c)[k] !== undefined), steps: (c) => resetting(c, CROP) }, add(dial(d, "cropLeft", cut)), add(dial(d, "cropRight", cut)), add(dial(d, "cropTop", cut)), add(dial(d, "cropBottom", cut)), add(dial(d, "cropSoft", { ...px, min: -2000, max: 2000 }, { name: "Softness" })))
  const blend = menu("Composite mode", BLENDS, hand(d, (v) => { const c = chosenOf(d); return c ? [step.set(`${c.address}.blend`, v === "normal" ? null : v)] : [] }))
  const mix = fold("Composite", true, { desk: d, on: (c) => c.json.blend !== undefined || movesOf(c).opacity !== undefined, steps: (c) => [...resetting(c, ["opacity"]), ...(c.list === "layers" ? [step.set(`${c.address}.blend`, null)] : [])] }, blend.el, add(dial(d, "opacity", { min: 0, max: 1, step: 0.01, digits: 2, per: 0.004 })))

  // ---- the mask. Its numbers are parts of the box, and softness and corners are pixels.
  const masked = (f: (m: Mask) => Mask | null) => { const c = chosenOf(d), m = c && maskOf(c); return c && m ? [step.set(`${c.address}.mask`, f(m))] : [] }
  const shape = menu("Shape", SHAPES, hand(d, (v) => {
    const c = chosenOf(d); if (!c) return []; const m = maskOf(c); mode.is = v === "none" ? "move" : "mask"; if (v === "none") return [step.set(`${c.address}.mask`, null)]
    const { points: _, radius: _r, rotation: turn, ...rest } = m ?? {} as Mask
    // A polygon begins as the diamond inside of the box, with its corners to pull.
    return [step.set(`${c.address}.mask`, v === "polygon" ? { ...(rest.soft ? { soft: rest.soft } : {}), ...(rest.invert ? { invert: true } : {}), shape: v, points: [[0.5, 0.2], [0.8, 0.5], [0.5, 0.8], [0.2, 0.5]] } : { ...rest, ...(turn ? { rotation: turn } : {}), shape: v })]
  }))
  type Whole = "x" | "y" | "width" | "height" | "rotation" | "radius" | "soft"
  const own = (k: Whole, name: string, rest: number, r: { min: number; max: number; step: number; digits: number; per: number; unit?: string }) => ({ k, rest, c: number(name, { ...r, rest }, hand(d, (v) => masked((m) => { const { [k]: _, ...o } = m; return v === rest ? o as Mask : { ...m, [k]: v } }))) })
  const place = { min: -10, max: 10, step: 0.01, digits: 2, per: 0.004 }, size = { min: 0.01, max: 10, step: 0.01, digits: 2, per: 0.004 }, soft = { min: 0, max: 20000, step: 1, digits: 0, per: 1 }
  const masks = [own("x", "Centre X", 0.5, place), own("y", "Centre Y", 0.5, place), own("width", "Width", 0.5, size), own("height", "Height", 0.5, size), own("rotation", "Rotation", 0, { min: -20000, max: 20000, step: 0.1, digits: 1, per: 0.5, unit: "°" }), own("radius", "Corner radius", 0, soft), own("soft", "Softness", 0, soft)]
  const invert = toggle("Invert", hand(d, (v) => masked((m) => { const { invert: _, ...o } = m; return v ? { ...o, invert: true } : o })))
  const mask = fold("Mask", false, { desk: d, on: (c) => !!maskOf(c), steps: (c) => { mode.is = "move"; return [step.set(`${c.address}.mask`, null)] } }, shape.el, ...masks.map((m) => m.c.el), invert.el)

  // ---- a dynamic zoom goes from one part of the picture to another over the whole length
  const framed = (z: readonly [View, View] | null) => { const c = chosenOf(d); return c ? [step.set(`${c.address}.zoom`, z)] : [] }
  const zooming = toggle("On", hand(d, (on) => { const c = chosenOf(d); mode.is = on ? "zoom" : "move"; return on && c ? framed([{ t: 0, scale: 1 }, { t: Math.round(c.pose.long * 1000) / 1000, scale: 1.25, x: 0.5, y: 0.5, ease: "linear" }]) : framed(null) }))
  const ease: Control<string> = menu("Ease", [["linear", "Linear"], ["in", "In"], ["out", "Out"], ["in-out", "In and out"]], hand(d, (v) => { const c = chosenOf(d), z = c && zoomOf(c); return z ? framed([z[0], { ...z[1], ease: v as Ease }]) : [] }))
  const swap = button("Swap", () => now((c) => { const z = zoomOf(c); if (z) d.edit(framed([{ ...z[1], t: z[0].t, ...(z[0].ease ? { ease: z[0].ease } : { ease: "linear" }) }, { ...z[0], t: z[1].t, ...(z[1].ease ? { ease: z[1].ease } : {}) }])) }), { kind: "secondary" })
  const zoom = fold("Dynamic zoom", false, undefined, zooming.el, ease.el, swap)

  const none = empty("pick", "Select a clip to adjust it."), all = [move, crop, zoom, mix, mask], body = el("div", "", ...all.map((x) => x.el)); node.append(none, body)
  // What a hand works on in the inspector is what the picture has handles for.
  for (const x of all) x.el.addEventListener("pointerdown", () => { mode.is = x === mask ? "mask" : x === zoom ? "zoom" : "move" }, true)
  let id = "", shown: Chosen | undefined
  const show = () => {
    const c = chosenOf(d); none.hidden = !!d.sel; body.hidden = !c; node.hidden = !!d.sel && !c; if (!c || c === shown) return; shown = c
    if (c.id !== id) { id = c.id; mode.is = "move"; if (CROP.some((k) => movesOf(c)[k] !== undefined)) crop.unfold(); if (maskOf(c)) mask.unfold(); if (zoomOf(c)) zoom.unfold() }
    for (const r of rows) r.show(c); for (const x of all) x.show(c)
    across.parentElement!.parentElement!.hidden = c.kind === "adjustment"
    const f = c.json.flip as Flip | undefined; across.ariaPressed = String(f === "across" || f === "both"); down.ariaPressed = String(f === "down" || f === "both")
    blend.el.hidden = c.list === "clips"; blend.set((c.json.blend as string | undefined ?? "normal") as typeof BLENDS[number][0])
    // Only what moves can be blurred by it.
    blur.set(movesOf(c).blur ?? 0); blur.el.hidden = !Object.values(movesOf(c)).some((v) => Array.isArray(v) && v.length > 1)
    const m = maskOf(c); shape.set(m?.shape ?? "none"); invert.set(!!m?.invert); invert.el.hidden = !m
    for (const x of masks) { x.c.el.hidden = !m || m.shape === "polygon" && x.k !== "soft" || x.k === "radius" && m.shape !== "rectangle"; if (m) x.c.set(m[x.k] ?? x.rest) }
    const can = !!c.json.src && (c.kind === "clip" || c.kind === "image" || c.kind === "video"), z = zoomOf(c); zoom.el.hidden = !can; zooming.set(!!z); ease.el.hidden = swap.hidden = !z; if (z) ease.set(typeof z[1].ease === "string" ? z[1].ease : "in-out")
  }
  const key = (to: boolean) => () => { const c = chosenOf(d); if (!c || !c.on || to === keyHere(d, c, touched.dial) >= 0) return false; return d.edit(keyed(d, c, touched.dial, to)) }
  const offs = [follow(d, show),
    // Values with keys change as the playhead moves, so the numbers follow it.
    loop(() => { show(); return false }, true),
    command("key.previous", () => { const c = chosenOf(d); return !!c && goKey(d, c, -1) }), command("key.next", () => { const c = chosenOf(d); return !!c && goKey(d, c, 1) }), command("key.add", key(true)), command("key.remove", key(false)), handles(d, node)]
  return () => { for (const off of offs) off() }
}

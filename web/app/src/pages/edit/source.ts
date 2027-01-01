// The source viewer: one file by itself beside the film's picture, with a playhead and an In and Out of its own. It's a small timeline with that file as its only
// clip, in two workers of its own, so it moves, plays and sounds the way the film does.
import { Effect, Exit, Scope } from "effect"
import { Core } from "../../../../core/core.ts"
import type { Half } from "../../page/cutter.ts"
import { Desk } from "../../page/desk.ts"
import { hold, loop, wake } from "../../page/feel.ts"
import { frameAt } from "../../page/marks.ts"
import { clock, picture } from "../../page/picture.ts"
import { fileTime } from "../../page/view.ts"
import { type Line, lineTo } from "../../services/Stage.ts"
import type { EarsCalls, StageCalls } from "../../stage/protocol.ts"
import type { Icon } from "../../ui/icons.ts"
import { choices } from "../choices.ts"
import { type CommandId, KEYS, command, run, written } from "../commands.ts"
import { button, el, icon } from "../kit.ts"
import type { Fill } from "../room.ts"
import { carry, draggable } from "./drag.ts"
import { subOf } from "../../services/Pool.ts"
import { type How, NAMES } from "./place.ts"
import { STILL, change, isSet, itemOf, kindOf, markFile, marksOf, onStock, openSource, stock, thumb, use } from "./stock.ts"
import { makeSub } from "./subclip.ts"

interface Shown { readonly src: string; readonly desk: Desk; readonly close: () => void }
interface Crew { readonly pictures: Line<StageCalls>; readonly ears: Line<EarsCalls>; readonly end: () => void }
let small: Promise<WebAssembly.Module> | undefined
const EDITS: ReadonlyArray<readonly [How, CommandId]> = [["insert", "edit.insert"], ["overwrite", "edit.overwrite"], ["replace", "edit.replace"], ["top", "edit.top"], ["ripple", "edit.overwrite.ripple"], ["fill", "edit.fill"], ["append", "edit.append"]]
const EVEN = (x: number) => Math.max(16, Math.round(x / 2) * 2)

export const source: Fill = (room, node) => {
  const film = room.desk; let crew: Promise<Crew> | undefined, shown: Shown | undefined, turn = 0, speed = 0, claims: Array<() => void> = []
  const face = el("div", "source-face"), wave = el("canvas", "loudness"), frame = el("div", "view", face), jog = el("div", "jog", el("i", "marked"), el("i", "marked"), el("i", "at")), time = el("b", "num"), name = button("", () => { const r = name.getBoundingClientRect(); choices(r.left, r.top - 4, stock(film).recent.map((s) => ({ label: itemOf(film, s)?.name ?? s, ...(s === shown?.src ? { icon: "done" as const } : {}), run: () => openSource(film, s) })), "Opened before") })
  const tool = (label: string, i: Icon, id: CommandId, run: () => void) => button(`${label}  ${written(id)}`, run, { icon: i, only: true })
  const playing = tool("Play", "play", "play", () => play()), edits = EDITS.slice(0, 3).map(([h, id]) => tool(NAMES[h], h, id, () => use(room, h)))
  const more = button("More edits", () => { const r = more.getBoundingClientRect(); choices(r.left, r.top - 4, EDITS.slice(3).map(([h, id]) => ({ label: NAMES[h], icon: h, keys: written(id), run: () => void use(room, h) })), "More edits") }, { icon: "more", only: true })
  node.append(frame, el("div", "ctl", jog, el("div", "", time, name), el("div", "", tool("In", "mark_in", "mark.in", () => marked("in")), playing, tool("Out", "mark_out", "mark.out", () => marked("out"))), el("div", "", ...edits, more, button("Close", () => shut(), { icon: "close", only: true }))))

  const staff = () => crew ??= (async () => {
    const scope = Effect.runSync(Scope.make()), start = <C>(file: string) => Effect.runPromise(Effect.provideService(lineTo<C>(file), Scope.Scope, scope)); return { pictures: await start<StageCalls>("stage.js"), ears: await start<EarsCalls>("ears.js"), end: () => void Effect.runPromise(Scope.close(scope, Exit.void)) }
  })()
  const open = async (src: string, at: number) => {
    const mine = ++turn, held = room.pool.held(src), f = held?.facts; if (!held || !f) return
    const { pictures, ears } = await staff(), core = new Core(await WebAssembly.instantiate(await (small ??= WebAssembly.compileStreaming(fetch("core-small.wasm"))), {})); if (mine !== turn) return
    shown?.close(); shown = undefined
    try {
      if (f.kind !== "sound") { await Effect.runPromise(pictures.ask("add", { name: src, file: held.file, alone: true, ...(held.copy ? { as: f } : {}) })); if (held.light) void Effect.runPromise(pictures.ask("light", { name: src, file: held.light }).pipe(Effect.ignore)) }
      if (f.kind === "sound" || f.sound) await Effect.runPromise(ears.ask("add", { name: src, file: held.sound }))
    } catch { if (mine === turn) { room.say(`${itemOf(film, src)?.name ?? src} can't be opened`, "It may have moved, or its drive is no longer connected."); shut() } return }
    if (mine !== turn) { pictures.tell("drop", { name: src }); ears.tell("drop", { name: src }); return }
    const k = Math.min(1, 3840 / Math.max(f.width ?? 1, f.height ?? 1)), size = f.kind === "sound" ? [640, 360] : [EVEN((f.width ?? 1920) * k), EVEN((f.height ?? 1080) * k)], fps = f.kind === "video" ? Math.min(60, Math.max(1, Math.round(f.fps ?? 30))) : 30
    const doc = f.kind === "sound" ? { size, fps, clips: [{ id: "x", duration: held.part ? held.part[1] - held.part[0] : f.seconds, color: "#000000" }], audio: [{ src, ...(held.part ? { in: held.part[0] } : {}) }] } : { size, fps, clips: [{ id: "x", src, ...(f.kind === "picture" ? { duration: STILL } : held.part ? { in: held.part[0], out: held.part[1] } : {}) }] }
    core.facts(src, f); if (!core.load(JSON.stringify(doc)).ok) return void room.say(`${itemOf(film, src)?.name ?? src} can't be opened`, core.answer?.errors[0]?.message ?? "")
    const desk = new Desk(core, pictures, ears); desk.heard = true; desk.facts.set(src, f); desk.refresh(); desk.now = Math.min(Math.max(0, at), desk.view.seconds); pictures.tell("timeline", { text: core.text() })
    node.style.setProperty("--shape", String(size[0]! / size[1]!)); const off = picture(desk, pictures, face, () => {}); face.classList.toggle("heard", f.kind === "sound"); if (f.kind === "sound") face.append(wave)
    const told = desk.on(() => tell()); shown = { src, desk, close: () => { quiet(); told(); off(); wave.remove(); desk.close(); pictures.tell("drop", { name: src }); ears.tell("drop", { name: src }) } }; tell(); wake()
  }
  const shut = () => { turn++; shown?.close(); shown = undefined; void crew?.then((c) => c.end()); crew = undefined; change(film, { open: undefined, source: false, from: "pool" }) }

  // ---- what it can do
  const d = () => shown?.desk, end = () => d()?.view.seconds ?? 0, long = () => shown && kindOf(room, shown.src) !== "picture" ? end() : 0
  const quiet = () => { if (!speed) return; speed = 0; d()?.let(0) }
  const play = () => { const x = d(); if (!x) return; if (speed) { quiet(); x.tell("sel"); return } x.play() }
  /** Faster with every press, up to 32 times. At normal speed it plays with its sound. Everything else shows pictures alone. */
  const shuttle = (way: 1 | -1) => { const x = d(); if (!x) return; const now = x.player.on ? 1 : speed, next = Math.sign(now) === way ? Math.sign(now) * Math.min(32, Math.abs(now) * 2) : way; if (next === 1) { quiet(); x.play(); return } if (!speed) { x.grab(true); clocked = performance.now() } speed = next; x.tell("sel") }
  const stop = () => { const x = d(); if (!x) return; if (speed) quiet(); else if (x.player.on) x.play(); x.tell("sel") }
  const at = () => { const x = d()!; return frameAt(x.time, x.view.fps, x.view.seconds) }
  const marked = (which: "in" | "out" | "none in" | "none out" | "none", only?: Half) => {
    if (!shown || !long()) return; const [a, b] = at(), r = (x: number) => Math.round(x * 1e4) / 1e4
    markFile(film, shown.src, which === "in" ? { in: r(a) } : which === "out" ? { out: r(b) } : which === "none in" ? { in: undefined } : which === "none out" ? { out: undefined } : { in: undefined, out: undefined }, only); tell()
  }
  const step_ = (by: number) => { const x = d(); if (x) { quiet(); x.seek(at()[0] + by + 1e-4) } }
  /** While the source viewer is the one in use, its keys come before the film's. */
  const claim = (on: boolean) => {
    if (on === claims.length > 0) return; if (!on) { for (const f of claims) f(); claims = []; quiet(); if (d()?.player.on) d()!.play(); return }
    const c = (id: CommandId, run: () => void) => claims.push(command(id, () => { if (!shown) return false; run(); return true })), f = () => 1 / (d()?.view.fps ?? 30), i = () => shown && itemOf(film, shown.src)
    c("play", play); c("play.forward", () => shuttle(1)); c("play.reverse", () => shuttle(-1)); c("play.stop", stop); c("go.left", () => step_(-f())); c("go.right", () => step_(f())); c("go.left.second", () => step_(-1)); c("go.right.second", () => step_(1)); c("go.start", () => d()!.seek(0)); c("go.end", () => d()!.seek(end() - f()))
    c("mark.in", () => marked("in")); c("mark.out", () => marked("out")); c("mark.clear.in", () => marked("none in")); c("mark.clear.out", () => marked("none out")); c("mark.clear", () => marked("none")); for (const h of ["video", "audio"] as const) { c(`mark.in.${h}`, () => marked("in", h)); c(`mark.out.${h}`, () => marked("out", h)); c(`mark.clear.${h}`, () => marked("none", h)) } c("flag", () => void film.cutter.flag([itemOf(film, shown!.src)?.sub?.of ?? shown!.src])); c("mark.go.in", () => d()!.seek(i()?.in ?? 0)); c("mark.go.out", () => d()!.seek((i()?.out ?? end()) - f() + 1e-4)); c("mark.clip", () => { markFile(film, shown!.src, { in: 0, out: end() }); tell() })
    c("play.range", () => { const x = d()!; quiet(); if (x.player.on) x.play(); x.seek(i()?.in ?? 0); until = i()?.out; x.play() })
  }
  let until: number | undefined

  // ---- drawing it
  const tell = () => {
    const s = stock(film), x = d(); node.classList.toggle("open", !!s.open); node.classList.toggle("in-use", s.source && !!s.open); if (!shown) return
    const i = itemOf(film, shown.src), on = !!x && (x.player.on || speed !== 0), l = long(); name.lastElementChild!.textContent = i?.name ?? shown.src; name.title = i?.name ?? ""; playing.replaceChildren(icon(on ? "pause" : "play"))
    // Marked apart, the picture's part is above the sound's.
    const both = marksOf(i); (["video", "audio"] as const).forEach((h, n) => { const m = jog.children[n] as HTMLElement, o = both[h], a = o.in ?? 0, b = o.out ?? l; m.style.display = l && isSet(o) ? "block" : "none"; if (l) Object.assign(m.style, { left: `${100 * a / l}%`, width: `${100 * Math.max(0, b - a) / l}%`, top: i?.split ? n ? "8px" : "3px" : "" }) }); wake()
  }
  let was = "", told = 0, clocked = 0
  const off = loop(() => {
    // By the clock: on a busy computer pictures are left out, and the speed stays.
    const now_ = performance.now(), gone = (now_ - clocked) / 1000; clocked = now_
    const x = d(); if (!x) return false
    if (speed) { const t = x.now + speed * gone; x.drag(Math.min(Math.max(0, t), end()), 1); if (t <= 0 || t >= end()) { quiet(); x.tell("sel") } }
    if (until !== undefined && (!x.player.on || x.time >= until)) { const u = until; until = undefined; if (x.player.on) { x.play(); x.seek(u - 1 / x.view.fps) } }
    const now = x.time, k = `${now.toFixed(3)} ${jog.clientWidth} ${face.clientWidth}`
    if (k !== was) { was = k; time.textContent = clock(now); (jog.children[2] as HTMLElement).style.transform = `translateX(${(end() ? now / end() : 0) * jog.clientWidth}px)`; stock(film).at = now }
    if (face.classList.contains("heard") && (told !== face.clientWidth || !film.levels.get(subOf(film.view.doc, shown!.src)?.of ?? shown!.src))) { if (thumb(room, wave, shown!.src, 0, false)) told = face.clientWidth }
    return speed !== 0 || x.player.on
  })
  const scrub = (e: PointerEvent) => { const r = jog.getBoundingClientRect(), x = d(); if (x) x.drag(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * end(), 1) }
  hold(jog, { slack: 0, down(e) { quiet(); d()?.grab(); scrub(e); return undefined }, move(_x, _y, e) { scrub(e) }, up() { d()?.let(0) } })
  jog.oncontextmenu = (e) => { e.preventDefault(); change(film, { source: true, from: "source" }); choices(e.clientX, e.clientY, (["mark.in", "mark.out", "mark.clear", "media.subclip", "|", "mark.in.video", "mark.out.video", "mark.clear.video", "|", "mark.in.audio", "mark.out.audio", "mark.clear.audio"] as const).map((id) => id === "|" ? "line" : { label: KEYS[id].name, keys: written(id), run: () => void run(id) }), "In and Out") }
  // Its name can be pulled into the video. The picture itself is for scrubbing.
  draggable(name, (e) => { if (!shown) return; const cv = el("canvas"); cv.style.cssText = "position:fixed;width:120px;height:68px;visibility:hidden"; document.body.append(cv); thumb(room, cv, shown.src, d()?.time ?? 0, true); cv.remove(); carry(room, e, [shown.src], cv) })
  const press = (e: PointerEvent) => { const t = e.target as Element; if (node.contains(t)) { if (stock(film).open) change(film, { source: true, from: "source" }) } else if (t.closest(".stage, .track, .all, .tools, .text")) change(film, { source: false }) }
  addEventListener("pointerdown", press, true)

  let seen: string | undefined
  const follow = () => { const s = stock(film); if (s.open !== seen) { seen = s.open; if (s.open) void open(s.open, s.at); else if (shown) shut() } else if (s.open && shown?.src === s.open && Math.abs(s.at - (d()?.time ?? 0)) > 0.02) d()!.seek(s.at); claim(s.source && !!s.open); tell() }
  const offs = [
    onStock(film, follow), film.on((k) => { if (k === "edit" || k === "open") { if (shown && !itemOf(film, shown.src)) shut(); else tell() } if (k === "files" && stock(film).open && !shown) void open(stock(film).open!, stock(film).at) }),
    ...EDITS.map(([h, id]) => command(id, () => { use(room, h) })),
    command("media.subclip", () => makeSub(room)),
    command("view.source", () => { const s = stock(film); if (s.open) change(film, { source: !s.source, from: s.source ? s.from : "source" }); else if (s.chosen[0]) openSource(film, s.chosen[0]); else return false; return true }),
    // The same picture in its file, with the part that the video shows between In and Out.
    command("media.match", () => { if (stock(film).source) return false; const f = fileTime(film.view, film.time); if (!f?.src || !room.pool.held(f.src)) return false; const p = film.view.pieces.filter((p) => p.clip.id === f.clip.id); if (kindOf(room, f.src) === "video") markFile(film, f.src, { in: p[0]!.from, out: p.at(-1)!.to }); openSource(film, f.src, f.t); return true }),
  ]
  follow(); return () => { removeEventListener("pointerdown", press, true); claim(false); for (const o of offs) o(); off(); turn++; shown?.close(); shown = undefined; void crew?.then((c) => c.end()); node.classList.remove("open", "in-use") }
}

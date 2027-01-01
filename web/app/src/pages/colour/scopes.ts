// The scopes beside the wheels. The worker draws them on a canvas from here, and the lines behind come from this page.
import { choose, el } from "../kit.ts"
import type { ScopeId } from "../../stage/protocol.ts"
import type { Room } from "../room.ts"

const KINDS: ReadonlyArray<readonly [ScopeId, string]> = [["waveform", "Waveform"], ["parade", "Parade"], ["vectorscope", "Vectorscope"], ["histogram", "Histogram"]]
let ids = 0, kind: ScopeId = "parade"
const dark = () => getComputedStyle(document.documentElement).colorScheme.includes("dark")

/** Red, green, blue and what lies between them, where full colours stand on a vectorscope, and the line that skin of every colour lies on. */
const targets = () => { const far = 0.94, at = (r: number, g: number, b: number, k = 0.75) => { const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; return [(b - y) / 1.8556 * far * k * 100, -(r - y) / 1.5748 * far * k * 100] as const }; return ([["R", 1, 0, 0], ["M", 1, 0, 1], ["B", 0, 0, 1], ["C", 0, 1, 1], ["G", 0, 1, 0], ["Y", 1, 1, 0]] as const).map(([n, r, g, b]) => { const [x, y] = at(r, g, b); return `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5"/><text x="${x * 1.17}" y="${y * 1.17 + 1.6}">${n}</text>` }).join("") }
const lines = (k: ScopeId) => k === "vectorscope" ? `<svg viewBox="-50 -50 100 100"><circle r="47"/><path d="M-47 0H47M0 -47V47"/><path class="skin" d="M0 0L-22.5 -39.5"/>${targets()}</svg>` : k === "histogram" ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M25 0V100M50 0V100M75 0V100"/></svg>` : `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 25H100M0 50H100M0 75H100${k === "parade" ? "M33.33 0V100M66.66 0V100" : ""}"/></svg>`

export const scopes = (room: Room, node: HTMLElement) => {
  const id = ++ids, sheet = el("canvas"), behind = el("div", "graticule"), box = el("div", "scope", behind, sheet), k = () => Math.min(2, devicePixelRatio || 1), size = () => ({ width: Math.max(8, Math.round(box.clientWidth * k())), height: Math.max(8, Math.round(box.clientHeight * k())) })
  const pick = choose<ScopeId>("Scope", KINDS, { live: (v) => { kind = v; tell(); behind.innerHTML = lines(v) }, done: () => {} }); pick.set(kind); behind.innerHTML = lines(kind); node.append(pick.el, box)
  const tell = () => room.pictures.tell("scope", { id, kind, ...size(), dark: dark() })
  const off = sheet.transferControlToOffscreen(); void import("effect").then(({ Effect }) => Effect.runPromise(room.pictures.ask("scope", { id, kind, ...size(), dark: dark(), canvas: off }, { move: [off] }).pipe(Effect.ignore)))
  let timer = 0; const sized = new ResizeObserver(() => { clearTimeout(timer); timer = window.setTimeout(tell, 60) }); sized.observe(box)
  const light = matchMedia("(prefers-color-scheme: dark)"); light.addEventListener("change", tell); const theme = new MutationObserver(tell); theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => { sized.disconnect(); clearTimeout(timer); light.removeEventListener("change", tell); theme.disconnect(); room.pictures.tell("scope", { id, kind: null, width: 8, height: 8, dark: true }) }
}


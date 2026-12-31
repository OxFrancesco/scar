// Smaller copies in a plain browser: which videos need one, where they lie, and one at a time in the background.
import { Effect, Exit, Scope } from "effect"
import type { Facts } from "../../../core/core.ts"
import type { Footage as MediaFile } from "../../../media/src/bytes.ts"
import type { CopierCalls } from "../stage/protocol.ts"
import { type Line, lineTo } from "./Stage.ts"

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("light", { create: true })
/** The copy that's there already. */
const kept = async (sum: string): Promise<File | undefined> => { try { const d = await folder(); await d.getFileHandle(`${sum}.ok`); const f = await (await d.getFileHandle(sum)).getFile(); return f.size > 0 ? new File([f], "copy.mp4", { type: "video/mp4" }) : undefined } catch { return undefined } }
export const forget = async (sum: string) => { try { const d = await folder(); await d.removeEntry(`${sum}.ok`).catch(() => {}); await d.removeEntry(sum).catch(() => {}) } catch { /* there's no storage, and nothing in it */ } }

/** Whether this browser works hard to play it, though it isn't large. */
export const heavy = async (f: Facts): Promise<boolean> => {
  if (f.kind !== "video" || !f.codec || /^avc/.test(f.codec) || Math.min(f.width ?? 0, f.height ?? 0) < 1000) return false
  try { const i = await navigator.mediaCapabilities.decodingInfo({ type: "file", video: { contentType: `video/mp4; codecs="${f.codec}"`, width: f.width!, height: f.height!, framerate: Math.max(1, Math.round(f.fps ?? 30)), bitrate: 2e7 } }); return !i.smooth || !i.powerEfficient } catch { return false }
}

let turn: Promise<unknown> = Promise.resolve(), waiting = 0, resting = false, crew: { line: Line<CopierCalls>; end: () => void } | undefined
const staff = async () => { if (!crew) { const scope = Effect.runSync(Scope.make()), line = await Effect.runPromise(Effect.provideService(lineTo<CopierCalls>("copier.js"), Scope.Scope, scope)); crew = { line, end: () => void Effect.runPromise(Scope.close(scope, Exit.void)) }; if (resting) line.tell("rest", { on: true }) } return crew }
/** While something plays or is exported, no copies are made. */
export const rest = (on: boolean) => { if (on === resting) return; resting = on; crew?.line.tell("rest", { on }) }
export const lighter = async (sum: string, file: MediaFile, signal: AbortSignal): Promise<File | undefined> => {
  const had = await kept(sum); if (had) return had; waiting++
  const mine = turn.then(async () => {
    // Somebody else may have made it meanwhile.
    if (signal.aborted) return undefined; const now = await kept(sum); if (now) return now
    const { line } = await staff(); await Effect.runPromise(line.ask("copy", { file, name: sum }), { signal }); return kept(sum)
  }).catch(() => undefined).finally(() => { if (!--waiting) { crew?.end(); crew = undefined } })
  turn = mine; return mine
}

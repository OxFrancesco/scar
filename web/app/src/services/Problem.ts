// Everything that can go wrong, in words for the person in front of it: what happened, and what to do.
import { Schema } from "effect"
import { StageError } from "./Stage.ts"

/** `fix` is what the button beside the words does, when there's something the page can do. */
export const Fix = Schema.Literals(["find", "allow", "export", "none"])
export class Problem extends Schema.TaggedError<Problem>()("Problem", { title: Schema.String, words: Schema.String, fix: Fix }) {}
export const problem = (title: string, words: string, fix: typeof Fix.Type = "none") => new Problem({ title, words, fix })

const CODECS: ReadonlyArray<readonly [RegExp, string]> = [[/^(hvc1|hev1)/, "HEVC (H.265)"], [/^av01/, "AV1"], [/^vp09/, "VP9"], [/^avc/, "H.264"], [/^(ap|pro)/, "ProRes"], [/^(ec-3|ac-3|eac3|ac3)/, "Dolby Digital"], [/^h264/, "H.264"], [/^hevc/, "HEVC (H.265)"], [/^vp9/, "VP9"], [/^(mp4a|aac)/, "AAC"], [/^pcm/, "PCM"], [/^mp3/, "MP3"], [/^opus/i, "Opus"], [/^flac/i, "FLAC"], [/^png/, "PNG"], [/^jpe?g|^mjpeg/, "JPEG"], [/^webp/, "WebP"]]
export const codecName = (c: string) => CODECS.find(([r]) => r.test(c))?.[1] ?? c
export const unplayable = (name: string, codec: string) => problem(`This browser can't play ${name}`, `It's compressed as ${codecName(codec)}, which this browser or device doesn't know. Chrome on a newer computer often does. Otherwise save the video as H.264 and open that.`)
export const noRoom = (need: number) => problem("There's no room on this device", `The video needs about ${size(need)}. Delete something, or choose a smaller size, and export again.`, "export")
export const size = (bytes: number) => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`

const sentence = (s: string) => /[.!?]$/.test(s) ? s : `${s}.`
/** What stopped an export. It says what really went wrong, also when nobody here has words for it. */
const exporting = (e: unknown): Problem => {
  const why = e instanceof StageError ? e.why : e instanceof Error && e.name === "QuotaExceededError" ? "disk full" : "broken", said = sentence(e instanceof Error ? e.message || e.name : String(e))
  switch (why) {
    case "size": return problem("This device can't write that", `${said} Choose a smaller size or another codec.`, "export")
    case "graphics": return problem("The graphics chip stopped", "It was reset several times while the video was drawn. Close other programs that use it, then export again.", "export")
    case "disk full": return problem("There's no room on this device", "Delete something, then export again. What's finished of an MP4 is kept and goes on from there.", "export")
    case "disk": return problem("This browser can't save here", "It doesn't let pages keep files, as in a private window. Open Scar in a normal window.")
    case "stopped": return problem("Stopped", "Export again to finish it. An MP4 goes on from where it was.", "export")
    case "unreadable": return problem("The export stopped", said, "find")
    default: console.error(`export: ${said}`); return problem("The export stopped", `${said} Your cuts are saved.`, "export")
  }
}
/** `doing` says what was going on, such as "open talk.mp4". */
export const explain = (e: unknown, doing: string, name = "the file"): Problem => {
  if (e instanceof Problem) return e
  if (doing === "export") return exporting(e)
  const why = e instanceof StageError ? e.why : e instanceof Error && e.name === "QuotaExceededError" ? "disk full" : "broken", said = e instanceof Error ? e.message : String(e)
  switch (why) {
    case "unreadable": console.error(`${name}: ${said}`); return problem(`${name} can't be opened`, "It's damaged, or made in a way this browser doesn't know. If it plays elsewhere, save it there as an MP4 with H.264 and open that.")
    case "codec": case "decoder": return problem(`${name} can't be played`, "This browser gave up on its pictures. Close other videos and tabs, then open it again. If it happens again, save the video as H.264.")
    case "size": case "encoder": case "graphics": console.error(`${doing}: ${said}`); return problem(`Scar couldn't ${doing}`, sentence(said))
    case "disk full": return problem("There's no room on this device", "Delete something, then export again. What's finished is kept and goes on from there.", "export")
    case "disk": return problem("This browser can't save here", "It doesn't let pages keep files, as in a private window. Open Scar in a normal window.")
    case "stopped": return problem("Stopped", "What's finished is kept. Export again to go on from there.", "export")
    case "model": console.error(said); return problem("The speech model didn't load", "Check your connection and try again. Your cuts are saved.")
    case "broken": console.error(`${doing}: ${said}`); return problem(`Scar couldn't ${doing}`, "Load the page again and try once more. Your cuts are saved.")
  }
}

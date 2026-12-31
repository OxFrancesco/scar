// The keys of the studio: DaVinci Resolve's own defaults, one to one, so nobody who comes from there has to learn others. The Edit page's are out of the tables
// in Blackmagic's reference manual for version 21 (chapters 41 to 43, 45, 46, 49 and 51). The manual doesn't name a key for a few, which have `unsure`: they're the
// defaults as people know them from the program. `mod` is Command on a Mac and
// Ctrl elsewhere, `alt` is Option or Alt.
//
// A page that can do something says so with `command(id, run)`. A key whose command nobody can do now is left to the browser. When Resolve has the same key
// for different things on two pages, `on` says where each counts.
import type { PageId } from "./room.ts"

const EDIT: ReadonlyArray<PageId> = ["edit"], COLOUR: ReadonlyArray<PageId> = ["colour"], SOUND: ReadonlyArray<PageId> = ["sound"], CUT: ReadonlyArray<PageId> = ["edit", "sound"]
/** `again` goes on while the key stays down. `browser` is a key that browsers keep for themselves in a tab. */
interface Key { readonly keys: ReadonlyArray<string>; readonly name: string; readonly on?: ReadonlyArray<PageId>; readonly again?: boolean; readonly browser?: boolean; readonly unsure?: boolean }
export const KEYS = {
  // Playing and looking
  "play": { keys: ["Space"], name: "Play or stop" }, "play.reverse": { keys: ["J"], name: "Play backwards, faster with every press" }, "play.stop": { keys: ["K"], name: "Stop" }, "play.forward": { keys: ["L"], name: "Play, faster with every press" },
  "play.again": { keys: ["alt+L"], name: "Play again from where it began", on: CUT }, "play.back": { keys: ["alt+K"], name: "Stop and go back to where it began", on: CUT }, "play.fast.reverse": { keys: ["shift+J"], name: "Play backwards fast" }, "play.slow": { keys: ["shift+K"], name: "Play slowly" }, "play.fast": { keys: ["shift+L"], name: "Play fast" },
  "play.around": { keys: ["/"], name: "Play around what's chosen" }, "play.around.in": { keys: ["alt+Space"], name: "Play around In" }, "play.around.out": { keys: ["shift+Space"], name: "Play around Out" }, "play.range": { keys: ["alt+/"], name: "Play from In to Out" }, "play.to.out": { keys: ["mod+alt+/"], name: "Play to Out" }, "play.loop": { keys: ["mod+/"], name: "Loop" },
  "go.left": { keys: ["ArrowLeft"], name: "One frame back", again: true }, "go.right": { keys: ["ArrowRight"], name: "One frame on", again: true }, "go.left.second": { keys: ["shift+ArrowLeft"], name: "One second back", again: true }, "go.right.second": { keys: ["shift+ArrowRight"], name: "One second on", again: true },
  "go.previous": { keys: ["ArrowUp"], name: "Edit before", again: true }, "go.next": { keys: ["ArrowDown"], name: "Next edit", again: true }, "go.start": { keys: ["Home"], name: "Start" }, "go.end": { keys: ["End"], name: "End" }, "go.gap.previous": { keys: ["mod+alt+;"], name: "Gap before", on: CUT }, "go.gap.next": { keys: ["mod+alt+'"], name: "Next gap", on: CUT }, "go.key.previous": { keys: ["shift+;"], name: "Keyframe before" }, "go.key.next": { keys: ["shift+'"], name: "Next keyframe" }, "go.time": { keys: ["="], name: "Go to a time", on: CUT }, "go.first": { keys: [";"], name: "First frame of the clip" }, "go.last": { keys: ["'"], name: "Last frame of the clip" },
  "view.full": { keys: ["mod+F"], name: "Picture over the whole screen" }, "view.fit": { keys: ["shift+Z"], name: "Whole timeline, and back" }, "view.in": { keys: ["mod+="], name: "Closer", again: true }, "view.out": { keys: ["mod+-"], name: "Further away", again: true }, "view.source": { keys: ["Q"], name: "Source or timeline", on: EDIT },
  // Pages
  "page.media": { keys: ["shift+2"], name: "Media" }, "page.edit": { keys: ["shift+4"], name: "Edit" }, "page.colour": { keys: ["shift+6"], name: "Colour" }, "page.sound": { keys: ["shift+7"], name: "Sound" }, "page.deliver": { keys: ["shift+8"], name: "Deliver" },
  // Marks
  "mark.in": { keys: ["I"], name: "In" }, "mark.out": { keys: ["O"], name: "Out" }, "mark.in.video": { keys: ["alt+shift+I"], name: "In for the picture" }, "mark.out.video": { keys: ["alt+shift+O"], name: "Out for the picture" }, "mark.in.audio": { keys: ["mod+shift+I", "mod+alt+I"], name: "In for the sound" }, "mark.out.audio": { keys: ["mod+shift+O", "mod+alt+O"], name: "Out for the sound" },
  "mark.go.in": { keys: ["shift+I"], name: "Go to In" }, "mark.go.out": { keys: ["shift+O"], name: "Go to Out" }, "mark.clear.in": { keys: ["alt+I"], name: "Clear In" }, "mark.clear.out": { keys: ["alt+O"], name: "Clear Out", on: ["edit", "sound", "deliver"] }, "mark.clear": { keys: ["alt+X"], name: "Clear In and Out" }, "mark.clear.video": { keys: ["alt+shift+X"], name: "Clear In and Out for the picture" }, "mark.clear.audio": { keys: ["mod+alt+X"], name: "Clear In and Out for the sound" }, "mark.clip": { keys: ["X"], name: "In and Out around the clip" }, "mark.selection": { keys: ["shift+A"], name: "In and Out around what's chosen" },
  "marker.add": { keys: ["M"], name: "Marker" }, "marker.add.edit": { keys: ["mod+M"], name: "Marker with a note", again: false }, "marker.edit": { keys: ["shift+M"], name: "Change the marker" }, "marker.remove": { keys: ["alt+M"], name: "Delete the marker", on: ["edit", "colour", "deliver"] }, "marker.previous": { keys: ["shift+ArrowUp"], name: "Marker before", again: true }, "marker.next": { keys: ["shift+ArrowDown"], name: "Next marker", again: true }, "flag": { keys: ["G"], name: "Flag" },
  // Tools
  "tool.select": { keys: ["A"], name: "Selection", on: CUT }, "tool.trim": { keys: ["T"], name: "Trim", on: CUT }, "tool.dynamic": { keys: ["W"], name: "Trim while playing", on: CUT }, "tool.blade": { keys: ["B"], name: "Blade", on: CUT }, "tool.slip": { keys: ["S"], name: "Slip or slide", on: EDIT }, "snap": { keys: ["N"], name: "Snapping", on: CUT }, "link": { keys: ["mod+shift+L"], name: "Choose picture and sound together", on: CUT }, "link.clips": { keys: ["mod+alt+L"], name: "Link or unlink", on: CUT },
  // Choosing
  "select.all": { keys: ["mod+A"], name: "Choose all" }, "select.none": { keys: ["mod+shift+A"], name: "Choose nothing" }, "select.edit": { keys: ["V"], name: "Nearest edit", on: CUT }, "select.edit.video": { keys: ["alt+E"], name: "Nearest edit of the picture", on: CUT }, "select.edit.audio": { keys: ["shift+E"], name: "Nearest edit of the sound", on: CUT }, "select.clip": { keys: ["shift+V"], name: "Clip at the playhead", on: CUT }, "select.under": { keys: ["alt+shift+V"], name: "All clips at the playhead", on: CUT },
  "select.left": { keys: ["mod+ArrowLeft"], name: "Clip before", on: CUT, again: true }, "select.right": { keys: ["mod+ArrowRight"], name: "Next clip", on: CUT, again: true }, "select.up": { keys: ["mod+ArrowUp"], name: "Clip above", on: CUT, again: true }, "select.down": { keys: ["mod+ArrowDown"], name: "Clip below", on: CUT, again: true }, "select.side": { keys: ["U"], name: "Side of the edit", on: CUT }, "select.kind": { keys: ["alt+U"], name: "Picture, sound or both", on: CUT },
  "select.forward": { keys: ["Y"], name: "All that follows on the track", on: CUT }, "select.forward.all": { keys: ["alt+Y"], name: "All that follows", on: CUT }, "select.backward": { keys: ["mod+Y"], name: "All before on the track", on: CUT }, "select.backward.all": { keys: ["mod+alt+Y"], name: "All before", on: CUT },
  // Cutting
  "split": { keys: ["mod+\\", "mod+B"], name: "Split", on: CUT }, "join": { keys: ["alt+\\"], name: "Join", on: CUT, unsure: true }, "delete": { keys: ["Backspace"], name: "Delete and leave a gap" }, "delete.ripple": { keys: ["Delete", "shift+Backspace"], name: "Delete and close the gap" },
  "trim.start": { keys: ["shift+["], name: "Trim the start to the playhead", on: CUT }, "trim.end": { keys: ["shift+]"], name: "Trim the end to the playhead", on: CUT }, "trim.start.ripple": { keys: ["mod+shift+["], name: "Trim the start and close the gap", on: CUT }, "trim.end.ripple": { keys: ["mod+shift+]"], name: "Trim the end and close the gap", on: CUT }, "trim.back": { keys: ["mod+J"], name: "Trim back while playing", on: CUT }, "trim.on": { keys: ["mod+L"], name: "Trim on while playing", on: CUT },
  "slip.sound.left": { keys: ["alt+,"], name: "Slip the sound a frame back", on: CUT, again: true }, "slip.sound.right": { keys: ["alt+."], name: "Slip the sound a frame on", on: CUT, again: true }, "move.up": { keys: ["alt+ArrowUp"], name: "Move up a track", on: CUT }, "move.down": { keys: ["alt+ArrowDown"], name: "Move down a track", on: CUT }, "extend": { keys: ["E"], name: "Extend the edit to the playhead", on: CUT }, "nudge.left": { keys: [","], name: "Nudge a frame back", on: CUT, again: true }, "nudge.right": { keys: ["."], name: "Nudge a frame on", on: CUT, again: true }, "nudge.left.more": { keys: ["shift+,"], name: "Nudge five frames back", on: CUT, again: true }, "nudge.right.more": { keys: ["shift+."], name: "Nudge five frames on", on: CUT, again: true },
  "enable": { keys: ["D"], name: "Turn off or on" }, "duration": { keys: ["mod+D"], name: "Length", on: EDIT }, "retime": { keys: ["mod+R", "R"], name: "Speed", on: EDIT }, "freeze": { keys: ["shift+R"], name: "Freeze frame", on: EDIT }, "transition": { keys: ["mod+T"], name: "Transition", on: CUT, browser: true }, "transition.video": { keys: ["alt+T"], name: "Transition for the picture", on: CUT }, "transition.audio": { keys: ["shift+T"], name: "Transition for the sound", on: CUT },
  "cut": { keys: ["mod+X"], name: "Cut" }, "cut.ripple": { keys: ["mod+shift+X"], name: "Cut and close the gap", on: CUT }, "copy": { keys: ["mod+C"], name: "Copy" }, "paste": { keys: ["mod+V"], name: "Paste" }, "paste.insert": { keys: ["mod+shift+V"], name: "Paste in between", on: CUT }, "paste.settings": { keys: ["alt+V"], name: "Paste settings", on: CUT },
  // Bringing media in
  "edit.insert": { keys: ["F9"], name: "Insert", on: EDIT }, "edit.overwrite": { keys: ["F10"], name: "Overwrite", on: EDIT }, "edit.replace": { keys: ["F11"], name: "Replace", on: EDIT }, "edit.top": { keys: ["F12"], name: "Place on top", on: EDIT }, "edit.overwrite.ripple": { keys: ["shift+F10"], name: "Ripple overwrite", on: EDIT }, "edit.fill": { keys: ["shift+F11"], name: "Fit to fill", on: EDIT }, "edit.append": { keys: ["shift+F12"], name: "Append to the end", on: EDIT },
  "media.import": { keys: ["mod+I"], name: "Import media" }, "media.bin": { keys: ["mod+shift+N"], name: "New bin", browser: true }, "media.subclip": { keys: ["alt+B"], name: "Subclip", on: EDIT }, "media.match": { keys: ["F"], name: "Match frame", on: EDIT },
  // Tracks: `run` gets the number
  "track.video": { keys: ["alt+1-8"], name: "Track for the picture", on: CUT }, "track.audio": { keys: ["mod+alt+1-8"], name: "Track for the sound", on: CUT }, "track.video.up": { keys: ["mod+shift+ArrowUp"], name: "Track above for the picture", on: CUT }, "track.video.down": { keys: ["mod+shift+ArrowDown"], name: "Track below for the picture", on: CUT }, "track.audio.up": { keys: ["mod+alt+ArrowUp"], name: "Track above for the sound", on: CUT }, "track.audio.down": { keys: ["mod+alt+ArrowDown"], name: "Track below for the sound", on: CUT },
  "auto.video": { keys: ["alt+F1-F8"], name: "Video track takes part or rests", on: CUT }, "auto.video.all": { keys: ["alt+F9"], name: "All video tracks take part or rest", on: CUT }, "auto.audio": { keys: ["mod+alt+F1-F8"], name: "Audio track takes part or rests", on: CUT }, "auto.audio.all": { keys: ["mod+alt+F9"], name: "All audio tracks take part or rest", on: CUT }, "track.lock.video": { keys: ["alt+shift+1-8"], name: "Lock a video track", on: CUT }, "track.lock.video.all": { keys: ["alt+shift+9"], name: "Lock all video tracks", on: CUT }, "track.lock.audio": { keys: ["alt+shift+F1-F8"], name: "Lock an audio track", on: CUT }, "track.lock.audio.all": { keys: ["alt+shift+F9"], name: "Lock all audio tracks", on: CUT },
  "volume.up": { keys: ["mod+alt+="], name: "1 dB louder", on: CUT, again: true }, "volume.down": { keys: ["mod+alt+-"], name: "1 dB quieter", on: CUT, again: true }, "volume.up.more": { keys: ["alt+shift+="], name: "3 dB louder", on: CUT, again: true }, "volume.down.more": { keys: ["alt+shift+-"], name: "3 dB quieter", on: CUT, again: true },
  // Colour
  "node.serial": { keys: ["alt+S"], name: "Node after this one", on: COLOUR }, "node.before": { keys: ["shift+S"], name: "Node before this one", on: COLOUR }, "node.append": { keys: ["alt+K"], name: "Node at the end", on: COLOUR }, "node.parallel": { keys: ["alt+P"], name: "Node beside this one", on: COLOUR }, "node.layer": { keys: ["alt+L"], name: "Node over this one", on: COLOUR }, "node.outside": { keys: ["alt+O"], name: "Node for the rest", on: COLOUR }, "node.window": { keys: ["alt+C"], name: "Node with a round window", on: COLOUR },
  "node.enable": { keys: ["mod+D"], name: "Node off or on", on: COLOUR }, "node.enable.all": { keys: ["alt+D"], name: "All nodes off or on", on: COLOUR }, "grade.bypass": { keys: ["shift+D"], name: "Without grades" }, "grade.reset": { keys: ["mod+Home"], name: "Reset the grade", on: COLOUR }, "grade.still": { keys: ["mod+alt+G"], name: "Keep a still", on: COLOUR }, "grade.version": { keys: ["mod+Y"], name: "Another version", on: COLOUR }, "grade.highlight": { keys: ["shift+H"], name: "Show what's picked", on: COLOUR }, "grade.wipe": { keys: ["mod+W"], name: "Compare with the still", on: COLOUR, browser: true }, "grade.scopes": { keys: ["mod+shift+W"], name: "Scopes", on: COLOUR, browser: true }, "grade.last": { keys: ["="], name: "Grade of the clip before", on: COLOUR }, "grade.last.two": { keys: ["-"], name: "Grade of the one before that", on: COLOUR },
  // Sound
  "sound.solo": { keys: ["alt+S"], name: "Solo", on: SOUND }, "sound.mute": { keys: ["alt+M"], name: "Mute", on: SOUND },
  "undo": { keys: ["mod+Z"], name: "Undo" }, "redo": { keys: ["mod+shift+Z"], name: "Redo" }, "save": { keys: ["mod+S"], name: "Save" }, "keys": { keys: ["mod+alt+K"], name: "Keys" },
} satisfies Record<string, Key>
export type CommandId = keyof typeof KEYS

/** What a group of commands is called where they're listed, by the first part of their names. */
export const GROUPS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [["Playing", ["play"]], ["Moving around", ["go", "view", "page"]], ["In, Out and markers", ["mark", "marker", "flag"]], ["Tools", ["tool", "snap", "link"]], ["Choosing", ["select"]], ["Cutting", ["split", "join", "delete", "trim", "extend", "nudge", "slip", "move", "enable", "duration", "retime", "freeze", "transition", "cut", "copy", "paste"]], ["Bringing in", ["edit", "media"]], ["Tracks", ["track", "auto", "volume"]], ["Colour", ["node", "grade"]], ["Sound", ["sound"]], ["The rest", ["undo", "redo", "save", "keys"]]]

const can = new Map<CommandId, Array<(n: number) => boolean | void>>()
/** Says how something is done now. The one that said so last is asked first, and false passes it on. */
export const command = (id: CommandId, run: (n: number) => boolean | void) => { const all = can.get(id) ?? []; can.set(id, all); all.push(run); return () => { const i = all.lastIndexOf(run); if (i >= 0) all.splice(i, 1) } }
export const run = (id: CommandId, n = 0): boolean => { const all = can.get(id) ?? []; for (let i = all.length - 1; i >= 0; i--) if (all[i]!(n) !== false) return true; return false }

export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
interface Press { readonly mod: boolean; readonly alt: boolean; readonly shift: boolean; readonly key: string }
const read = (text: string): ReadonlyArray<Press & { readonly n: number }> => {
  const parts = text.split("+"), key = text.endsWith("++") ? "+" : parts.pop()!, has = (m: string) => parts.includes(m), many = /^(F?)(\d)-F?(\d)$/.exec(key), base = { mod: has("mod"), alt: has("alt"), shift: has("shift") }
  return many ? Array.from({ length: +many[3]! - +many[2]! + 1 }, (_, i) => ({ ...base, key: `${many[1]}${+many[2]! + i}`, n: i + 1 })) : [{ ...base, key, n: 0 }]
}
const id = (p: Press) => `${p.mod ? "m" : ""}${p.alt ? "a" : ""}${p.shift ? "s" : ""} ${p.key.toUpperCase()}`
const map = new Map<string, Array<{ readonly id: CommandId; readonly n: number; readonly on: ReadonlyArray<PageId> | undefined }>>()
for (const [name, k] of Object.entries(KEYS) as Array<[CommandId, Key]>) for (const text of k.keys) for (const p of read(text)) { const l = map.get(id(p)) ?? []; map.set(id(p), l); l.push({ id: name, n: p.n, on: k.on }) }
/** Whether somebody can do it now. */
export const possible = (c: CommandId) => (can.get(c)?.length ?? 0) > 0
/** An installed app has a window of its own, where browsers of the Chromium family leave every key to the page. In a tab they keep a few. */
export const installed = () => matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)").matches
const down = new Set<string>()
/** Whether a letter's key is down now, such as K, which turns J and L into single frames. */
export const isDown = (key: string) => down.has(key)
/** What stands on the key, whatever Alt and Shift make of it. Letters follow the person's own layout. */
const CODES: Record<string, string> = { Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Space: "Space" }
const keyOf = (e: KeyboardEvent) => /^Digit\d$/.test(e.code) ? e.code.slice(5) : CODES[e.code] ?? (/^[a-z]$/i.test(e.key) ? e.key : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.key)
/** Listens for all keys while a page of the studio is open. Not while somebody types. */
export const listen = (page: () => PageId) => {
  const press = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null; if (t?.closest?.("input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable=true]") || e.isComposing) return
    // A slider, a list or a panel that has the focus keeps the keys it's worked with.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (/^(Arrow|Home|End|Page)/.test(e.key) && t?.closest?.("input, [role=slider], [role=radiogroup], [role=menu], [role=listbox], [role=tablist]") || /^( |Enter|Arrow.*)$/.test(e.key) && t?.closest?.(".pop, [role=dialog], [role=menu]"))) return
    const key = keyOf(e); down.add(key.toUpperCase()); const mine = map.get(id({ mod: MAC ? e.metaKey : e.ctrlKey, alt: e.altKey, shift: e.shiftKey, key })); if (!mine || (MAC ? e.ctrlKey : e.metaKey)) return
    for (const k of mine) {
      if (k.on && !k.on.includes(page()) || !possible(k.id)) continue
      // Most things happen once, however long the key stays down.
      if (e.repeat && !(KEYS[k.id] as Key).again && !(isDown("K") && (k.id === "play.reverse" || k.id === "play.forward"))) { e.preventDefault(); e.stopImmediatePropagation(); return }
      if (run(k.id, k.n)) { e.preventDefault(); e.stopImmediatePropagation(); return }
    }
  }
  const lift = (e: KeyboardEvent) => void down.delete(keyOf(e).toUpperCase()), lost = () => down.clear()
  addEventListener("keydown", press, true); addEventListener("keyup", lift, true); addEventListener("blur", lost); return () => { removeEventListener("keydown", press, true); removeEventListener("keyup", lift, true); removeEventListener("blur", lost); down.clear() }
}
/** A command's key as it's written on this computer, for a button's title. */
export const written = (c: CommandId, which = 0) => { const text = (KEYS[c] as Key).keys[which]!, p = read(text)[0]!, many = /F?\d-F?\d$/.exec(text)?.[0].replace("-", " to "); return [p.mod && (MAC ? "⌘" : "Ctrl"), p.alt && (MAC ? "⌥" : "Alt"), p.shift && (MAC ? "⇧" : "Shift"), many ?? ({ ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Delete: "Del" } as Record<string, string>)[p.key] ?? p.key].filter(Boolean).join(MAC ? "" : "+") }

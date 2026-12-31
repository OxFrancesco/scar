// The Sound page: the tracks with tall waves, the mixer below them, and how loud it all is on the right.
import { Mixer } from "../../../../core/mixer.ts"
import { mixerProgram } from "../../page/player.ts"
import { el } from "../kit.ts"
import type { Fill, Page } from "../room.ts"
import { keys } from "./keys.ts"
import { Lanes } from "./lanes.ts"
import { side } from "./loud.ts"
import { Recorder } from "./record.ts"
import { stateOf } from "./state.ts"
import { strips } from "./strips.ts"
import { deskWindow } from "./window.ts"

const below: Fill = (room, node) => {
  const d = room.desk, s = stateOf(d); let mixer: Mixer | undefined; const get = () => mixer
  const recorder = new Recorder(d, s, room), lanes = new Lanes(d, s, recorder), desk = strips(d, s, get), shut = deskWindow(d, s, get), off = keys(d, s, lanes)
  node.append(el("div", "fairlight", lanes.el, desk.el))
  // The curves are worked out by the same code that filters the sound.
  void mixerProgram().then((m) => { mixer = new Mixer(m); desk.show(); s.tell() }, () => {})
  return () => { off(); shut(); recorder.close(); lanes.close(); desk.close() }
}
export const sound: Page = { id: "sound", name: "Sound", side, below }

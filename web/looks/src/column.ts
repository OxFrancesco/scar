// Column: time runs down. Every row of words stands at the moment it's said, beside its picture.
import { Desk } from "./desk";
import { Overview, Timeline } from "./timeline";
import { type Act, h, inspector, onSplit, panel, phone, player, splitHere, start, thumbRow, toolRow, topBar, underPicture } from "./shell";

const d = new Desk();
start("column", (d, leave) => {
  const host = h("div", { class: "track" }), all = h("div", { class: "all" });
  // On a phone the words take the width the picture, the layers and the music leave.
  const W = Math.min(innerWidth, 720);
  const tl = new Timeline(d, phone
    ? { axis: "y", pps: 38, min: 14, max: 190, lifted: 13, head: 0.36, time: [0, 0], layers: [W - 94, 28], pics: [8, 88], wave: [0, 0], words: [96, W - 196], music: [W - 60, 22], font: 17, line: 24 }
    : { axis: "y", pps: 38, min: 10, max: 220, lifted: 15, head: 0.36, time: [0, 46], layers: [470, 30], pics: [52, 104], wave: [0, 0], words: [156, 308], music: [506, 28], font: 17, line: 25 }, host);
  new Overview(d, "y", all, () => [tl.at(0), tl.at(tl.cv.clientHeight)]);
  onSplit((t) => tl.splitAt(t));
  const side = h("div", { class: "side-by" }, host, all);
  if (!phone) return h("div", { class: "app" }, topBar(d, leave), h("div", { class: "cols" }, h("main", { class: "stage" }, player(d), toolRow(d, ["captions", "sound"]), inspector(d)), side));
  const first = (): Act[] => [{ id: "split", icon: "split", label: "Split", run: () => splitHere(d) }, { id: "add", icon: "add", label: "Add", run: () => panel(d, "add") }, { id: "sound", icon: "sound", label: "Sound", run: () => panel(d, "sound") }, { id: "ask", icon: "claude", label: "Claude", run: () => panel(d, "ask") }];
  return h("div", { class: "app" }, topBar(d, leave), player(d), underPicture(d), side, thumbRow(d, first));
}, d);

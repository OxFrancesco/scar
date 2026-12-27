// Tape: the playhead stands still and the video runs under it.
import { Desk } from "./desk";
import { hold, loop } from "./feel";
import { Overview, Timeline, fitCanvas, ink } from "./timeline";
import { type Act, acts, h, onSplit, panel, phone, player, splitHere, start, thumbRow, toolRow, topBar, underPicture } from "./shell";

const d = new Desk();

/** A roller for the thumb: slow and exact, a frame at a time, and it spins on. */
function roller() {
  const cv = h("canvas", { class: "roller", role: "slider", "aria-label": "Fine scrubbing" }); let t0 = 0; const per = 1 / 110;
  hold(cv, { slack: 0, down() { t0 = d.grab(); }, move(dx) { d.drag(t0 - dx * per, 2); }, up(v) { d.let(-v.x * per); } });
  loop(() => {
    if (!cv.isConnected) return false; const { g, w, h: H } = fitCanvas(cv), R = w / 2, turn = (d.now / per / R) % (Math.PI / 44);
    for (let a = -Math.PI / 2 - turn; a < Math.PI / 2; a += Math.PI / 44) { if (a < -Math.PI / 2) continue; const x = R + Math.sin(a) * R, c = Math.cos(a); g.globalAlpha = c * 0.75; g.fillStyle = ink("muted-foreground"); g.fillRect(x - 0.9 * c, H * 0.2, 1.8 * c, H * 0.6); }
    g.globalAlpha = 1; return false;
  });
  return cv;
}

start("tape", (d, leave) => {
  const host = h("div", { class: "track" }), all = h("div", { class: "all" });
  const tl = new Timeline(d, phone
    ? { axis: "x", pps: 96, min: 14, max: 320, lifted: 26, head: 0.5, time: [0, 20], layers: [28, 32], pics: [70, 92], wave: [162, 22], words: [184, 36], music: [228, 34], font: 14, line: 18 }
    : { axis: "x", pps: 104, min: 8, max: 420, lifted: 40, head: 0.5, time: [0, 18], layers: [24, 28], pics: [60, 76], wave: [136, 20], words: [156, 28], music: [192, 32], font: 13.5, line: 18 }, host);
  new Overview(d, "x", all, () => [tl.at(0), tl.at(tl.cv.clientWidth)]);
  onSplit((t) => tl.splitAt(t));
  if (!phone) return h("div", { class: "app" }, topBar(d, leave), h("main", { class: "stage" }, player(d)), toolRow(d), all, host);
  const first = (): Act[] => [{ id: "split", icon: "split", label: "Split", run: () => splitHere(d) }, { id: "add", icon: "add", label: "Add", run: () => panel(d, "add") }, { id: "sound", icon: "sound", label: "Sound", run: () => panel(d, "sound") }, { id: "ask", icon: "claude", label: "Claude", run: () => panel(d, "ask") }];
  void acts;
  return h("div", { class: "app" }, topBar(d, leave), player(d), underPicture(d), host, h("div", { class: "low" }, all, roller(), thumbRow(d, first)));
}, d);

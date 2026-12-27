// The bars on the page, worked out from every single run in measured/colab.jsonl when the site is built.
import raw from "../measured/colab.jsonl?raw";

interface Run { round: number; scene: string; side: string; seconds: number; ok: boolean }
const NAMES: Record<string, string> = { effects: "Picture effects", mix: "Blur, captions and sound", footage: "Footage with titles", page: "Dashboard", titles: "Titles", slides: "Slides", credits: "Rolling credits", dots: "1,200 moving dots" };
const runs = raw.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Run).filter((r) => r.ok);
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const of = (scene: string, side: string) => runs.filter((r) => r.scene === scene && r.side === side).map((r) => r.seconds);

export const rows = Object.entries(NAMES).flatMap(([scene, name]) => {
  const sides = [...new Set(runs.filter((r) => r.scene === scene).map((r) => r.side))].filter((s) => s !== "scar");
  if (!sides.length || !of(scene, "scar").length) return [];
  // Against whichever way of running Remotion was fastest for this video.
  const scar = middle(of(scene, "scar")), remotion = Math.min(...sides.map((s) => middle(of(scene, s))));
  return [{ name, scar, remotion, times: remotion / scar }];
}).sort((a, b) => b.times - a.times);
export const rounds = Math.min(...Object.keys(NAMES).map((s) => of(s, "scar").length));
export const least = Math.min(...rows.map((r) => r.times)), most = Math.max(...rows.map((r) => r.times));

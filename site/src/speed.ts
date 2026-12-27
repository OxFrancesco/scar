// The bars on the page, worked out from every single run in measured/colab.jsonl when the site is built.
import raw from "../measured/colab.jsonl?raw";

interface Run { round: number; scene: string; side: string; seconds: number; ok: boolean }
const NAMES: Record<string, string> = { effects: "Picture effects", mix: "Blur, captions and sound", footage: "Footage with titles", page: "Dashboard", titles: "Titles", slides: "Slides", credits: "Rolling credits", dots: "1,200 moving dots" };
const runs = raw.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Run).filter((r) => r.ok);
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const of = (scene: string, side: string) => runs.filter((r) => r.scene === scene && r.side === side).map((r) => r.seconds);

const all = Object.entries(NAMES).flatMap(([scene, name]) => {
  // Against whichever way of running Remotion was fastest for this video.
  const sides = [...new Set(runs.filter((r) => r.scene === scene && r.side !== "scar").map((r) => r.side))].map((s) => of(scene, s)).sort((a, b) => middle(a) - middle(b));
  const mine = of(scene, "scar"), theirs = sides[0];
  return theirs && mine.length ? [{ name, scar: middle(mine), remotion: middle(theirs), times: middle(theirs) / middle(mine), runs: Math.min(mine.length, theirs.length) }] : [];
}).sort((a, b) => b.times - a.times);
/** Empty until all eight videos have been measured, so the page never shows a selection. */
export const rows = all.length === Object.keys(NAMES).length ? all : [];
export const rounds = Math.min(...rows.map((r) => r.runs));
export const least = Math.min(...rows.map((r) => r.times)), most = Math.max(...rows.map((r) => r.times));

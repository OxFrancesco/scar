// What an agent is doing, said by the words themselves: the state's colour crosses them from right to left as ordered
// dither. The same drawing as TTFunnel's src/eui/agents/state-dither.ts.
export type State = "working" | "question" | "failed" | "done";
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16), STEP = 4, BAND = 64, WAVE = 72;
const strip = (width: number, tone: (x: number) => number) => {
  let d = "";
  for (let y = 0; y < STEP; y++) for (let x = 0; x < width; x++) { let run = 0; while (x + run < width && tone(x + run) > BAYER[y * STEP + ((x + run) % STEP)]!) run++; if (run) d += `M${x} ${y}h${run}v1h-${run}z`; x += run; }
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${STEP}" shape-rendering="crispEdges"><path d="${d}"/></svg>`)}")`;
};
const MASKS: Partial<Record<State, string>> = {
  working: strip(BAND, (x) => (x < STEP ? (x + 0.5) / STEP : Math.max(0, 1 - (x - STEP) / (BAND - STEP)))),
  question: strip(WAVE, (x) => 0.62 + 0.38 * Math.sin((x / WAVE) * Math.PI * 2)),
  done: strip(400, (x) => (x < 24 ? (x + 0.5) / 24 : 1)),
};
export function stateWords(state: State, words: string) {
  const e = document.createElement("span"), from = STEP * Math.ceil((words.length * 7) / STEP), steps = (from + BAND) / STEP;
  e.className = "state-words"; e.dataset.state = state; e.dataset.words = words; e.textContent = words;
  if (MASKS[state]) e.style.setProperty("--state-mask", MASKS[state]!);
  e.style.setProperty("--state-from", `${from}px`); e.style.setProperty("--state-steps", String(steps)); e.style.setProperty("--state-time", `${steps * 60}ms`);
  return e;
}

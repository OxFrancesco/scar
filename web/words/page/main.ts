// Chooses a file and a model, and shows the words as they come. For measuring; the app has its own panel.
const w = new Worker("worker.js", { type: "module" }), said = document.getElementById("said")!, file = document.querySelector("input")!, model = document.querySelector("select")!
Object.assign(window, { state: { parts: [], load: undefined, done: undefined, error: undefined } })
const state = (window as unknown as { state: { parts: { words: { text: string }[] }[]; load: unknown; done: unknown; error: unknown } }).state
w.onmessage = ({ data }) => {
  if (data.part) { state.parts.push(data.part); said.textContent = state.parts.flatMap((p) => p.words.map((x) => x.text)).join(" ") }
  if (data.load) { state.load = data.load; if (!state.parts.length) said.textContent = `Loading ${Math.round(data.load.bytes / 1e6)} of ${Math.round(data.load.of / 1e6)} MB` }
  if (data.done) state.done = data.done
  if (data.error) { state.error = data.error; said.textContent = data.error }
}
const q = new URLSearchParams(location.search)
file.onchange = () => { Object.assign(state, { parts: [], done: undefined, error: undefined }); w.postMessage({ file: file.files![0], model: model.value, from: Number(q.get("from") ?? 0), language: q.get("language") ?? undefined, stop: Number(q.get("stop") ?? Infinity) }) }

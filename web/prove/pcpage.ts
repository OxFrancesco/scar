// The page of pc.ts: the core with files from `scar edit`, as an editor would use it.
import { type Answer, Core, type Known, type Step, step, sumOf } from "../core/core"
import { type Job, Pc, type PcFile, type PcProject, type WordsJob } from "../core/pc"

const line = Pc.connect()!
let core: Core, project: PcProject, mark = "", saved = 1
const files = new Map<string, PcFile>()
const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0) } return ~c >>> 0 }
const bring = async (want: string) => {
  if (want.endsWith(" levels")) return
  const f = files.get(want) ?? await line.find(project.name, want)
  if (!f) return
  const file = "family" in f ? f.file : f
  if ("family" in f) core.font(want, f.family, file.src)
  else if (file.facts && !/\.(json|srt|vtt|ttf|otf|svg)$/i.test(file.name)) { core.facts(want, file.facts); files.set(want, file) }
  else core.file(want, await line.bytes(file.id))
}
const load = async (text: string, by: Parameters<Core["load"]>[1]) => { let a = core.load(text, by); for (let i = 0; i < 6 && a.wants.length; i++) { for (const w of a.wants) await bring(w); a = core.load(text, by) } return a }
const save = async () => { const r = await line.save(project.name, core.text(), mark); if ("conflict" in r) throw new Error("conflict"); mark = r.mark; await line.keepPast(project.name, core.log()); saved++ }
const until = async (job: number): Promise<Job> => { for (;;) { const s = await line.job(job); if (s.state !== "running") return s; await new Promise((r) => setTimeout(r, 100)) } }

const api = {
  line, known: undefined as Known | undefined,
  async open(name: string) {
    core = await Core.open(fetch("/core.wasm"))
    project = await line.open(name); mark = project.mark; files.clear()
    for (const f of project.files) if (f.id !== null) files.set(f.src, f)
    const a = await load(project.text, { past: await line.past(name) })
    return { ok: a.ok, errors: a.errors.map((e) => e.message).join(" "), words: a.ok ? core.words().length : 0 }
  },
  async part(src: string, from?: number, to?: number) {
    const { url, headers } = line.source(files.get(src)!.id), r = await fetch(url, { headers: { ...headers, ...(from === undefined ? {} : { range: from < 0 ? `bytes=${from}` : `bytes=${from}-${to}` }) } })
    return { status: r.status, range: r.headers.get("content-range"), sum: crc(new Uint8Array(await r.arrayBuffer())) }
  },
  async edit(f: (s: typeof step) => ReadonlyArray<Step>) { let a: Answer = core.do(f(step)); for (let i = 0; i < 4 && !a.ok && a.wants.length; i++) { for (const w of a.wants) await bring(w); a = core.do(f(step)) } if (a.ok) await save(); return { ok: a.ok, errors: a.errors.map((e) => e.message).join(" ") } },
  /** Waits for somebody else's change and takes it over as theirs. */
  async next() { mark = await line.changed(project.name, mark); const now = await line.open(project.name); await load(now.text, { who: "Claude" }); mark = now.mark; return core.past().at(-1)!.who },
  async undo() { const a = core.undo(); await save(); return a.ok },
  async redo() { const a = core.redo(); await save(); return a.ok },
  async wrong() { const v = JSON.parse(core.text()); v.clips[0].speeed = 2; return line.save(project.name, JSON.stringify(v), mark).then(() => "it was saved", (e) => String(e.message)) },
  async chosen(base64: string, name: string) { const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name); api.known = await sumOf(file); const f = await line.findBy(api.known); if (f) files.set(f.src, f); return f! },
  async export() { return await until(await line.export(project.name, { draft: true })) as { state: string; file: string } },
  /** The timeline as it was once: only its first two seconds. The one on the disk stays as it is. */
  async older() { const v = JSON.parse(core.text()); return await until(await line.export(project.name, { name: "older", draft: true, text: JSON.stringify({ size: v.size, fps: v.fps, clips: [{ id: "only", src: v.clips[0].src, in: 0, out: 2 }] }) })) as { state: string; file: string } },
  async writeDown(src: string, model: string) {
    const job = await line.writeDown(files.get(src)!.id, { model }), parts = new Set<number>()
    for (;;) {
      const s = await line.job<WordsJob>(job)
      if (s.state === "running") { if (s.part !== null) parts.add(s.part); await new Promise((r) => setTimeout(r, 100)); continue }
      if (s.state !== "done") return { job: s, words: 0, parts: parts.size }
      const a = await api.edit((t) => [t.set("words", { [s.of]: s.file.src })])
      return { job: s, words: a.ok ? core.words().length : 0, parts: parts.size, errors: a.errors }
    }
  },
  async stopped() { const j = await line.export(project.name, { kind: "webm" }); /* an mp4 can be done before anybody stops it */ await new Promise((r) => setTimeout(r, 400)); await line.stop(j); return (await until(j)).state },
}
export type PcPage = typeof api
declare global { var pc: PcPage }
Object.assign(globalThis, { pc: api })

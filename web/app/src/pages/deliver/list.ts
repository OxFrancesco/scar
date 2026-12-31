// The exports, one after the other: how far the one that runs is, and what to do with those that are done or went wrong.
import { size as bytesOf } from "../../services/Problem.ts"
import type { Job } from "../../services/Queue.ts"
import { button, el, nothing } from "../kit.ts"
import type { Fill } from "../room.ts"
import { saysHow } from "./settings.ts"

const time = (s: number) => s < 60 ? `${Math.max(1, Math.round(s))} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`
export const list: Fill = (room, node) => {
  const all = el("div", "jobs"), rows = new Map<number, { el: HTMLElement; state: string; bar: HTMLElement; far: HTMLElement; left: HTMLElement }>(); node.append(all)
  const row = (j: Job) => {
    const bar = el("i"), meter = el("div", "meter", bar), far = el("span", "num"), left = el("span", "num"), q = room.queue, remove = button("Remove", () => q.remove(j.id), { icon: "close", only: true }), folder = j.ready?.folder
    meter.role = "progressbar"; meter.ariaLabel = j.name; const said = j.state === "waiting" ? "Waiting" : j.state === "stopped" ? "Stopped" : j.state === "failed" ? j.problem?.title ?? "It didn't work" : j.state === "done" ? `${j.ready?.bytes ? `${bytesOf(j.ready.bytes)}, ` : ""}in ${time(j.took ?? 0)}` : ""
    const acts = j.state === "waiting" ? [] : j.state === "running" ? [button("Stop", () => q.stop(j.id), { kind: "secondary" })] : j.state === "done" ? [folder ? null : button("Save", () => q.save(j.id), { kind: "secondary" })] : [button("Try again", () => q.again(j.id), { icon: "again", kind: "secondary" })]
    const box = el("section", `job ${j.state}`, el("div", "row", el("b", "", j.ready?.name ?? `${j.name}.${j.how.kind}`), remove), el("p", "", saysHow(j.how)), j.state === "running" ? meter : null, j.state === "running" ? el("div", "row", far, left) : el("p", j.state === "failed" ? "bad" : "said", said), j.state === "failed" && j.problem?.words ? el("p", "", j.problem.words) : null, folder ? el("p", "", folder) : null, el("div", "acts", ...acts))
    return { el: box, state: j.state, bar, far, left }
  }
  const draw = () => {
    const jobs = room.queue.jobs(); let moved = false
    for (const id of rows.keys()) if (!jobs.some((j) => j.id === id)) { rows.delete(id); moved = true }
    for (const j of jobs) { let r = rows.get(j.id); if (r?.state !== j.state) { r = row(j); rows.set(j.id, r); moved = true } if (j.state === "running") { r!.bar.style.transform = `scaleX(${j.part.toFixed(4)})`; r!.bar.parentElement!.ariaValueNow = String(Math.floor(j.part * 100)); r!.far.textContent = `${Math.floor(j.part * 100)}%`; r!.left.textContent = j.left === undefined ? "" : `${time(j.left)} left` } }
    if (moved || !all.childElementCount) all.replaceChildren(...(jobs.length ? jobs.map((j) => rows.get(j.id)!.el) : [nothing("Exports you add wait here and run one after the other, while you go on working.")]))
  }
  draw(); return room.queue.on(draw)
}

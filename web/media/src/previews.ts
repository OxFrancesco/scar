// Small pictures for scrubbing, one for each keyframe and at least one a second, made in the background and kept in the page's own storage.
// Only for workers: that's where files can be read and written at once, without waiting.

import type { EncodedPacket } from "mediabunny"
import type { Source } from "./source.ts"
import { type Footage, part } from "./bytes.ts"
import { drop } from "./reader.ts"

export const WIDTH = 256
const RECORD = 20
/** At most this many bytes for all videos together. The least recently used go first. */
const ALL = 500e6

interface Row { readonly time: number; readonly at: number; readonly size: number }

const hash = async (source: Source, file: Footage) => {
  const head = await part(file, 0, 65536), name = new TextEncoder().encode(`${source.facts.name} ${file.size} ${source.facts.length}`)
  const all = new Uint8Array(head.length + name.length); all.set(head); all.set(name, head.length)
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", all)).subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("")
}

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("previews", { create: true })

/** Deletes the previews used longest ago until `room` more bytes fit. */
export const makeRoom = async (room: number, except = "") => {
  const dir = await folder()
  const kept: { name: string; size: number; used: number }[] = []
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== "directory") continue
    let size = 0, used = 0
    for await (const f of handle.values()) if (f.kind === "file") { const file = await (f as FileSystemFileHandle).getFile(); size += file.size; if (f.name === "used") used = Number(await file.text()) }
    kept.push({ name, size, used })
  }
  let total = kept.reduce((n, k) => n + k.size, 0), gone = 0
  for (const k of kept.sort((a, b) => a.used - b.used)) {
    if (total + room <= ALL && gone >= room) break
    if (k.name === except) continue
    await dir.removeEntry(k.name, { recursive: true }).then(() => { total -= k.size; gone += k.size }, () => {})
  }
  return gone
}

export class Previews {
  made = 0
  /** Milliseconds spent decoding and drawing. */
  spent = 0
  /** Set when the disk is full. From then on new previews are only kept in memory, up to 20 MB. */
  full = false
  #rows: Row[] = []
  #memory = new Map<number, Blob>()
  #held = 0
  #paused = false
  #resume = Promise.withResolvers<void>()
  #closed = false
  #canvas: OffscreenCanvas
  #decoder: VideoDecoder | undefined
  #got: VideoFrame[] = []
  #turn: Promise<unknown> = Promise.resolve()
  #grabbing = false

  private constructor(readonly source: Source, readonly name: string, private readonly pictures: FileSystemSyncAccessHandle, private readonly index: FileSystemSyncAccessHandle) {
    const { width, height } = source.facts
    this.#canvas = new OffscreenCanvas(WIDTH, Math.max(2, Math.round(WIDTH * height / width)))
  }

  static async open(source: Source, file: Footage): Promise<Previews> {
    const name = await hash(source, file)
    const dir = await (await folder()).getDirectoryHandle(name, { create: true })
    const [pictures, index] = await Promise.all(["pictures", "index"].map(async (n) => (await dir.getFileHandle(n, { create: true })).createSyncAccessHandle()))
    const used = await (await dir.getFileHandle("used", { create: true })).createSyncAccessHandle()
    // On a full disk this fails first. The previews are kept in memory then, so it's no reason to have none.
    try { used.truncate(0); used.write(new TextEncoder().encode(String(Date.now()))) } catch { /* It only says which ones can go first. */ } finally { used.close() }
    const p = new Previews(source, name, pictures!, index!)
    const count = Math.floor(index!.getSize() / RECORD), raw = new DataView(new ArrayBuffer(count * RECORD))
    index!.read(raw, { at: 0 })
    for (let i = 0; i < count; i++) {
      const row = { time: raw.getFloat64(i * RECORD), at: raw.getFloat64(i * RECORD + 8), size: raw.getUint32(i * RECORD + 16) }
      if (row.at + row.size <= pictures!.getSize()) p.#rows.push(row)
    }
    p.#rows.sort((a, b) => a.time - b.time)
    return p
  }

  get count() { return this.#rows.length }
  get bytes() { return this.pictures.getSize() + this.index.getSize() }

  #before(t: number) {
    let lo = 0, hi = this.#rows.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.#rows[m]!.time <= t + 1e-4) lo = m + 1; else hi = m }
    return lo - 1
  }

  /** The nearest preview at or before `t`, and how far off it is. */
  async near(t: number): Promise<{ picture: ImageBitmap; time: number } | undefined> {
    const row = this.#rows[Math.max(0, this.#before(t))]
    if (!row) return undefined
    const raw = new Uint8Array(row.size)
    const kept = this.#memory.get(row.time)
    if (!kept) this.pictures.read(raw, { at: row.at })
    return { picture: await createImageBitmap(kept ?? new Blob([raw], { type: "image/jpeg" })), time: row.time }
  }

  async #save(time: number, frame: VideoFrame) {
    const g = this.#canvas.getContext("2d", { alpha: false })!, { width, height } = this.#canvas
    const { rotation } = this.source.facts
    g.save(); g.translate(width / 2, height / 2); g.rotate(rotation * Math.PI / 180)
    const [w, h] = rotation % 180 ? [height, width] : [width, height]
    g.drawImage(frame, -w / 2, -h / 2, w, h); g.restore()
    const blob = await this.#canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 })
    if (this.#closed) return
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (this.#closed) return
    const row = { time, at: this.pictures.getSize(), size: bytes.length }
    if (!this.full) {
      try {
        if (this.pictures.write(bytes, { at: row.at }) !== bytes.length) throw new DOMException("Full", "QuotaExceededError")
        const raw = new DataView(new ArrayBuffer(RECORD)); raw.setFloat64(0, time); raw.setFloat64(8, row.at); raw.setUint32(16, row.size)
        if (this.index.write(raw, { at: this.index.getSize() }) !== RECORD) throw new DOMException("Full", "QuotaExceededError")
      } catch { this.full = await makeRoom(20e6, this.name) === 0 }
    }
    if (this.full) {
      if (this.#held > 20e6) return
      this.#memory.set(time, blob); this.#held += blob.size
    }
    this.#rows.splice(this.#before(time) + 1, 0, row)
    this.made++
  }

  /** One keyframe by itself, which takes a single decoded picture however long the gaps are. */
  async #keyframe(t: number): Promise<VideoFrame | undefined> {
    const mine = this.#turn.then(async () => {
      // A keyframe decodes by itself even where decoding can't go on from it.
      return await this.#one(await this.source.key(t, "marked")).catch(() => undefined) ?? await this.#one(await this.source.key(t, "real"))
    })
    this.#turn = mine.catch(() => {})
    return mine
  }

  /** For a finger where there's no preview yet: makes the one it's at, before all others. Undefined when it's still busy with the last place. */
  async grab(t: number): Promise<boolean | undefined> {
    if (this.#grabbing) return undefined
    this.#grabbing = true
    try {
      const f = await this.#keyframe(t)
      if (!f) return false
      try { if (!this.#rows.some((r) => Math.abs(r.time - f.timestamp / 1e6) < 1e-3)) await this.#save(f.timestamp / 1e6, f) } finally { f.close() }
      return true
    } finally { this.#grabbing = false }
  }

  async #one(key: EncodedPacket | null): Promise<VideoFrame | undefined> {
    if (!key || this.#closed) return undefined
    if (!this.#decoder || this.#decoder.state === "closed") {
      this.#decoder = new VideoDecoder({ output: (f) => this.#got.push(f), error: () => {} })
      this.#decoder.configure({ ...this.source.config, optimizeForLatency: true })
    }
    this.#decoder.decode(key.toEncodedVideoChunk())
    await this.#decoder.flush()
    const f = this.#got.pop()
    for (const x of this.#got.splice(0)) x.close()
    return f
  }

  pause() { this.#paused = true }
  go() { this.#paused = false; this.#resume.resolve(); this.#resume = Promise.withResolvers() }

  /** Makes what's missing. First a rough set over the whole length, then finer and finer, so every place has something close soon. */
  async make(onProgress?: (made: number, of: number) => void): Promise<void> {
    const { length, keyframes } = this.source.facts
    const step = Math.max(1, Math.min(keyframes, length)), total = Math.ceil(length / step)
    let done = 0, lost = 0
    const has = (t: number, near: number) => { const r = this.#rows[this.#before(t)]; return r !== undefined && t - r.time < near }
    const wait = async () => { while (this.#paused && !this.#closed) await this.#resume.promise }
    for (let stride = 2 ** Math.ceil(Math.log2(total)), first = true; stride >= 1; first = false, stride /= 2) {
      for (let i = first ? 0 : stride; i < total; i += first ? stride : stride * 2) {
        await wait()
        if (this.#closed) return
        done++
        const t = Math.min(length, (i + 1) * step - 1e-3)
        const began = performance.now()
        try {
          const key = await this.source.key(t, "time")
          if (key && !has(key.timestamp, 1e-3)) {
            const f = await this.#keyframe(t)
            if (f) { try { await this.#save(f.timestamp / 1e6, f) } finally { f.close() } }
          }
        } catch (e) { if (++lost > 5) throw e }
        this.spent += performance.now() - began
        onProgress?.(done, total)
      }
    }
    // Keyframes far apart leave holes. Filling them means decoding everything the pictures in between are built on.
    if (!this.#rows.some((r, i) => (this.#rows[i + 1]?.time ?? length) - r.time > 2.5)) return
    const reader = this.source.reader(1)
    try {
      for (let t = 1; t < length; t++) {
        await wait()
        if (this.#closed) return
        if (has(t, step <= 2.5 ? 2.5 : 1)) continue
        const began = performance.now()
        const f = await reader.at(t)
        try { await this.#save(f.timestamp / 1e6, f) } finally { drop(f) }
        this.spent += performance.now() - began
        onProgress?.(total + t, total + Math.floor(length))
      }
    } finally { reader.close() }
  }

  close() {
    this.#closed = true; this.go()
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close()
    this.pictures.close(); this.index.close()
  }
}

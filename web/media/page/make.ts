// Makes a long test video on the device itself: eight seconds are encoded once and repeated in the file.

import { type Disk, Mp4 } from "../src/mp4.ts"
import { adopt, drop } from "../src/reader.ts"
import { type Film, write } from "../src/write.ts"
import { Effect } from "effect"
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from "mediabunny"
import { paint } from "./pattern.ts"

export const PIECE = 8

const beep = (first: number, count: number, rate: number): [Float32Array, Float32Array] => {
  const x = new Float32Array(count)
  for (let i = 0; i < count; i++) { const n = (first + i) % rate; if (n < rate * 0.05) x[i] = 0.5 * Math.sin(2 * Math.PI * 1000 * n / rate) }
  return [x, x.slice()]
}

export const film = (seconds: number, fps: number, width: number, height: number, print: string): Film => {
  const canvas = new OffscreenCanvas(width, height), g = canvas.getContext("2d", { alpha: false })!
  return {
    print, width, height, fps, frames: seconds * fps,
    picture: async (n) => { paint(g, n % (PIECE * fps), fps, width, height); return adopt(new VideoFrame(canvas, { timestamp: Math.round(n / fps * 1e6), duration: Math.round(1e6 / fps) })) },
    sound: async (first, count, rate) => beep(first, count, rate)
  }
}

export const long = async (dir: FileSystemDirectoryHandle, name: string, minutes: number, fps: number, codec: "avc" | "hevc", width: number, height: number, bitrate: number, signal: AbortSignal, say: (words: string) => void) => {
  const handles = async (n: string): Promise<[Disk, Disk]> => [await (await dir.getFileHandle(n, { create: true })).createSyncAccessHandle(), await (await dir.getFileHandle(`${n}.log`, { create: true })).createSyncAccessHandle()]
  const began = performance.now()
  // Three pieces, of which the middle one is repeated. That way the sound at its ends fits together.
  const [a, b] = await handles("piece.mp4")
  a.truncate(0); b.truncate(0)
  const frames = 3 * PIECE * fps
  const did = await Effect.runPromise(write(film(3 * PIECE, fps, width, height, "piece"), a, b, { codec, bitrate, onProgress: (p) => say(`Encoding picture ${p.frame} of ${frames}`) }), { signal })
  const speed = frames / fps / ((performance.now() - began) / 1000)
  const input = new Input({ source: new BlobSource(await (await dir.getFileHandle("piece.mp4")).getFile()), formats: ALL_FORMATS })
  const v = (await input.getPrimaryVideoTrack())!, s = (await input.getPrimaryAudioTrack())!
  const bytes = (d: AllowSharedBufferSource | undefined) => Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d!))
  const pictures: { data: Uint8Array; key: boolean; shown: number }[] = [], sounds: Uint8Array[] = []
  for await (const p of new EncodedPacketSink(v).packets()) { const n = Math.round(p.timestamp * fps) - PIECE * fps; if (n >= 0 && n < PIECE * fps) pictures.push({ data: p.data.slice(), key: p.type === "key", shown: n }) }
  const each = 1024, inPiece = PIECE * 48000 / each
  let k = 0
  for await (const p of new EncodedPacketSink(s).packets()) { if (k >= inPiece && k < 2 * inPiece) sounds.push(p.data.slice()); k++ }
  const heads = { print: name, width, height, fps, codec, picture: bytes((await v.getDecoderConfig())!.description), sound: { rate: 48000, each, skip: Math.round(-(await s.getFirstTimestamp()) * 48000), description: bytes((await s.getDecoderConfig())!.description) } }
  input.dispose()
  const [data, log] = await handles(name)
  const mp4 = Mp4.start(data, log, heads)
  const loops = minutes * 60 / PIECE
  const wrote = performance.now()
  try {
    for (let i = 0; i < loops; i++) {
      signal.throwIfAborted()
      let j = 0
      pictures.forEach((p, n) => {
        mp4.picture(p.data, p.key, p.shown + i * PIECE * fps)
        while (j < sounds.length && j / sounds.length < (n + 1) / pictures.length) mp4.sound(sounds[j++]!)
      })
      if (i % 10 === 0) { say(`Writing minute ${Math.round(i * PIECE / 60)} of ${minutes}`); await new Promise((r) => setTimeout(r)) }
    }
    mp4.finish()
  } catch (e) { data.close(); log.close(); await dir.removeEntry(name).catch(() => {}); throw e } finally { await dir.removeEntry(`${name}.log`).catch(() => {}); await dir.removeEntry("piece.mp4").catch(() => {}); await dir.removeEntry("piece.mp4.log").catch(() => {}) }
  return { speed, encoder: did.hardware, seconds: (performance.now() - wrote) / 1000, bytes: mp4.bytes }
}

export { drop }

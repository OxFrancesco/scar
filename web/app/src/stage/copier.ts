// The worker that makes smaller copies of large videos in a plain browser, as tools/light.sh does on a computer: the short side has 1080 pixels at most, every
// picture keeps its moment, there's a whole picture every 4, and it stands upright. They lie in the page's own storage. It lives only while it has something to do.
import { Effect, Scope, Exit } from "effect"
import { EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, StreamTarget, type StreamTargetChunk } from "mediabunny"
import { fail } from "../../../media/src/errors.ts"
import { drop } from "../../../media/src/reader.ts"
import { open } from "../../../media/src/source.ts"
import { pictureSettings } from "../../../media/src/write.ts"
import { answer, type CopierCalls } from "./protocol.ts"

const EVEN = (x: number) => Math.max(16, Math.round(x / 2) * 2), GROUP = 4
let resting = false, wake = Promise.withResolvers<void>()

answer<CopierCalls>({
  rest: ({ on }) => { resting = on; if (!on) { wake.resolve(); wake = Promise.withResolvers() } },
  copy: async ({ file, name }, signal, say) => {
    const scope = Effect.runSync(Scope.make()), dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("light", { create: true }); let data: FileSystemSyncAccessHandle | undefined, encoder: VideoEncoder | undefined, output: Output | undefined, done = false
    try {
      const source = await Effect.runPromise(Effect.provideService(open(file), Scope.Scope, scope)), f = source.facts, k = Math.min(1, 1080 / Math.min(f.width, f.height)), w = EVEN(f.width * k), h = EVEN(f.height * k), fps = Math.min(60, Math.max(1, Math.round(f.fps)))
      // What a browser makes of high dynamic range on the way isn't what an export has.
      if (!f.playable || f.hdr) throw fail("codec", "There's no smaller copy of this one")
      const bitrate = Math.min(24e6, Math.round(w * h * fps * 0.16)), need = bitrate / 8 * f.length * 1.1 + 5e6, room = await navigator.storage.estimate(), config = await pictureSettings("avc", w, h, fps, bitrate)
      if (!config) throw fail("encoder", "This browser can't write one"); if ((room.quota ?? 0) - (room.usage ?? 0) < need + 1e9) throw fail("disk full", "There's too little room for a smaller copy")
      data = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle(); data.truncate(0); const disk = data
      output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write(c) { if (disk.write(c.data as Uint8Array<ArrayBuffer>, { at: c.position }) !== c.data.byteLength) throw fail("disk full", "There's no room left") } }), { chunked: true }) })
      const track = new EncodedVideoPacketSource("avc"); output.addVideoTrack(track); await output.start()
      let broken: unknown, meta: EncodedVideoChunkMetadata | undefined, writing: Promise<void> = Promise.resolve(), waiting = 0, stir = Promise.withResolvers<void>(); const move = () => { stir.resolve(); stir = Promise.withResolvers() }
      encoder = new VideoEncoder({ error: (e) => { broken = e; move() }, output: (c, m) => { const p = EncodedPacket.fromEncodedChunk(c), first = meta ? undefined : meta = m; writing = writing.then(() => track.add(p, first)).catch((e) => { broken ??= e }); waiting--; move() } }); encoder.ondequeue = move; encoder.configure(config)
      const sheet = new OffscreenCanvas(w, h), pen = sheet.getContext("2d", { alpha: false, desynchronized: true })!, playing = source.play(0, 6); pen.imageSmoothingQuality = "medium"
      try {
        let x: VideoFrame | undefined = await playing.first(), n = 0, told = 0; const [a, b] = f.rotation % 180 ? [h, w] : [w, h]
        while (x) {
          try {
            while (resting && !signal.aborted) await Promise.race([wake.promise, new Promise((r) => setTimeout(r, 500))]); signal.throwIfAborted(); if (broken !== undefined) throw broken
            pen.setTransform(1, 0, 0, 1, w / 2, h / 2); pen.rotate(f.rotation * Math.PI / 180); pen.drawImage(x, -a / 2, -b / 2, a, b)
            const y = new VideoFrame(sheet, { timestamp: x.timestamp, ...(x.duration ? { duration: x.duration } : {}) }); waiting++; encoder.encode(y, { keyFrame: n % GROUP === 0 }); y.close(); n++
            if (x.timestamp / 1e6 > told + 1) { told = x.timestamp / 1e6; say(Math.min(1, told / f.length)) }
          } finally { drop(x) }
          for (let i = 0; (encoder.encodeQueueSize > 3 || waiting > 8) && i < 20; i++) await Promise.race([stir.promise, new Promise((r) => setTimeout(r, 100))])
          x = await playing.next(signal)
        }
        if (playing.failed()) throw fail("decoder", "Its pictures can't be read to the end")
      } finally { playing.close() }
      await encoder.flush(); await writing; if (broken !== undefined) throw broken; await output.finalize(); output = undefined; disk.flush(); disk.close(); data = undefined
      // The mark comes last, so half a copy never passes for one.
      const mark = await (await dir.getFileHandle(`${name}.ok`, { create: true })).createSyncAccessHandle(); mark.close(); done = true; return { bytes: (await (await dir.getFileHandle(name)).getFile()).size }
    } finally {
      if (encoder && encoder.state !== "closed") encoder.close(); if (output) await Promise.race([output.cancel().catch(() => {}), new Promise((r) => setTimeout(r, 500))])
      try { data?.close() } catch { /* it's closed */ } if (!done) await dir.removeEntry(name).catch(() => {}); await Effect.runPromise(Scope.close(scope, Exit.void))
    }
  },
})

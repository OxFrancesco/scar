// Asks a browser which of a file's keyframes its decoder starts at, and how many pictures go in before the first comes out.
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from "mediabunny"

Object.assign(globalThis, { keys: async (file: File, places: number[], skip: string) => {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }), v = (await input.getPrimaryVideoTrack())!, sink = new EncodedPacketSink(v), config = (await v.getDecoderConfig())!
  const out: unknown[] = []
  for (const t of places) {
    const key = (await sink.getKeyPacket(t))!, real = await v.determinePacketType(key)
    let error = "", first: number | undefined, fed = 0
    const came: number[] = []
    const d = new VideoDecoder({ output: (f) => { came.push(Math.round(f.timestamp / 1e3)); first ??= fed; f.close() }, error: (e) => { error = `${e.name}: ${e.message}` } })
    d.configure(config)
    if (skip.startsWith("prime") && real === "delta") { const idr = (await sink.getFirstKeyPacket())!; d.decode(idr.clone({ timestamp: key.timestamp - 100 }).toEncodedVideoChunk()) }
    try { let p: typeof key | null = key; for (; p && fed < 60 && !error; p = await sink.getNextPacket(p)) { const early = p.timestamp < key.timestamp, n = p.data[4]! ; if (early && (skip.endsWith("all") || skip === "unneeded" && (n & 0x60) === 0)) continue; d.decode((skip.startsWith("prime") && real === "delta" ? p.clone({ type: "delta" }) : p).toEncodedVideoChunk()); fed++; await new Promise((r) => setTimeout(r, 15)) } await d.flush() } catch (e) { error ||= String(e) }
    out.push({ t, key: Math.round(key.timestamp * 1000), real, first, came: came.slice(0, 4), count: came.length, error })
    if (d.state !== "closed") d.close()
  }
  return out
} })

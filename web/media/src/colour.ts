// What a file says about its colours, for the decoder. The container comes first. Where it says nothing, the video's own header does.

import { coloursOf } from "../../core/colour.ts"

const MATRIX: Readonly<Record<number, VideoMatrixCoefficients>> = { 0: "rgb", 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020-ncl" as VideoMatrixCoefficients }
const PRIMARIES: Readonly<Record<number, VideoColorPrimaries>> = { 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020" as VideoColorPrimaries, 12: "smpte432" as VideoColorPrimaries }
const TRANSFER: Readonly<Record<number, VideoTransferCharacteristics>> = { 1: "bt709", 6: "smpte170m", 13: "iec61966-2-1", 14: "bt709", 15: "bt709", 16: "pq" as VideoTransferCharacteristics, 18: "hlg" as VideoTransferCharacteristics }

export const colours = (codec: string | null, config: VideoDecoderConfig, height: number): VideoColorSpaceInit | undefined => {
  // Some files name the matrix of Rec. 709 and leave out the rest. An encoder would say nothing then, and something else of the pictures that are drawn.
  const c = config.colorSpace; if (c?.matrix === "bt709") return { ...c, primaries: c.primaries ?? "bt709", transfer: c.transfer ?? "bt709", fullRange: c.fullRange ?? false }
  if (c?.matrix) return c
  const d = config.description, bytes = d && (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d))
  if (codec === "avc") return coloursOf(bytes, height)
  if (codec !== "hevc") return config.colorSpace
  const plain: VideoColorSpaceInit = { matrix: height < 720 ? "smpte170m" : "bt709", primaries: "bt709", transfer: "bt709", fullRange: false }
  try {
    const said = bytes && spoken(header(bytes))
    if (!said) return plain
    return { fullRange: said.full, matrix: MATRIX[said.matrix] ?? plain.matrix!, primaries: PRIMARIES[said.primaries] ?? plain.primaries!, transfer: TRANSFER[said.transfer] ?? plain.transfer! }
  } catch { return plain }
}

/** The sequence parameter set out of an hvcC box. */
const header = (d: Uint8Array): Uint8Array => {
  const u16 = (i: number) => d[i]! << 8 | d[i + 1]!
  for (let a = 0, i = 23; a < d[22]!; a++) {
    const type = d[i]! & 63, count = u16(i + 1)
    i += 3
    for (let n = 0; n < count; n++) { const size = u16(i); if (type === 33) return d.subarray(i + 2, i + 2 + size); i += 2 + size }
  }
  throw new Error("no header")
}

/** Reads it as far as its colours (H.265, 7.3.2.2.1 and E.2.1). */
const spoken = (nal: Uint8Array) => {
  const b: number[] = []
  for (let i = 2; i < nal.length; i++) if (!(i > 3 && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0)) b.push(nal[i]!)
  let at = 0
  const bit = () => { if (at >= b.length * 8) throw new Error("too short"); const v = b[at >> 3]! >> (7 - (at & 7)) & 1; at++; return v }
  const bits = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + bit(); return v }
  const ue = () => { let n = 0; while (!bit()) if (++n > 32) throw new Error("not a number"); return 2 ** n - 1 + bits(n) }
  const times = (n: number, run: (i: number) => void) => { for (let i = 0; i < n; i++) run(i) }
  bits(4); const layers = bits(3); bit()
  // Profile and level, also of each lower layer.
  bits(96)
  const has = Array.from({ length: layers }, () => [bit(), bit()] as const)
  if (layers > 0) bits(2 * (8 - layers))
  for (const [profile, level] of has) { if (profile) bits(88); if (level) bits(8) }
  ue(); if (ue() === 3) bit()
  ue(); ue(); if (bit()) times(4, ue)
  ue(); ue(); const order = ue() + 4
  times(bit() ? layers + 1 : 1, () => { ue(); ue(); ue() })
  times(6, ue)
  if (bit() && bit()) {
    for (let size = 0; size < 4; size++) for (let m = 0; m < 6; m += size === 3 ? 3 : 1) {
      if (!bit()) ue()
      else { if (size > 1) ue(); times(Math.min(64, 1 << (4 + (size << 1))), ue) }
    }
  }
  bit(); bit(); if (bit()) { bits(8); ue(); ue(); bit() }
  // Sets of pictures that others are built on. A set can be written as the difference from the one before.
  const sets: number[] = []
  times(ue(), (i) => {
    if (i > 0 && bit()) {
      bit(); ue()
      let n = 0
      times(sets[i - 1]! + 1, () => { const used = bit(); if (used || bit()) n++ })
      sets.push(n)
    } else { const n = ue() + ue(); times(n, () => { ue(); bit() }); sets.push(n) }
  })
  if (bit()) times(ue(), () => { bits(order); bit() })
  bit(); bit()
  if (!bit()) return undefined
  if (bit() && bits(8) === 255) bits(32)
  if (bit()) bit()
  if (!bit()) return undefined
  bits(3)
  const full = bit() === 1
  return bit() ? { full, primaries: bits(8), transfer: bits(8), matrix: bits(8) } : { full, primaries: 2, transfer: 2, matrix: 2 }
}

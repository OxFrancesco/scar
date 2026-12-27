// What an H.264 file says about its colours. Browsers only believe the container, and many files say it nowhere but in the video itself. Without this,
// full-range footage comes out too harsh and older small footage with the wrong greens. Give the answer to the decoder as `colorSpace` in its settings.

const MATRIX: Readonly<Record<number, string>> = { 0: "rgb", 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020-ncl" }
const PRIMARIES: Readonly<Record<number, string>> = { 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020", 12: "smpte432" }
const TRANSFER: Readonly<Record<number, string>> = { 1: "bt709", 6: "smpte170m", 8: "linear", 13: "iec61966-2-1", 16: "pq", 18: "hlg" }

/** `avcc` is the decoder's `description`. Where the file says nothing, footage under 720 lines is BT.601 and the rest BT.709, as in a render. */
export const coloursOf = (avcc: Uint8Array | undefined, height: number): VideoColorSpaceInit => {
  const old = height < 720
  const o: VideoColorSpaceInit = { matrix: old ? "smpte170m" : "bt709", primaries: "bt709", transfer: "bt709", fullRange: false }
  try {
    const said = avcc && avcc[0] === 1 && (avcc[5]! & 31) > 0 ? spoken(avcc.subarray(8, 8 + (avcc[6]! << 8 | avcc[7]!))) : undefined
    if (!said) return o
    o.fullRange = said.full
    if (said.matrix !== undefined && MATRIX[said.matrix]) o.matrix = MATRIX[said.matrix] as VideoMatrixCoefficients
    if (said.transfer !== undefined && TRANSFER[said.transfer]) o.transfer = TRANSFER[said.transfer] as VideoTransferCharacteristics
    if (said.primaries !== undefined && PRIMARIES[said.primaries]) o.primaries = PRIMARIES[said.primaries] as VideoColorPrimaries
  } catch { /* a header this doesn't understand says nothing */ }
  return o
}

/** Reads a sequence parameter set as far as its colours (H.264, 7.3.2.1.1 and E.1.1). */
const spoken = (nal: Uint8Array) => {
  const b: Array<number> = []
  for (let i = 1; i < nal.length; i++) if (!(nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0)) b.push(nal[i]!)
  let at = 0
  const bit = () => { if (at >= b.length * 8) throw new Error("too short"); const v = b[at >> 3]! >> (7 - (at & 7)) & 1; at++; return v }
  const bits = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + bit(); return v }
  const ue = () => { let n = 0; while (!bit()) if (++n > 32) throw new Error("not a number"); return 2 ** n - 1 + bits(n) }
  const se = () => { const v = ue(); return v % 2 ? (v + 1) / 2 : -v / 2 }
  const profile = bits(8)
  bits(16); ue()
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
    const chroma = ue()
    if (chroma === 3) bit()
    ue(); ue(); bit()
    if (bit()) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (bit()) { let last = 8, next = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last } }
  }
  ue()
  const order = ue()
  if (order === 0) ue()
  else if (order === 1) { bit(); se(); se(); const n = ue(); for (let i = 0; i < n; i++) se() }
  ue(); bit(); ue(); ue()
  if (!bit()) bit()
  bit()
  if (bit()) { ue(); ue(); ue(); ue() }
  if (!bit()) return undefined
  if (bit() && bits(8) === 255) bits(32)
  if (bit()) bit()
  if (!bit()) return undefined
  bits(3)
  const full = bit() === 1
  return bit() ? { full, primaries: bits(8), transfer: bits(8), matrix: bits(8) } : { full, primaries: undefined, transfer: undefined, matrix: undefined }
}

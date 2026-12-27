// What the first bytes of a compressed picture say about it. Only H.264 and HEVC in MP4 or Matroska form (sizes before each part).

export interface Bits {
  /** Whether no other picture is built on this one, so a decoder can go without it. */
  readonly unneeded: (data: Uint8Array) => boolean
  /** HEVC pictures that lean on a picture from before the last keyframe. After a jump they can't be decoded. */
  readonly leaning: (data: Uint8Array) => boolean
}

const never: Bits = { unneeded: () => false, leaning: () => false }

const each = (data: Uint8Array, sizeBytes: number, see: (at: number) => boolean | undefined): boolean => {
  for (let i = 0; i + sizeBytes < data.length;) {
    let size = 0
    for (let k = 0; k < sizeBytes; k++) size = size * 256 + data[i + k]!
    const said = see(i + sizeBytes)
    if (said !== undefined) return said
    i += sizeBytes + size
  }
  return false
}

export const bits = (codec: string | null, description: AllowSharedBufferSource | undefined): Bits => {
  if (!description) return never
  const d = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description)
  if (codec === "avc") {
    const n = (d[4]! & 3) + 1
    // Types 1 to 5 hold the picture. The two bits before the type are 0 when nothing refers to it.
    return { leaning: () => false, unneeded: (p) => each(p, n, (i) => (p[i]! & 31) >= 1 && (p[i]! & 31) <= 5 ? (p[i]! & 0x60) === 0 : undefined) }
  }
  if (codec === "hevc") {
    const n = (d[21]! & 3) + 1, layers = Math.max(1, (d[21]! >> 3) & 7)
    const type = (p: Uint8Array, i: number) => (p[i]! >> 1) & 63
    return {
      leaning: (p) => each(p, n, (i) => type(p, i) < 32 ? type(p, i) === 8 || type(p, i) === 9 : undefined),
      // Even types below 16 aren't used within their own layer. Only the top layer has nobody above it who could use them.
      unneeded: (p) => each(p, n, (i) => type(p, i) < 32 ? type(p, i) < 16 && type(p, i) % 2 === 0 && (p[i + 1]! & 7) >= layers : undefined)
    }
  }
  return never
}

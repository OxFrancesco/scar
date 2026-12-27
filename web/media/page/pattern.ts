// The frame number in test pictures: 14 black or white boxes between a white and a black one, at the places tools/make-files.sh draws them.
// All sizes are for 3840 by 2160 and scale with the picture.

const X = 180, Y = 80, W = 1920, H = 160

export const paint = (g: OffscreenCanvasRenderingContext2D, n: number, fps: number, width: number, height: number) => {
  const box = (x: number, y: number, w: number, h: number, color: string) => { g.fillStyle = color; g.fillRect(x, y, w, h) }
  g.save(); g.scale(width / 3840, height / 2160)
  const t = n / fps
  for (let i = 0; i < 16; i++) box(i * 240, 0, 240, 2160, `hsl(${(i * 22 + t * 45) % 360} 60% 50%)`)
  for (let i = 0; i < 24; i++) box((i * 397 + t * (120 + i * 31)) % 3840, 300 + i * 75, 320, 60, `hsl(${i * 15} 70% 40%)`)
  box(X, Y, W, H, "#808080"); box(200, 100, 100, 120, "#fff"); box(320, 100, 100, 120, "#000")
  for (let i = 0; i < 14; i++) box(440 + i * 116, 100, 116, 120, n >> i & 1 ? "#fff" : "#000")
  if (n % fps < fps / 10) box(1600, 400, 640, 360, "#fff")
  box(1500, 1000, 840, 360, "#000")
  g.fillStyle = "#fff"; g.font = "300px sans-serif"; g.textBaseline = "top"; g.fillText(String(n), 1530, 1030)
  g.restore()
}

let eye: OffscreenCanvasRenderingContext2D | undefined
/** The number in a picture, or undefined when it has none. */
export const read = async (f: VideoFrame): Promise<number | undefined> => await copied(f) ?? seen(f)

const number = (at: (x: number) => number, contrast: number) => {
  const white = at(250), black = at(370)
  if (white - black < contrast) return undefined
  let n = 0
  for (let i = 0; i < 14; i++) if (at(498 + i * 116) > (white + black) / 2) n |= 1 << i
  return n
}

/** Straight from the decoder's memory. WebKit on Linux draws some frames wrong, though they are right in memory. */
const copied = async (f: VideoFrame) => {
  if (!f.format) return undefined
  const s = f.visibleRect!.width / 3840, rect = { x: X * s, y: (Y + H / 2) * s, width: W * s, height: 2 }, deep = /P1[02]/.test(f.format), rgb = /^(RGB|BGR)/.test(f.format)
  try {
    const raw = new Uint8Array(f.allocationSize({ rect })), [first] = await f.copyTo(raw, { rect })
    const each = rgb ? 4 : deep ? 2 : 1, v = new DataView(raw.buffer)
    return number((x) => { const i = first!.offset + Math.round((x - X) * s) * each; return deep ? v.getUint16(i, true) : raw[rgb ? i + 1 : i]! }, 100)
  } catch { return undefined }
}

const seen = (f: VideoFrame): number | undefined => {
  eye ??= new OffscreenCanvas(W / 8, H / 8).getContext("2d", { willReadFrequently: true })!
  const r = f.visibleRect!, sx = r.width / 3840, sy = r.height / 2160
  eye.drawImage(f, X * sx, Y * sy, W * sx, H * sy, 0, 0, W / 8, H / 8)
  const px = eye.getImageData(0, 10, W / 8, 1).data
  const at = (x: number) => px[Math.round((x - X) / 8) * 4 + 1]!
  return number(at, 100)
}

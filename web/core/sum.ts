// What a file is, whatever it's called and wherever it lies: its size and a sum over its content. `edit/known.blood` makes the same one.

/** An entry of the timeline's `files`. `name` is what the file was called when it came in. */
export interface Known { readonly sum: string; readonly size: number; readonly name: string }

const BLOCK = 65536, BLOCKS = 64

/** Reads 4 MB at most, spread evenly over the file, so it takes a moment for any length. */
export const sumOf = async (file: Blob, name = file instanceof File ? file.name : ""): Promise<Known> => {
  const size = file.size, head = new TextEncoder().encode(`${size}\n`)
  const parts = size <= BLOCK * BLOCKS ? [file] : Array.from({ length: BLOCKS }, (_, k) => { const at = Math.floor(k * (size - BLOCK) / (BLOCKS - 1)); return file.slice(at, at + BLOCK) })
  const all = await new Blob([head, ...parts]).arrayBuffer()
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", all)).subarray(0, 16)
  return { sum: `s1-${Array.from(sum, (x) => x.toString(16).padStart(2, "0")).join("")}`, size, name }
}

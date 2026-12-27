// Where a file's bytes come from: the file itself, or an address that answers for parts of it, as `scar edit` does on a PC.

import { BlobSource, UrlSource } from "mediabunny"
import { fail } from "./errors.ts"

export interface Remote { readonly url: string; readonly headers?: Readonly<Record<string, string>>; readonly size: number; readonly name?: string }
export type Footage = Blob | Remote

export const nameOf = (f: Footage) => f instanceof Blob ? f instanceof File ? f.name : "video" : f.name ?? f.url

/** The bytes from `start` up to `end`. */
export const part = async (f: Footage, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> => {
  if (f instanceof Blob) return new Uint8Array(await f.slice(start, end).arrayBuffer())
  const to = Math.min(end, f.size), r = await fetch(f.url, { headers: { ...f.headers, range: `bytes=${start}-${to - 1}` } })
  if (r.status !== 206) throw fail("unreadable", r.status === 404 ? "This file isn't where it was" : `The computer didn't hand over the file (${r.status})`)
  return new Uint8Array(await r.arrayBuffer())
}

/** For reading pictures, which looks ahead. */
export const stream = (f: Footage) => f instanceof Blob ? new BlobSource(f, { maxCacheSize: 8 * 2 ** 20 }) : new UrlSource(f.url, { maxCacheSize: 16 * 2 ** 20, ...(f.headers ? { requestInit: { headers: { ...f.headers } } } : {}) })

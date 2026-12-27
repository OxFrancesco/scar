// Everything the page asks of what stands behind it. `pretend.ts` answers now, with drawn footage. The same questions go
// to web/core (the timeline and what each frame shows) and web/media (files, pictures, sound, export) when they come in.
import type { Recording } from "./recordings";
import type { Timeline } from "./document";
import type { State } from "./project";

type G = CanvasRenderingContext2D;
export type Box = { id: string; x: number; y: number; w: number; h: number };
export type Side = { src: number; zoom: number } | null;
export interface Video { readonly id: string; readonly name: string; readonly when: string; readonly length: number; /** Draws its picture for the list. */ readonly poster: (g: G, w: number, h: number) => void }
export interface Opened {
  readonly name: string; readonly doc: Timeline; readonly recordings: readonly Recording[];
  /** Calls back with how many words are known so far, and with Infinity at the end. Left out when they're known already. */
  readonly listen?: (heard: (words: number) => void) => () => void;
}
export interface Behind {
  readonly videos: () => readonly Video[];
  /** One of the videos above, or a new file. */
  readonly open: (id: string) => Opened;
  /** A small picture close to this moment, at once. For the timeline's lanes and quick scrubbing. */
  readonly small: (s: number) => CanvasImageSource & { width: number; height: number };
  /** The finished picture at `t`. Answers with where captions and layers ended up, to tap them and to outline the chosen one. */
  readonly frame: (g: G, w: number, h: number, s: State, t: number, chosen: string | null, edge: [string, string]) => readonly Box[];
  /** Both sides of a cut beside each other, the one that isn't moving in the shade. */
  readonly sides: (g: G, w: number, h: number, a: Side, b: Side, moving: 0 | 1, shade: string) => void;
  readonly layer: (g: G, w: number, h: number, name: string) => void;
  readonly export: (s: State, on: (part: number, draw: (g: G, w: number, h: number) => void) => void) => () => void;
}
export let behind: Behind;
export const use = (b: Behind) => { behind = b; };

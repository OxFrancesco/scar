// Scar's own icons, on the design system's grid: 24 by 24, 1.75 stroke, round ends, three layers. `body` is the closed shapes (the only
// ones tinted), `lines` the open strokes, `detail` the part that turns coral in the accent style.
import type { Html } from "effect/ui/html"

type Shape = readonly ["path" | "rect" | "circle", Readonly<Record<string, string>>]
interface Layers { readonly body?: ReadonlyArray<Shape>; readonly lines?: ReadonlyArray<Shape>; readonly detail?: ReadonlyArray<Shape> }
const ICONS = {
  play: {"body": [["path", {"d": "M7.5 5.6v12.8a1 1 0 0 0 1.53.85l10.1-6.4a1 1 0 0 0 0-1.7L9.03 4.75A1 1 0 0 0 7.5 5.6Z"}]]},
  pause: {"body": [["rect", {"x": "5.75", "y": "4.75", "width": "4", "height": "14.5", "rx": "1.25"}], ["rect", {"x": "14.25", "y": "4.75", "width": "4", "height": "14.5", "rx": "1.25"}]]},
  split: {"body": [["rect", {"x": "3.5", "y": "6.5", "width": "5.5", "height": "11", "rx": "1.75"}], ["rect", {"x": "15", "y": "6.5", "width": "5.5", "height": "11", "rx": "1.75"}]], "detail": [["path", {"d": "M12 3.5v17"}]]},
  bin: {"body": [["path", {"d": "m6.25 7.25.85 11.15a1.9 1.9 0 0 0 1.9 1.75h6a1.9 1.9 0 0 0 1.9-1.75l.85-11.15"}]], "lines": [["path", {"d": "M4 7.25h16M9 7V5.25C9 4.5 9.5 4 10.25 4h3.5C14.5 4 15 4.5 15 5.25V7"}]], "detail": [["path", {"d": "M12 11v5"}]]},
  undo: {"lines": [["path", {"d": "M8.5 4.5l-4 4 4 4"}]], "detail": [["path", {"d": "M4.5 8.5h9.25a5.25 5.25 0 0 1 0 10.5H8.5"}]]},
  redo: {"lines": [["path", {"d": "m15.5 4.5 4 4-4 4"}]], "detail": [["path", {"d": "M19.5 8.5h-9.25a5.25 5.25 0 0 0 0 10.5h5.25"}]]},
  title: {"detail": [["path", {"d": "M8.5 9h7M12 9v6.25"}]], "body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]]},
  captions: {"lines": [["path", {"d": "M7.25 11h2.5M12.5 11h4.25"}]], "detail": [["path", {"d": "M7.25 15h5M15 15h1.75"}]], "body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]]},
  picture: {"lines": [["path", {"d": "m4.25 16.75 4-4.25 3.5 3.5 2.5-2.5 5.25 4.75"}]], "detail": [["circle", {"cx": "15.25", "cy": "9", "r": "1.5", "fill": "currentColor", "stroke": "none"}]], "body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]]},
  sound: {"lines": [["path", {"d": "M4.5 10.5v3M8.25 7.5v9M15.75 8.5v7M19.5 10.5v3"}]], "detail": [["path", {"d": "M12 4.5v15"}]]},
  cut: {"body": [["circle", {"cx": "6.75", "cy": "7", "r": "2.5"}], ["circle", {"cx": "6.75", "cy": "17", "r": "2.5"}]], "lines": [["path", {"d": "m8.9 8.4 10.6 8.1M8.9 15.6l3.2-2.45"}]], "detail": [["path", {"d": "m15 10.95 4.5-3.45"}]]},
  zoom: {"body": [["circle", {"cx": "10.75", "cy": "10.75", "r": "6.25"}]], "lines": [["path", {"d": "m15.5 15.5 4.25 4.25"}]], "detail": [["path", {"d": "M10.75 8.25v5M8.25 10.75h5"}]]},
  add: {"detail": [["path", {"d": "M12 8.75v6.5M8.75 12h6.5"}]], "body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]]},
  close: {"lines": [["path", {"d": "m6.5 6.5 11 11M17.5 6.5l-11 11"}]]},
  done: {"lines": [["path", {"d": "m5.5 12.5 4.25 4.25L18.5 7.5"}]]},
  back: {"lines": [["path", {"d": "M14.5 5.5 8 12l6.5 6.5"}]]},
  edit: {"body": [["path", {"d": "M5 15.25 15.6 4.65a1.9 1.9 0 0 1 2.7 0l1.05 1.05a1.9 1.9 0 0 1 0 2.7L8.75 19l-4.5.75Z"}]], "detail": [["path", {"d": "m13.5 6.75 3.75 3.75"}]]},
  restore: {"lines": [["path", {"d": "M4.5 13.5v3.75a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V13.5"}]], "detail": [["path", {"d": "M12 15V4.5M8 8.5l4-4 4 4"}]]},
  grip: {"lines": [["path", {"d": "M5 8h14M5 12h14M5 16h14"}]]},
  words: {"body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]], "lines": [["path", {"d": "M7.5 9.5h9M7.5 14.5h3"}]], "detail": [["path", {"d": "M13.5 14.5h3"}]]},
  video: {"body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]], "detail": [["path", {"d": "M10.5 9.25v5.5l4.5-2.75Z"}]]},
  music: {"body": [["circle", {"cx": "7.25", "cy": "16.75", "r": "2.5"}], ["circle", {"cx": "16.75", "cy": "14.75", "r": "2.5"}]], "lines": [["path", {"d": "M9.75 16.75V7l9.5-2v9.75"}]], "detail": [["path", {"d": "M9.75 10.25l9.5-2"}]]},
  record: {"body": [["circle", {"cx": "12", "cy": "12", "r": "7.75"}]], "detail": [["circle", {"cx": "12", "cy": "12", "r": "3.25", "fill": "currentColor", "stroke": "none"}]]},
  stop: {"body": [["rect", {"x": "6.25", "y": "6.25", "width": "11.5", "height": "11.5", "rx": "2.25"}]]},
  share: {"body": [["path", {"d": "M8 10.5H6.75A2 2 0 0 0 4.75 12.5v5.25a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2V12.5a2 2 0 0 0-2-2H16"}]], "detail": [["path", {"d": "M12 14.5V4M8.5 7.25 12 4l3.5 3.25"}]]},
  arrow: {"body": [["path", {"d": "M6.25 4.5v13.2l3.6-3.3 2.35 5.1 2.6-1.2-2.35-5 4.8-.5Z"}]]},
  trim: {"lines": [["path", {"d": "M8.5 5H5v14h3.5M15.5 5H19v14h-3.5"}]], "detail": [["path", {"d": "M12 3.5v17"}]]},
  blade: {"body": [["path", {"d": "M4.25 8.25h15.5v7.5H4.25Z"}]], "detail": [["path", {"d": "M8 12h2.5M13.5 12H16"}]], "lines": [["path", {"d": "M12 8.25v1.5M12 14.25v1.5"}]]},
  magnet: {"body": [["path", {"d": "M5 5.5v6.75a7 7 0 0 0 14 0V5.5h-4.25v6.75a2.75 2.75 0 0 1-5.5 0V5.5Z"}]], "detail": [["path", {"d": "M5 9h4.25M14.75 9H19"}]]},
  link: {"lines": [["path", {"d": "M10 7.5H7.75a4.5 4.5 0 0 0 0 9H10M14 7.5h2.25a4.5 4.5 0 0 1 0 9H14"}]], "detail": [["path", {"d": "M8.75 12h6.5"}]]},
  lock: {"body": [["rect", {"x": "5.25", "y": "10.75", "width": "13.5", "height": "9", "rx": "2.25"}]], "lines": [["path", {"d": "M8.25 10.5V8a3.75 3.75 0 0 1 7.5 0v2.5"}]], "detail": [["path", {"d": "M12 14v2.5"}]]},
  open: {"body": [["rect", {"x": "5.25", "y": "10.75", "width": "13.5", "height": "9", "rx": "2.25"}]], "lines": [["path", {"d": "M8.25 10.5V7.25a3.75 3.75 0 0 1 7.2-1.5"}]]},
  eye: {"body": [["path", {"d": "M3.75 12S6.75 6.25 12 6.25 20.25 12 20.25 12 17.25 17.75 12 17.75 3.75 12 3.75 12Z"}]], "detail": [["circle", {"cx": "12", "cy": "12", "r": "2.25"}]]},
  hidden: {"body": [["path", {"d": "M3.75 12S6.75 6.25 12 6.25 20.25 12 20.25 12 17.25 17.75 12 17.75 3.75 12 3.75 12Z"}]], "detail": [["path", {"d": "M5 19 19 5"}]]},
  auto: {"lines": [["path", {"d": "M4.5 12H17M12.5 7.25 17.25 12l-4.75 4.75"}]], "detail": [["path", {"d": "M20 6.5v11"}]]},
  search: {"body": [["circle", {"cx": "10.75", "cy": "10.75", "r": "6.25"}]], "detail": [["path", {"d": "m15.5 15.5 4.25 4.25"}]]},
  grid: {"body": [["rect", {"x": "4.25", "y": "4.25", "width": "6.5", "height": "6.5", "rx": "1.75"}], ["rect", {"x": "13.25", "y": "4.25", "width": "6.5", "height": "6.5", "rx": "1.75"}], ["rect", {"x": "4.25", "y": "13.25", "width": "6.5", "height": "6.5", "rx": "1.75"}]], "detail": [["rect", {"x": "13.25", "y": "13.25", "width": "6.5", "height": "6.5", "rx": "1.75"}]]},
  rows: {"body": [["rect", {"x": "4", "y": "5", "width": "4.5", "height": "4", "rx": "1.25"}], ["rect", {"x": "4", "y": "15", "width": "4.5", "height": "4", "rx": "1.25"}]], "lines": [["path", {"d": "M12 7h8"}]], "detail": [["path", {"d": "M12 17h8"}]]},
  sort: {"lines": [["path", {"d": "M5 7.5h14M5 12h9.5"}]], "detail": [["path", {"d": "M5 16.5h5"}]]},
  folder: {"body": [["path", {"d": "M3.75 7.5a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.5.68l1 1.14a2 2 0 0 0 1.5.68h4.9a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2Z"}]]},
  bin_new: {"body": [["path", {"d": "M3.75 7.5a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.5.68l1 1.14a2 2 0 0 0 1.5.68h4.9a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2Z"}]], "detail": [["path", {"d": "M12 10.75v5M9.5 13.25h5"}]]},
  bring: {"lines": [["path", {"d": "M4.5 14v3.25a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V14"}]], "detail": [["path", {"d": "M12 4.5V15M8 11l4 4 4-4"}]]},
  more: {"body": [["circle", {"cx": "5.5", "cy": "12", "r": "0.9", "fill": "currentColor"}], ["circle", {"cx": "18.5", "cy": "12", "r": "0.9", "fill": "currentColor"}]], "detail": [["circle", {"cx": "12", "cy": "12", "r": "0.9", "fill": "currentColor"}]]},
  mark_in: {"lines": [["path", {"d": "M9.5 5h-2A1.5 1.5 0 0 0 6 6.5v11A1.5 1.5 0 0 0 7.5 19h2"}]], "detail": [["path", {"d": "M19 12h-8.5M14 8.5 10.5 12l3.5 3.5"}]]},
  mark_out: {"lines": [["path", {"d": "M14.5 5h2A1.5 1.5 0 0 1 18 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-2"}]], "detail": [["path", {"d": "M5 12h8.5M10 8.5l3.5 3.5-3.5 3.5"}]]},
  insert: {"body": [["rect", {"x": "3.5", "y": "13", "width": "5.5", "height": "7", "rx": "1.75"}], ["rect", {"x": "15", "y": "13", "width": "5.5", "height": "7", "rx": "1.75"}]], "detail": [["path", {"d": "M12 3.75v13M8.75 13.5 12 16.75l3.25-3.25"}]]},
  overwrite: {"body": [["rect", {"x": "3.5", "y": "14", "width": "17", "height": "6", "rx": "1.75"}]], "detail": [["path", {"d": "M12 3.75v7M8.75 7.75 12 11l3.25-3.25"}]]},
  replace: {"body": [["rect", {"x": "3.5", "y": "14", "width": "17", "height": "6", "rx": "1.75"}]], "lines": [["path", {"d": "M17.5 8.25h-11l2.5 2.5"}]], "detail": [["path", {"d": "M6.5 5.25h11L15 2.75"}]]},
  top: {"body": [["rect", {"x": "3.5", "y": "14", "width": "17", "height": "6", "rx": "1.75"}]], "detail": [["rect", {"x": "7.5", "y": "4.5", "width": "9", "height": "6", "rx": "1.75"}]]},
  ripple: {"body": [["rect", {"x": "3.5", "y": "13", "width": "8", "height": "7", "rx": "1.75"}]], "lines": [["path", {"d": "M7.5 3.75v6M5 7.25l2.5 2.5 2.5-2.5"}]], "detail": [["path", {"d": "M14.5 16.5h6M18 14l2.5 2.5L18 19"}]]},
  fill: {"body": [["rect", {"x": "3.5", "y": "6.5", "width": "17", "height": "11", "rx": "2.25"}]], "detail": [["path", {"d": "M7.25 12h9.5M9.25 10l-2 2 2 2M14.75 10l2 2-2 2"}]]},
  append: {"body": [["rect", {"x": "3.5", "y": "8", "width": "9.5", "height": "8", "rx": "1.75"}]], "detail": [["path", {"d": "M18.25 9v6M15.25 12h6"}]]},
  again: {"lines": [["path", {"d": "M19.25 5v4.5h-4.5"}]], "detail": [["path", {"d": "M18.75 9.5a7.25 7.25 0 1 0 .5 3.75"}]]},
  next: {"lines": [["path", {"d": "M9.5 5.5 16 12l-6.5 6.5"}]]},
  key: {"body": [["path", {"d": "M12 5.25 18.75 12 12 18.75 5.25 12Z"}]]},
  across: {"body": [["path", {"d": "M8.75 6.5v11h-5Z"}], ["path", {"d": "M15.25 6.5v11h5Z"}]], "detail": [["path", {"d": "M12 4v16"}]]},
  chevron: {"lines": [["path", {"d": "m7.5 10 4.5 4.5 4.5-4.5"}]]},
  copy: {"body": [["rect", {"x": "8.25", "y": "8.25", "width": "11.5", "height": "11.5", "rx": "2.5"}]], "lines": [["path", {"d": "M5.5 15.75h-.25a1.5 1.5 0 0 1-1.5-1.5v-9a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 1.5 1.5v.25"}]]},
  down: {"body": [["path", {"d": "M6.5 8.75h11v-5Z"}], ["path", {"d": "M6.5 15.25h11v5Z"}]], "detail": [["path", {"d": "M4 12h16"}]]},
  mask: {"body": [["rect", {"x": "3.75", "y": "4.75", "width": "16.5", "height": "14.5", "rx": "2.75"}]], "detail": [["circle", {"cx": "12", "cy": "12", "r": "3.75", "fill": "currentColor", "stroke": "none"}]]},
  still: {"body": [["path", {"d": "M5.75 7.75h2l1.1-1.9a1.2 1.2 0 0 1 1.04-.6h4.22a1.2 1.2 0 0 1 1.04.6l1.1 1.9h2a2 2 0 0 1 2 2v6.75a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2V9.75a2 2 0 0 1 2-2Z"}]], "detail": [["circle", {"cx": "12", "cy": "12.75", "r": "2.75"}]]},
  wipe: {"body": [["rect", {"x": "3.75", "y": "5.75", "width": "16.5", "height": "12.5", "rx": "2.75"}]], "detail": [["path", {"d": "M12 3.5v17"}]]},
  pipette: {"body": [["path", {"d": "m12.75 7.75 3.5 3.5-7.9 7.9a1.9 1.9 0 0 1-1.35.55H4.5V17a1.9 1.9 0 0 1 .55-1.35Z"}]], "lines": [["path", {"d": "m11 6 7 7"}]], "detail": [["path", {"d": "m14.75 9.25 2.9-2.9a1.75 1.75 0 0 0-2.5-2.5"}]]},
  reset: {"lines": [["path", {"d": "M5 4.75v4.5h4.5"}]], "detail": [["path", {"d": "M5.5 9.25a7.25 7.25 0 1 1-.6 5"}]]},
} satisfies Record<string, Layers>
export type Icon = keyof typeof ICONS
const SVG = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" as const }

/** `line` beside a coral button, `tint` at large sizes. */
export const IconOf = <M>(h: Html.H<M>, name: Icon, size = 16, style: "line" | "tint" = "line") => {
  const i: Layers = ICONS[name], draw = (all: ReadonlyArray<Shape> = []) => all.map(([tag, a]) => tag === "path" ? h.path.attrs(a) : tag === "rect" ? h.rect.attrs(a) : h.circle.attrs(a))
  return h.svg.class("ic").attrs({ ...SVG, width: String(size), height: String(size), "data-icon": name }).children(h.g.attrs(style === "tint" ? { fill: "currentColor", "fill-opacity": "0.16" } : {}).children(...draw(i.body)), h.g(...draw(i.lines)), h.g(...draw(i.detail)))
}
/** The same drawing as text, for the parts of the page that aren't drawn by its view. */
export const iconText = (name: Icon, size = 16) => { const i: Layers = ICONS[name], write = (x: Readonly<Record<string, string>>) => Object.entries(x).map(([k, v]) => ` ${k}="${v}"`).join(""); return `<svg class="ic"${write({ ...SVG, width: String(size), height: String(size), "data-icon": name })}>${[i.body, i.lines, i.detail].flatMap((x) => x ?? []).map(([t, a]) => `<${t}${write(a)}/>`).join("")}</svg>` }

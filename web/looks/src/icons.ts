// Scar's own icons, on the design system's grid: 24 by 24, 1.75 stroke, round ends, three layers. `body` is the closed
// shapes (the only ones tinted), `lines` the open strokes, `detail` the part that turns coral in the accent style.
type Layers = { body?: string; lines?: string; detail?: string };
const card = '<rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2.75"/>', p = (d: string) => `<path d="${d}"/>`;
const ICONS = {
  play: { body: p("M7.5 5.6v12.8a1 1 0 0 0 1.53.85l10.1-6.4a1 1 0 0 0 0-1.7L9.03 4.75A1 1 0 0 0 7.5 5.6Z") },
  pause: { body: '<rect x="5.75" y="4.75" width="4" height="14.5" rx="1.25"/><rect x="14.25" y="4.75" width="4" height="14.5" rx="1.25"/>' },
  split: { body: '<rect x="3.5" y="6.5" width="5.5" height="11" rx="1.75"/><rect x="15" y="6.5" width="5.5" height="11" rx="1.75"/>', detail: p("M12 3.5v17") },
  bin: { body: p("m6.25 7.25.85 11.15a1.9 1.9 0 0 0 1.9 1.75h6a1.9 1.9 0 0 0 1.9-1.75l.85-11.15"), lines: p("M4 7.25h16M9 7V5.25C9 4.5 9.5 4 10.25 4h3.5C14.5 4 15 4.5 15 5.25V7"), detail: p("M12 11v5") },
  undo: { lines: p("M8.5 4.5l-4 4 4 4"), detail: p("M4.5 8.5h9.25a5.25 5.25 0 0 1 0 10.5H8.5") },
  redo: { lines: p("m15.5 4.5 4 4-4 4"), detail: p("M19.5 8.5h-9.25a5.25 5.25 0 0 0 0 10.5h5.25") },
  title: { body: card, detail: p("M8.5 9h7M12 9v6.25") },
  captions: { body: card, lines: p("M7.25 11h2.5M12.5 11h4.25"), detail: p("M7.25 15h5M15 15h1.75") },
  picture: { body: card, lines: p("m4.25 16.75 4-4.25 3.5 3.5 2.5-2.5 5.25 4.75"), detail: '<circle cx="15.25" cy="9" r="1.5" fill="currentColor" stroke="none"/>' },
  sound: { lines: p("M4.5 10.5v3M8.25 7.5v9M15.75 8.5v7M19.5 10.5v3"), detail: p("M12 4.5v15") },
  cut: { body: '<circle cx="6.75" cy="7" r="2.5"/><circle cx="6.75" cy="17" r="2.5"/>', lines: p("m8.9 8.4 10.6 8.1M8.9 15.6l3.2-2.45"), detail: p("m15 10.95 4.5-3.45") },
  zoom: { body: '<circle cx="10.75" cy="10.75" r="6.25"/>', lines: p("m15.5 15.5 4.25 4.25"), detail: p("M10.75 8.25v5M8.25 10.75h5") },
  add: { body: card, detail: p("M12 8.75v6.5M8.75 12h6.5") },
  close: { lines: p("m6.5 6.5 11 11M17.5 6.5l-11 11") },
  done: { lines: p("m5.5 12.5 4.25 4.25L18.5 7.5") },
  back: { lines: p("M14.5 5.5 8 12l6.5 6.5") },
  edit: { body: p("M5 15.25 15.6 4.65a1.9 1.9 0 0 1 2.7 0l1.05 1.05a1.9 1.9 0 0 1 0 2.7L8.75 19l-4.5.75Z"), detail: p("m13.5 6.75 3.75 3.75") },
  restore: { lines: p("M4.5 13.5v3.75a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V13.5"), detail: p("M12 15V4.5M8 8.5l4-4 4 4") },
  grip: { lines: p("M5 8h14M5 12h14M5 16h14") },
} satisfies Record<string, Layers>;
export type Icon = keyof typeof ICONS | "claude";
export type Style = "line" | "accent" | "tint";
/** `line` beside a coral button, `tint` at large sizes, `accent` where nothing else on the view is coral. */
export const icon = (name: Icon, size = 16, style: Style = "line") => {
  if (name === "claude") return claude(size);
  const i: Layers = ICONS[name], tint = style === "tint" ? ' fill="currentColor" fill-opacity="0.16"' : "";
  return `<svg class="ic" data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i.body ? `<g${tint}>${i.body}</g>` : ""}${i.lines ? `<g>${i.lines}</g>` : ""}${i.detail ? `<g${style === "accent" ? ' style="color:var(--primary)"' : ""} stroke="currentColor">${i.detail}</g>` : ""}</svg>`;
};
/** Claude's own mark, in its own colour, as the design system keeps it (public/logos/glyphs/claude.svg). */
const claude = (size: number) => `<svg class="ic" data-icon="claude" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" fill-rule="evenodd" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>`;

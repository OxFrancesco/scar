// The design system's controls on Effect UI's headless ones: four buttons in three sizes, and what the panels need.
import type { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button as Press, Input, RadioGroup, Slider as Slide, Switch as Flip } from "effect/ui/kit"
import { type Icon, IconOf } from "./icons.ts"

type H<M> = Html.H<M>
export interface ButtonOptions<M> { readonly label: string; readonly icon?: Icon | undefined; readonly kind?: "default" | "secondary" | "ghost"; readonly only?: boolean; readonly small?: boolean; readonly remove?: boolean | undefined; readonly off?: boolean | undefined; readonly on?: boolean | undefined; readonly keys?: string | undefined; readonly press: M }
/** `only` shows the icon alone. The label is then its name for everybody who can't see it. */
export const Button = <M>(h: H<M>, o: ButtonOptions<M>) => {
  const b = Press(h, { props: { disabled: o.off ?? false }, onPress: o.press }).class(`btn ${o.kind ?? "ghost"}${o.only ? " icon" : o.small ?? (o.kind ?? "ghost") !== "default" ? " sm" : ""}${o.remove ? " del" : ""}`)
    .attrs({ ...(o.only ? { "aria-label": o.label } : {}), ...(o.only || o.keys ? { title: `${o.label}${o.keys ? `  ${o.keys}` : ""}` } : {}), ...(o.on === undefined ? {} : { "aria-pressed": o.on ? "true" as const : "false" as const }) })
  return b.children(o.icon && IconOf(h, o.icon), o.only ? null : h.span(o.label))
}
/** A place in the bar under the thumb: an icon over its word. */
export const Place = <M>(h: H<M>, o: Omit<ButtonOptions<M>, "kind" | "only" | "small"> & { readonly icon: Icon; readonly tint?: boolean }) =>
  Press(h, { props: { disabled: o.off ?? false }, onPress: o.press }).class(`act${o.remove ? " del" : ""}`).attrs(o.on === undefined ? {} : { "aria-pressed": o.on ? "true" as const : "false" as const }).children(IconOf(h, o.icon, o.tint ? 28 : 24, o.tint ? "tint" : "line"), h.span(o.label))

export const Switch = <M>(h: H<M>, o: { readonly label: string; readonly on: boolean; readonly toggle: (on: boolean) => M }) =>
  Flip(h, { props: { checked: o.on }, onToggle: ({ checked }) => o.toggle(checked), view: (p) => h.label.class("row").children(h.span(o.label), p.root(h.button.class("switch")).children(p.thumb(h.span))) })

export const Slider = <M>(h: H<M>, o: { readonly key: string; readonly label: string; readonly value: number; readonly says: string; readonly move: (v: number) => M; readonly done: (v: number) => M }) =>
  Slide(h, {
    key: o.key, props: { value: o.value, min: 0, max: 100, step: 1, largeStep: 10 },
    onEmit: { Moved: ({ value }) => typeof value === "number" ? o.move(value) : undefined, Committed: ({ value }) => typeof value === "number" ? o.done(value) : undefined },
    view: (s) => s.root(h.div.class("slider")).children(h.span(o.label), h.span.class("num").children(o.says), s.control(h.div.class("control")).children(s.track(h.div.class("rail")).children(s.indicator(h.div.class("fill")), s.thumb({ element: h.span.class("thumb-knob"), input: h.input.attr("aria-label", o.label), index: undefined })))),
  })

export const Pick = <M>(h: H<M>, o: { readonly key: string; readonly label: string; readonly value: string; readonly items: ReadonlyArray<readonly [value: string, label: string]>; readonly pick: (v: string) => M }) =>
  RadioGroup(h, { key: o.key, props: { value: o.value, items: o.items.map(([value, label]) => ({ value, label })) }, onEmit: { Picked: ({ value }) => o.pick(value) }, view: (g) => g.root(h.div.class("pick").attr("aria-label", o.label)).children(...o.items.map(([value, label]) => g.radio({ element: h.button.key(value), value }).children(label))) })

/** A radio group whose options draw their own content (such as caption looks or speech models). */
export const RadioCards = <M>(h: H<M>, o: { readonly key: string; readonly className: string; readonly label: string; readonly value: string; readonly items: ReadonlyArray<{ readonly value: string; readonly label: string; readonly content: ReadonlyArray<unknown> }>; readonly pick: (v: string) => M }) =>
  RadioGroup(h, { key: o.key, props: { value: o.value, items: o.items.map(({ value, label }) => ({ value, label })) }, onEmit: { Picked: ({ value }) => o.pick(value) }, view: (g) => g.root(h.div.class(o.className).attr("aria-label", o.label)).children(...o.items.map((item) => g.radio({ element: h.button.key(item.value), value: item.value }).children(...item.content as never[]))) })

/** A clickable surface (such as a video row) using the kit's button primitive. */
export const Action = <M>(h: H<M>, o: { readonly className: string; readonly press: M; readonly children: ReadonlyArray<unknown> }) =>
  Press(h, { props: { disabled: false }, onPress: o.press }).class(o.className).children(...o.children as never[])

export const Field = <M>(h: H<M>, o: { readonly label: string; readonly value: string; readonly update: (v: string) => M; readonly enter?: M; readonly mount?: Mount.Issued<M, never, HTMLInputElement> }) => {
  const field = o.mount ? h.input.onMount(o.mount) : h.input, f = Input(h, { element: field.class("field").attrs({ "aria-label": o.label, autocomplete: "off", enterkeyhint: "done" }), props: { value: o.value }, onUpdate: ({ value }) => o.update(value) })
  return o.enter === undefined ? f : h.form.class("contents").on("submit", o.enter).children(f)
}

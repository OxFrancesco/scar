import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { loop } from "./page/feel.ts"
import { readTheme } from "./page/timeline.ts"
import { App } from "./ui/App.ts"

// The canvases paint with the page's own colours, and in its own letters.
void loop
const fonts = Promise.all(['500 16px "Inter Variable"', '500 12px "IBM Plex Mono"'].map((f) => document.fonts.load(f)))
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", readTheme); readTheme(); void fonts.then(readTheme)
Layer.launch(Layer.suspend(() => BrowserHost.mount(App, {}, document.getElementById("app")!))).pipe(Effect.runFork)

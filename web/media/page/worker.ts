// The real worker, with the tests added to what it can be asked.
import { jobs } from "./loop/worker.ts"
import * as tests from "./tests.ts"

type Say = (x: unknown) => void
Object.assign(jobs, {
  "t support": () => tests.support(),
  "t make": (a: never, say: Say, stop: AbortSignal) => tests.make(a, stop, say),
  "t about": (a: never) => tests.about(a),
  "t exact": (a: never, say: Say, stop: AbortSignal) => tests.exact(a, stop, say),
  "t decoding": (a: never, say: Say, stop: AbortSignal) => tests.decoding(a, stop, say),
  "t previews": (a: never, say: Say, stop: AbortSignal) => tests.makePreviews(a, stop, say),
  "t dropPreviews": () => tests.dropPreviews(),
  "t edit": (a: never) => tests.edit(a), "t watch": () => tests.watch(), "t watched": () => tests.watched(),
  "t check": (a: never, say: Say, stop: AbortSignal) => tests.checkExport(a, stop, say),
  "t loudness": (a: never, say: Say, stop: AbortSignal) => tests.loudness(a, stop, say),
  "t remote": (a: never) => tests.remote(a),
  "t lose": () => tests.loseDecoder(), "t memory": () => tests.memory(), "t clean": () => tests.clean()
})

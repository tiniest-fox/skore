// The recording hook's per-test-file switch, for a runner plugin's setup file: `claim`
// as a test file starts in a worker, `finish` once it has ended. Where the hook is not
// loaded — a run that keeps no prints — both do nothing.
//
// Imports nothing, so a setup file loaded inside the project's worker may import it.

interface Recorder {
  readonly claim: (path: string) => void
  readonly finish: () => void
}

const isRecorder = (value: unknown): value is Recorder =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "claim") === "function" &&
  typeof Reflect.get(value, "finish") === "function"

/** This process's recorder, or `undefined` where the hook is not loaded. */
export const recorder = (): Recorder | undefined => {
  const found: unknown = Reflect.get(globalThis, Symbol.for("orkatest.recording"))
  return isRecorder(found) ? found : undefined
}

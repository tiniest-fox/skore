// logic: what a runner plugin tells the recording hook about its runner, as JSON in
// `ORKATEST_RECORDING_PROFILES`. Plugins describe their runner as data so the hook stays
// one file with no plugin code in it; the hook loads into every process, and a plugin's
// code would load with it.
//
// Imports nothing, so the hook may import it.

/** What a runner plugin says about its runner, as the plugin writes it. */
export interface HookProfile {
  /** A regular expression the runner's own entry file (`process.argv[1]`) matches. */
  readonly runner: string
  /** A regular expression the entry file of a process its pool runs test files in matches. */
  readonly worker: string
  /**
   * A regular expression for source the runner reads only to compile and hand a worker,
   * which the worker's coverage accounts for: a read of one in the runner is not an input.
   */
  readonly compiled?: string
  /**
   * Whether the runner hands its workers source maps inline only while it believes an
   * inspector is open, as vitest 5 does: the hook then tells the runner one is.
   */
  readonly inlineSourceMaps?: boolean
}

/** A profile with its expressions compiled. */
export interface Profile {
  readonly runner: RegExp
  readonly worker: RegExp
  readonly compiled?: RegExp
  readonly inlineSourceMaps?: boolean
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const regex = (value: unknown): RegExp | undefined => {
  if (typeof value !== "string") return undefined
  try {
    return new RegExp(value)
  } catch {
    return undefined
  }
}

const profileOf = (value: unknown): Profile | undefined => {
  if (!isRecord(value)) return undefined
  const runner = regex(value["runner"])
  const worker = regex(value["worker"])
  if (runner === undefined || worker === undefined) return undefined
  const compiled = regex(value["compiled"])
  return {
    runner,
    worker,
    ...(compiled === undefined ? {} : { compiled }),
    ...(value["inlineSourceMaps"] === true ? { inlineSourceMaps: true } : {}),
  }
}

/** Every profile the environment names; a malformed one is left out, so its runner records nothing. */
export const profilesFrom = (text: string | undefined): readonly Profile[] => {
  if (text === undefined || text === "") return []
  try {
    const value: unknown = JSON.parse(text)
    if (!Array.isArray(value)) return []
    return value.map(profileOf).filter((p) => p !== undefined)
  } catch {
    return []
  }
}

/** The environment value naming `profiles`. */
export const profilesEnv = (profiles: readonly HookProfile[]): string => JSON.stringify(profiles)

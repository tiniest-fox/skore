// When a kill is reused, and what is kept to decide it.
//
// A kill record names, for each test file that covered the mutant when a test killed it,
// the prints of that file that held then. A kill is reused while every test file that
// covers the mutant now has one of those prints holding now: what the tests depend on is
// what it was at the kill, so they kill it again.

/** The `skore` options of a Stryker config. */
export interface SkoreOptions {
  /** The label of the project's skore test run, whose prints are read. */
  readonly label: string | undefined
  /** The tools that run seals, as its `--seal` names them. */
  readonly seal: readonly string[]
  /** Its `--store`, from the project's root, where it names one. */
  readonly store: string | undefined
}

/** The part of Stryker's options the plugin reads. */
export interface Configured {
  readonly coverageAnalysis: string
  readonly [option: string]: unknown
}

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

export const skoreOptionsOf = (options: Configured): SkoreOptions => {
  const given: unknown = options["skore"]
  const field = (name: string): unknown =>
    typeof given === "object" && given !== null ? Reflect.get(given, name) : undefined
  const seal = field("seal")
  return {
    label: stringOf(field("label")),
    seal: Array.isArray(seal) ? seal.filter((s) => typeof s === "string") : [],
    store: stringOf(field("store")),
  }
}

/** Why a run with `options` can reuse no kill, or `undefined` where it can. */
export const refusalOf = (options: Configured): string | undefined => {
  if (skoreOptionsOf(options).label === undefined) return "the Stryker config names no skore.label"
  if (options.coverageAnalysis !== "perTest")
    return `coverageAnalysis is "${options.coverageAnalysis}", not "perTest"`
  return undefined
}

/** What is kept of a kill. */
export interface KillRecord {
  readonly killedBy: readonly string[]
  readonly failureMessage: string
  /** The names of the prints that held then, by covering test file. */
  readonly prints: Readonly<Record<string, readonly string[]>>
}

const strings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string")

export const decodeKill = (text: string | undefined): KillRecord | undefined => {
  if (text === undefined) return undefined
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined
    const killedBy: unknown = Reflect.get(value, "killedBy")
    const failureMessage: unknown = Reflect.get(value, "failureMessage")
    const prints: unknown = Reflect.get(value, "prints")
    if (!strings(killedBy) || typeof failureMessage !== "string") return undefined
    if (typeof prints !== "object" || prints === null) return undefined
    const named = Object.entries(prints).filter((entry): entry is [string, readonly string[]] =>
      strings(entry[1]),
    )
    return { killedBy, failureMessage, prints: Object.fromEntries(named) }
  } catch {
    return undefined
  }
}

/** The test file a Stryker test id names: the id up to its first `#`, from the root. */
export const unitOfTest = (id: string): string => id.split("#")[0] ?? id

/** The test files of `testFilter`, each once. */
export const unitsOf = (testFilter: readonly string[]): readonly string[] => [
  ...new Set(testFilter.map(unitOfTest)),
]

/** Whether `record` may stand for a kill now: each of `units` has a print it names holding. */
export const reusable = (
  record: KillRecord,
  units: readonly string[],
  holding: ReadonlyMap<string, readonly string[]>,
): boolean =>
  units.length > 0 &&
  units.every((unit) => {
    const now = holding.get(unit) ?? []
    return (record.prints[unit] ?? []).some((name) => now.includes(name))
  })

/**
 * The record of a kill by `killedBy`, or `undefined` where a covering test file has no
 * print holding, and so nothing to tie the kill to.
 */
export const recordOf = (
  kill: { readonly killedBy: readonly string[]; readonly failureMessage: string },
  units: readonly string[],
  holding: ReadonlyMap<string, readonly string[]>,
): KillRecord | undefined => {
  const prints = units.map((unit): [string, readonly string[]] => [unit, holding.get(unit) ?? []])
  if (units.length === 0 || prints.some(([, names]) => names.length === 0)) return undefined
  return {
    killedBy: kill.killedBy,
    failureMessage: kill.failureMessage,
    prints: Object.fromEntries(prints),
  }
}

/** What a reused kill's reason starts with, for the reporter to count. */
export const REUSED = "reused by skore: "

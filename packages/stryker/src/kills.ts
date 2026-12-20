// When a kill is reused, and what is kept to decide it.
//
// A kill record names the test files that covered the mutant when a test killed it and,
// for each, the prints of that file that held then, each with a snapshot: a sha of every
// input of the print as it stood at the kill, byte for byte. A kill is reused only under a
// strict hold:
//
// - the test files covering the mutant now are exactly the ones the record names, so a
//   test file that asserts nothing cannot carry forward a kill another file made; and
// - each has one of its recorded prints holding now with the snapshot it had at the kill.
//
// A print alone would not do: it holds across edits to functions the unmutated run never
// called, and a mutant can send a test into just those. The snapshot allows no such edit.
// What it cannot see is a module or file that only the mutated code loads: the unmutated
// run never loaded it, so no print names it.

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

/** The prints of one test file that vouch for a kill: a snapshot sha, by print name. */
export type Vouching = ReadonlyMap<string, string>

/** What is kept of a kill. */
export interface KillRecord {
  readonly killedBy: readonly string[]
  readonly failureMessage: string
  /** The snapshot of each print that held then, by print name, by covering test file. */
  readonly prints: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const strings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string")

const shasOf = (value: unknown): Readonly<Record<string, string>> | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const entries = Object.entries(value)
  return entries.every(([, sha]) => typeof sha === "string")
    ? Object.fromEntries(entries.map(([name, sha]) => [name, String(sha)]))
    : undefined
}

/** A kill record from its text, or `undefined` where any part of it is not one. */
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
    const units = Object.entries(prints).map(([unit, of]): [string, unknown] => [unit, shasOf(of)])
    const named = units.filter(
      (entry): entry is [string, Readonly<Record<string, string>>] => entry[1] !== undefined,
    )
    if (named.length !== units.length) return undefined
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

/**
 * Whether `record` may stand for a kill now: `units`, the test files covering the mutant
 * now, are the ones it names, and each vouches now with a print and snapshot it names.
 */
export const reusable = (
  record: KillRecord,
  units: readonly string[],
  vouching: ReadonlyMap<string, Vouching>,
): boolean => {
  const named = Object.keys(record.prints)
  if (units.length === 0 || named.length !== units.length) return false
  return units.every((unit) => {
    const now = vouching.get(unit)
    return Object.entries(record.prints[unit] ?? {}).some(([name, sha]) => now?.get(name) === sha)
  })
}

/**
 * The record of a kill, or `undefined` where a covering test file has no print vouching
 * for it, and so nothing to tie the kill to.
 */
export const recordOf = (
  kill: { readonly killedBy: readonly string[]; readonly failureMessage: string },
  units: readonly string[],
  vouching: ReadonlyMap<string, Vouching>,
): KillRecord | undefined => {
  const prints = units.map((unit): [string, Vouching] => [unit, vouching.get(unit) ?? new Map()])
  if (units.length === 0 || prints.some(([, of]) => of.size === 0)) return undefined
  return {
    killedBy: kill.killedBy,
    failureMessage: kill.failureMessage,
    prints: Object.fromEntries(prints.map(([unit, of]) => [unit, Object.fromEntries(of)])),
  }
}

/** What a reused kill's reason starts with, for the reporter to count. */
export const REUSED = "reused by skore: "

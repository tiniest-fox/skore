// When a kill or a timeout is reused, and what is kept to decide it.
//
// A record names the test files that covered the mutant when it was killed or timed out
// and, for each, the prints of that file that held then, each with a snapshot: a sha of
// every input of the print as it stood then, byte for byte. A kill is reused while every
// test file that killed it (its **killers**) still covers the mutant and has one of its
// recorded prints holding now with the snapshot it had at the kill. Other covering files
// may come and go: only a killer vouches, so a test file that asserts nothing cannot carry
// forward a kill another file made.
//
// A timeout names no killer, and neither does a kill whose `killedBy` maps to no covering
// test file, such as a failure at the level of a suite. Those are reused only under the
// exact match: the test files covering the mutant now are exactly the ones recorded, and
// each has a recorded print holding with its snapshot.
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
  /** Its `--store`, from `root`, where it names one. */
  readonly store: string | undefined
  /** The directory that run started in, from Stryker's, where it is not Stryker's own. */
  readonly root: string | undefined
  /** Whether the reporter says why each mutant that ran was not reused. */
  readonly explain: boolean
  /** The git remote the reporter publishes the records under the label's print key to, as `--sync` names it. */
  readonly sync: string | undefined
  /** The environment variables whose values a kill, a timeout or a dry-run part was made under. */
  readonly env: readonly string[]
  /** Files the mutation config depends on beyond those the plugin finds, from Stryker's directory. */
  readonly inputs: readonly string[]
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
  const list = (name: string): readonly string[] => {
    const value = field(name)
    return Array.isArray(value) ? value.filter((s) => typeof s === "string") : []
  }
  return {
    label: stringOf(field("label")),
    seal: list("seal"),
    store: stringOf(field("store")),
    root: stringOf(field("root")),
    explain: field("explain") === true,
    sync: stringOf(field("sync")),
    env: list("env"),
    inputs: list("inputs"),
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

/** What a record is of: a mutant some test killed, or one that ran out of time. */
export type Outcome = "Killed" | "Timeout"

/** What is kept of a kill or a timeout. */
export interface KillRecord {
  readonly status: Outcome
  /** The tests that killed it, by Stryker's ids; none for a timeout. */
  readonly killedBy: readonly string[]
  /** Stryker's reason for the kill or the timeout. */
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

/** A record's status: a record kept before timeouts were has none, and is a kill. */
const statusOf = (value: unknown): Outcome | undefined =>
  value === undefined || value === "Killed" ? "Killed" : value === "Timeout" ? "Timeout" : undefined

/** A record from its text, or `undefined` where any part of it is not one. */
export const decodeKill = (text: string | undefined): KillRecord | undefined => {
  if (text === undefined) return undefined
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined
    const status = statusOf(Reflect.get(value, "status"))
    const killedBy: unknown = Reflect.get(value, "killedBy")
    const failureMessage: unknown = Reflect.get(value, "failureMessage")
    const prints: unknown = Reflect.get(value, "prints")
    if (status === undefined || !strings(killedBy) || typeof failureMessage !== "string")
      return undefined
    if (typeof prints !== "object" || prints === null) return undefined
    const units = Object.entries(prints).map(([unit, of]): [string, unknown] => [unit, shasOf(of)])
    const named = units.filter(
      (entry): entry is [string, Readonly<Record<string, string>>] => entry[1] !== undefined,
    )
    if (named.length !== units.length) return undefined
    return { status, killedBy, failureMessage, prints: Object.fromEntries(named) }
  } catch {
    return undefined
  }
}

/** The test file a Stryker test id names: the id up to its first `#`, from Stryker's directory. */
export const unitOfTest = (id: string): string => id.split("#")[0] ?? id

/** The test files of `testFilter`, each once, each named by `unitOf`. */
export const unitsOf = (
  testFilter: readonly string[],
  unitOf: (id: string) => string = unitOfTest,
): readonly string[] => [...new Set(testFilter.map(unitOf))]

/**
 * The killers of a kill whose covering test files were `covering`: the test files of
 * `killedBy` among them. None for a timeout, or for a kill none of them made.
 */
const killersOf = (
  kill: { readonly status: Outcome; readonly killedBy: readonly string[] },
  covering: readonly string[],
  unitOf: (id: string) => string,
): readonly string[] =>
  kill.status === "Killed"
    ? unitsOf(kill.killedBy, unitOf).filter((unit) => covering.includes(unit))
    : []

/** Why a record cannot stand for its mutant now. */
export type Miss =
  | { readonly kind: "unrecorded" }
  /** A killer, or under the exact match any recorded test file, no longer covers it. */
  | { readonly kind: "left"; readonly unit: string; readonly killer: boolean }
  /** Under the exact match, a test file covers it that did not then. */
  | { readonly kind: "joined"; readonly unit: string }
  /** No print of the test file holds now. */
  | { readonly kind: "unheld"; readonly unit: string }
  /** A print of the test file holds, but no recorded one with the snapshot it had then. */
  | { readonly kind: "changed"; readonly unit: string }

/**
 * Why `record` may not stand for its mutant now, or `undefined` where it may: `units` are
 * the test files covering the mutant now, `vouching` the prints of each that hold now, and
 * `unitOf` names a test file from a Stryker test id.
 */
export const missOf = (
  record: KillRecord | undefined,
  units: readonly string[],
  vouching: ReadonlyMap<string, Vouching>,
  unitOf: (id: string) => string = unitOfTest,
): Miss | undefined => {
  if (record === undefined) return { kind: "unrecorded" }
  const recorded = Object.keys(record.prints)
  const killers = killersOf(record, recorded, unitOf)
  const vouchers = killers.length > 0 ? killers : recorded
  for (const unit of vouchers)
    if (!units.includes(unit)) return { kind: "left", unit, killer: killers.length > 0 }
  if (killers.length === 0)
    for (const unit of units) if (!recorded.includes(unit)) return { kind: "joined", unit }
  for (const unit of vouchers) {
    const now = vouching.get(unit)
    if (now === undefined || now.size === 0) return { kind: "unheld", unit }
    const held = Object.entries(record.prints[unit] ?? {}).some(
      ([name, sha]) => now.get(name) === sha,
    )
    if (!held) return { kind: "changed", unit }
  }
  return undefined
}

/** Whether `record` may stand for its mutant now, as `missOf` decides. */
export const reusable = (
  record: KillRecord,
  units: readonly string[],
  vouching: ReadonlyMap<string, Vouching>,
  unitOf: (id: string) => string = unitOfTest,
): boolean => missOf(record, units, vouching, unitOf) === undefined

/**
 * The record of a kill or a timeout, or `undefined` where nothing could vouch for it: a
 * killer, or under the exact match a covering test file, with no print vouching for it.
 * A covering test file that did not kill, and has no print, is left out.
 */
export const recordOf = (
  result: {
    readonly status: Outcome
    readonly killedBy: readonly string[]
    readonly failureMessage: string
  },
  units: readonly string[],
  vouching: ReadonlyMap<string, Vouching>,
  unitOf: (id: string) => string = unitOfTest,
): KillRecord | undefined => {
  if (units.length === 0) return undefined
  const killers = killersOf(result, units, unitOf)
  const needed = killers.length > 0 ? killers : units
  const vouched = (unit: string): boolean => (vouching.get(unit)?.size ?? 0) > 0
  if (!needed.every(vouched)) return undefined
  const prints = units
    .filter(vouched)
    .map((unit): [string, Vouching] => [unit, vouching.get(unit) ?? new Map()])
  return {
    status: result.status,
    killedBy: result.killedBy,
    failureMessage: result.failureMessage,
    prints: Object.fromEntries(prints.map(([unit, of]) => [unit, Object.fromEntries(of)])),
  }
}

/** What the reason of a reused kill or timeout starts with, for the reporter to count. */
export const REUSED = "reused by skore: "

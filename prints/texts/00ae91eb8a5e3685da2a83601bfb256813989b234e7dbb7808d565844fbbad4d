// When a test file's part of Stryker's dry run is answered from a kept record, and how
// kept records and a fresh run make one result.
//
// Stryker names mutants by a count across every file it mutates, so an edit to one file
// renumbers every mutant after it. A record names each mutant instead by its mutated file
// and its place among that file's ids, and holds a hash of the file's instrumented text with
// each id rewritten as that place. Where the hash matches the sandbox copy now, the file's
// mutants are the ones the record saw, in the same order, so the place plus the file's new
// first id is the mutant's id now. The instrumented text covers the source, the mutators
// and the Stryker version that made it.
//
// A record stands while a print of its test file that held when it was kept holds now with
// the same snapshot, as a kill record's killer does (see `kills.ts`), and every file it
// depends on is instrumented as it was: each mutated file that print's inputs name, and each
// file its tests cover. A file mutated now that the print does not name is one the test
// never loaded, so it can have no coverage of it.
//
// Under vitest's `isolate: false` one process runs the test files in turn, so what a test file
// reaches also depends on the files before it: where one filled a cache in a mutated file, a
// later one takes the answer and never reaches the code that computes it. A record kept there
// also names each earlier file of its run whose tests reached a mutated file its own prints
// name, with that file's prints, and stands only while each of those has one holding with the
// same snapshot. What a file reached is read from Stryker's coverage, since under
// `isolate: false` its print also names what files before it loaded. State shared any other
// way, such as a global or a module's variable a test file sets, is not seen. A record kept
// with isolation on never answers with it off, nor the reverse.
//
// What an earlier file reached outside its tests, from a `beforeAll` or as it loaded, is static
// coverage. Without Stryker's `ignoreStatic` that loses nothing: the record holds the static
// entry, and Stryker runs its mutant against every test. With `ignoreStatic` on, Stryker ignores
// a mutant that only static coverage names, so an entry gone stale would hide the kill of a file
// that took the cached answer. A record therefore also names, apart, each earlier file that may
// have reached such a mutated file statically: the run has a static entry in a mutated file the
// record's prints name, and the earlier file's prints name it too, or it has none. They are
// always kept, and asked for only with `ignoreStatic` on.
//
// Static coverage cannot be told apart by test file, so each record keeps the whole static
// coverage of the run that kept it, and a result takes the union of the entries whose file
// is instrumented as it was then. A test file's own static entries are in files it loaded,
// which its record stands on; the rest are other files', which those files' own runs or
// records give. A stale entry has Stryker run a mutant as static, against every test, where it
// would have had no coverage, or with `ignoreStatic` on report it as ignored, not uncovered.
//
// Stryker gives each mutant a time limit of its covering tests' times, times its timeout
// factor, plus a fixed allowance, plus an overhead: the dry run's wall time less every test's
// time. A held test's time counts without its file running, so that overhead falls toward
// none. Each record keeps its share of the overhead of the run that kept it, that run's
// overhead over the files it ran. Where any file is held, the run's overhead is taken as the
// largest share known times its number of test files, and every test's time is raised by that
// much, or by that over the factor where the factor is below 1. Any mutant a test covers then
// gets that overhead back at least once, times the factor where it is above 1, which covers
// what the plugin cannot time itself, such as Stryker's own messages to its worker, and the
// run-to-run noise in it. A mutant several tests cover gets more: a limit errs long, which
// costs only waiting.
//
// Under `isolate: false` most of the overhead is paid once a process, so a share of it times
// the number of test files would charge a one-file run's startup to every file. Each record
// there keeps its run and that run's whole overhead, and the estimate is the sum over the
// distinct runs, the fresh one included. Every test file is in one of them, so the sum is no
// less than one run of them all would spend.
//
// It reads and writes nothing: the plugin hands it the texts and the store's answers.

import { createHash } from "node:crypto"
import type { MutantCoverage } from "@stryker-mutator/api/core"
import {
  type CompleteDryRunResult,
  DryRunStatus,
  type TestResult,
  TestStatus,
} from "@stryker-mutator/api/test-runner"

/** A mutated file as its instrumented sandbox copy stands now. */
export interface Mutated {
  /** The file, from the directory the skore run started in. */
  readonly name: string
  /** A sha of its instrumented text, each id rewritten as its place among the file's ids. */
  readonly hash: string
  /** Its lowest id, which a place is counted from. */
  readonly first: number
  /** Every id in it. */
  readonly ids: readonly number[]
}

/** Calls of Stryker's instrumentation helpers, each naming mutant ids as string literals. */
const HELPER_CALL = /\bstry(?:MutAct|Cov)_[0-9a-f]+\(((?:\s*(["'])\d+\2\s*,?)*)\)/gu
const ID = /(["'])(\d+)\1/gu

/** Each mutant id of `text`, an instrumented file, once, in order. */
export const idsIn = (text: string): readonly number[] => {
  const ids = new Set<number>()
  for (const call of text.matchAll(HELPER_CALL))
    for (const id of (call[1] ?? "").matchAll(ID)) ids.add(Number(id[2]))
  return [...ids].toSorted((a, b) => a - b)
}

/** `name` as its instrumented copy `text` stands. */
export const mutatedOf = (name: string, text: string): Mutated => {
  const ids = idsIn(text)
  const first = ids[0] ?? 0
  const normal = text.replaceAll(HELPER_CALL, (call: string) =>
    call.replaceAll(
      ID,
      (_, quote: string, id: string) => `${quote}${String(Number(id) - first)}${quote}`,
    ),
  )
  return { name, hash: createHash("sha256").update(normal).digest("hex"), first, ids }
}

/** A mutant as a record names it: its file, its place among the file's ids, and its hits. */
type Hit = readonly [file: string, place: number, hits: number]

/** One test of a record, as Stryker's dry run gave it, its id less its file. */
interface KeptTest {
  /** The test's id after its file's `#`. */
  readonly test: string
  readonly name: string
  readonly timeSpentMs: number
  readonly skipped: boolean
  readonly startPosition: { readonly line: number; readonly column: number } | undefined
}

/** The run a record was kept from under `isolate: false`, where test files share a process. */
export interface SharedRun {
  /** An id of the run's own. */
  readonly run: string
  /** The whole overhead of the run, in milliseconds. */
  readonly overheadMs: number
  /** Each test file that ran before the record's and whose tests reached a mutated file its prints name. */
  readonly earlier: Earlier
  /**
   * Each other test file that ran before the record's and may have reached a mutated file its
   * prints name outside any test, which matters only where Stryker ignores static mutants.
   */
  readonly earlierStatic: Earlier
}

/** Test files, each with the snapshot of each print of it that held, by print name. */
type Earlier = Readonly<Record<string, Readonly<Record<string, string>>>>

/**
 * What a record keeps of the run it came from: with isolation on, its share of the overhead, in
 * milliseconds; with it off, the shared run. The version that knew only the first reads no
 * record of the second.
 */
type Origin =
  | { readonly overheadMs: number; readonly shared?: undefined }
  | { readonly overheadMs?: undefined; readonly shared: SharedRun }

/** What is kept of one test file's part of a dry run. */
export type DryRunRecord = Origin & {
  readonly tests: readonly KeptTest[]
  /** The mutants each test covered, by the test's id after its file's `#`. */
  readonly perTest: Readonly<Record<string, readonly Hit[]>>
  /** The whole static coverage of the run that kept it. */
  readonly static: readonly Hit[]
  /** The hash of each mutated file it depends on, by name. */
  readonly files: Readonly<Record<string, string>>
  /** The snapshot of each print of its test file that held then, by print name. */
  readonly prints: Readonly<Record<string, string>>
}

/** A mutant of the run now, by id, as its file and place, and back. */
export interface Ids {
  readonly placeOf: (id: string) => readonly [file: string, place: number] | undefined
  readonly idOf: (file: string, place: number) => string | undefined
}

export const idsOf = (files: readonly Mutated[]): Ids => {
  const byId = new Map<string, readonly [string, number]>()
  const byName = new Map<string, Mutated>()
  for (const file of files) {
    byName.set(file.name, file)
    for (const id of file.ids) byId.set(String(id), [file.name, id - file.first])
  }
  return {
    placeOf: (id) => byId.get(id),
    idOf: (file, place) => {
      const of = byName.get(file)
      return of === undefined || !of.ids.includes(of.first + place)
        ? undefined
        : String(of.first + place)
    },
  }
}

const hitsOf = (coverage: Readonly<Record<string, number>>, ids: Ids): Hit[] | undefined => {
  const hits: Hit[] = []
  for (const [id, count] of Object.entries(coverage)) {
    const at = ids.placeOf(id)
    if (at === undefined) return undefined
    hits.push([at[0], at[1], count])
  }
  return hits
}

/** The test file a test id names, from Stryker's directory. */
export const fileOfTest = (id: string): string => id.slice(0, id.indexOf("#"))

/** The part of a test id after its file's `#`. */
const testOf = (id: string): string => id.slice(id.indexOf("#") + 1)

/**
 * The record of one test file's part of a fresh dry run, or `undefined` where nothing can
 * vouch for it: a test failed, no print of it holds, or a covered mutant is in no file read.
 * `tests` are its tests, `inputs` the files its vouching prints name, from the skore run's
 * directory.
 */
export const dryRecordOf = (
  tests: readonly TestResult[],
  coverage: MutantCoverage | undefined,
  files: readonly Mutated[],
  vouching: ReadonlyMap<string, string>,
  inputs: ReadonlySet<string>,
  origin: Origin,
): DryRunRecord | undefined => {
  if (vouching.size === 0 || tests.some((t) => t.status === TestStatus.Failed)) return undefined
  const ids = idsOf(files)
  const perTest: Record<string, readonly Hit[]> = {}
  const covered = new Set<string>()
  for (const t of tests) {
    const hits = hitsOf(coverage?.perTest[t.id] ?? {}, ids)
    if (hits === undefined) return undefined
    if (hits.length > 0) perTest[testOf(t.id)] = hits
    for (const [file] of hits) covered.add(file)
  }
  const statics = hitsOf(coverage?.static ?? {}, ids)
  if (statics === undefined) return undefined
  for (const [file] of statics) covered.add(file)
  return {
    tests: tests.map((t) => ({
      test: testOf(t.id),
      name: t.name,
      timeSpentMs: t.timeSpentMs,
      skipped: t.status === TestStatus.Skipped,
      startPosition: t.startPosition,
    })),
    perTest,
    static: statics,
    files: Object.fromEntries(
      files.filter((f) => inputs.has(f.name) || covered.has(f.name)).map((f) => [f.name, f.hash]),
    ),
    prints: Object.fromEntries(vouching),
    ...origin,
  }
}

/** The mutated files the tests of each test file reached, by the file as test ids name it. */
export const reachedIn = (
  coverage: MutantCoverage | undefined,
  files: readonly Mutated[],
): ReadonlyMap<string, ReadonlySet<string>> => {
  const ids = idsOf(files)
  const reached = new Map<string, Set<string>>()
  for (const [test, hits] of Object.entries(coverage?.perTest ?? {})) {
    const file = fileOfTest(test)
    const of = reached.get(file) ?? new Set<string>()
    reached.set(file, of)
    for (const id of Object.keys(hits)) {
      const at = ids.placeOf(id)
      if (at !== undefined) of.add(at[0])
    }
  }
  return reached
}

/** The mutated files with static coverage in a run. */
export const staticsIn = (
  coverage: MutantCoverage | undefined,
  files: readonly Mutated[],
): ReadonlySet<string> => {
  const ids = idsOf(files)
  const named = Object.keys(coverage?.static ?? {}).map((id) => ids.placeOf(id)?.[0])
  return new Set(named.filter((file) => file !== undefined))
}

/**
 * When a test file started, in milliseconds: its first and last start, where several projects
 * ran it, and -Infinity and Infinity where that cannot be told.
 */
export interface Started {
  readonly first: number
  readonly last: number
}

/** A test file a dry run under `isolate: false` ran. */
export interface Ran {
  /** The test file, from the directory the skore run started in. */
  readonly unit: string
  /** The mutated files its tests reached. */
  readonly reached: ReadonlySet<string>
  /** The snapshot of each print of it that holds, by print name. */
  readonly prints: ReadonlyMap<string, string>
  /** The files those prints name. */
  readonly inputs: ReadonlySet<string>
  readonly started: Started
}

/**
 * The test files of `ran` a record of `of` depends on: each that ran before it, or may have, and
 * reached a mutated file its prints name, in a test or, where the file is one of `statics`, those
 * with static coverage, perhaps outside one.
 */
export const earlierThan = (
  of: Ran,
  ran: readonly Ran[],
  statics: ReadonlySet<string>,
): Pick<SharedRun, "earlier" | "earlierStatic"> => {
  const shared = [...statics].filter((file) => of.inputs.has(file))
  const earlier: Record<string, Readonly<Record<string, string>>> = {}
  const earlierStatic: Record<string, Readonly<Record<string, string>>> = {}
  for (const other of ran) {
    if (other.unit === of.unit || other.started.first > of.started.last) continue
    if ([...other.reached].some((file) => of.inputs.has(file)))
      earlier[other.unit] = Object.fromEntries(other.prints)
    // With no print, nothing says which files it loaded.
    else if (shared.some((file) => other.prints.size === 0 || other.inputs.has(file)))
      earlierStatic[other.unit] = Object.fromEntries(other.prints)
  }
  return { earlier, earlierStatic }
}

const isHit = (value: unknown): value is Hit =>
  Array.isArray(value) &&
  value.length === 3 &&
  typeof value[0] === "string" &&
  Number.isInteger(value[1]) &&
  typeof value[2] === "number"

const isHits = (value: unknown): value is readonly Hit[] =>
  Array.isArray(value) && value.every(isHit)

const isStrings = (value: unknown): value is Readonly<Record<string, string>> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((v) => typeof v === "string")

const isPosition = (value: unknown): value is KeptTest["startPosition"] =>
  value === undefined ||
  (typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "line") === "number" &&
    typeof Reflect.get(value, "column") === "number")

const isKeptTest = (value: unknown): value is KeptTest =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "test") === "string" &&
  typeof Reflect.get(value, "name") === "string" &&
  typeof Reflect.get(value, "timeSpentMs") === "number" &&
  typeof Reflect.get(value, "skipped") === "boolean" &&
  isPosition(Reflect.get(value, "startPosition"))

const isEarlier = (value: unknown): value is Earlier =>
  typeof value === "object" && value !== null && Object.values(value).every(isStrings)

const sharedOf = (value: unknown): SharedRun | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const run: unknown = Reflect.get(value, "run")
  const overheadMs: unknown = Reflect.get(value, "overheadMs")
  const earlier: unknown = Reflect.get(value, "earlier")
  const earlierStatic: unknown = Reflect.get(value, "earlierStatic")
  if (typeof run !== "string" || !isOverhead(overheadMs)) return undefined
  if (!isEarlier(earlier) || !isEarlier(earlierStatic)) return undefined
  return { run, overheadMs, earlier, earlierStatic }
}

const isOverhead = (value: unknown): value is number => typeof value === "number" && value >= 0

/** What `value`, a record's text parsed, keeps of its run, or `undefined` where it keeps none. */
const originOf = (value: object): Origin | undefined => {
  if ("shared" in value) {
    const shared = sharedOf(value.shared)
    return shared === undefined ? undefined : { shared }
  }
  const overheadMs: unknown = Reflect.get(value, "overheadMs")
  return isOverhead(overheadMs) ? { overheadMs } : undefined
}

/** A record from its text, or `undefined` where any part of it is not one. */
export const decodeDryRun = (text: string | undefined): DryRunRecord | undefined => {
  if (text === undefined) return undefined
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined
    const tests: unknown = Reflect.get(value, "tests")
    const perTest: unknown = Reflect.get(value, "perTest")
    const statics: unknown = Reflect.get(value, "static")
    const files: unknown = Reflect.get(value, "files")
    const prints: unknown = Reflect.get(value, "prints")
    const origin = originOf(value)
    if (!Array.isArray(tests) || !tests.every(isKeptTest)) return undefined
    if (typeof perTest !== "object" || perTest === null || !Object.values(perTest).every(isHits))
      return undefined
    if (!isHits(statics) || !isStrings(files) || !isStrings(prints)) return undefined
    if (origin === undefined) return undefined
    return {
      tests,
      perTest: Object.fromEntries(Object.entries(perTest).filter(([, hits]) => isHits(hits))),
      static: statics,
      files,
      prints,
      ...origin,
    }
  } catch {
    return undefined
  }
}

/**
 * Whether `record` stands now: `vouching` holds the snapshot of each print of its test file
 * that holds now, by name, `inputsOf` names the files a print's inputs are, and `files` are
 * the mutated files now.
 */
export const stands = (
  record: DryRunRecord,
  vouching: ReadonlyMap<string, string>,
  inputsOf: (print: string) => ReadonlySet<string> | undefined,
  files: readonly Mutated[],
): boolean => {
  const now = new Map(files.map((f) => [f.name, f.hash]))
  // A covered file mutated now must be the text the record counted its places in.
  for (const [file] of Object.values(record.perTest).flat()) {
    const hash = now.get(file)
    if (hash !== undefined && record.files[file] !== hash) return false
  }
  return Object.entries(record.prints).some(([print, sha]) => {
    if (vouching.get(print) !== sha) return false
    const inputs = inputsOf(print)
    return (
      inputs !== undefined &&
      files.every((f) => !inputs.has(f.name) || record.files[f.name] === f.hash)
    )
  })
}

/**
 * Whether `record` was kept under this run's isolation and, with that off, every test file it
 * names as earlier is unchanged, those that count only where Stryker ignores static mutants
 * included where `ignoreStatic` is set: `vouching` holds the snapshot of each print that holds now, by
 * test file and print name, of every test file of this run.
 */
export const sharesAsThen = (
  record: DryRunRecord,
  isolated: boolean,
  ignoreStatic: boolean,
  vouching: ReadonlyMap<string, ReadonlyMap<string, string>>,
): boolean => {
  if (record.shared === undefined) return isolated
  if (isolated) return false
  const unchanged = (earlier: Earlier): boolean =>
    Object.entries(earlier).every(([unit, prints]) => {
      const now = vouching.get(unit)
      return Object.entries(prints).some(([print, sha]) => now?.get(print) === sha)
    })
  const { earlier, earlierStatic } = record.shared
  return unchanged(earlier) && (!ignoreStatic || unchanged(earlierStatic))
}

/** A record that stands, with the names its tests take in this run. */
export interface Held {
  readonly record: DryRunRecord
  /** The test file, from Stryker's directory, as its test ids name it. */
  readonly file: string
  /** The test file's path, as this run names a test's `fileName`. */
  readonly path: string
}

/** Add to `into` each of `hits` in a file whose hash is now the one `record` kept, under its id now. */
const addHits = (
  into: Record<string, number>,
  hits: readonly Hit[],
  record: DryRunRecord,
  now: ReadonlyMap<string, string>,
  ids: Ids,
): void => {
  for (const [file, place, count] of hits) {
    const id = record.files[file] === now.get(file) ? ids.idOf(file, place) : undefined
    if (id !== undefined) into[id] = (into[id] ?? 0) + count
  }
}

/** What a run's time limits are made from: the fresh run's overhead, and Stryker's timeout factor. */
export interface Timing {
  /**
   * The fresh run's overhead in milliseconds: with isolation on, over the test files it ran;
   * with it off, whole. 0 where none ran.
   */
  readonly overheadMs: number
  readonly factor: number
}

/** `tests` each with `padMs` more time. */
const padded = (tests: readonly TestResult[], padMs: number): TestResult[] =>
  tests.map((t) => ({ ...t, timeSpentMs: t.timeSpentMs + padMs }))

/**
 * A whole dry run's overhead of `count` test files, in milliseconds, from the fresh run's and
 * each used record's: the largest share times `count`, or with isolation off the sum over the
 * distinct runs.
 */
const overheadOf = (freshMs: number, used: readonly DryRunRecord[], count: number): number => {
  const runs = new Map<string, number>()
  let share = freshMs
  for (const { overheadMs, shared } of used) {
    if (shared === undefined) share = Math.max(share, overheadMs)
    else runs.set(shared.run, shared.overheadMs)
  }
  return runs.size === 0 ? share * count : [...runs.values()].reduce((sum, ms) => sum + ms, freshMs)
}

/**
 * The dry run of `fresh`, the run of every test file not held, or of none where it is
 * `undefined`, together with each record of `held`. A test file the fresh run ran is its own.
 * Where any record is used, every test's time is raised to give back the overhead it hides.
 */
export const mergedRun = (
  fresh: CompleteDryRunResult | undefined,
  held: readonly Held[],
  files: readonly Mutated[],
  timing: Timing,
): { readonly result: CompleteDryRunResult; readonly reused: number } => {
  const ids = idsOf(files)
  const now = new Map(files.map((f) => [f.name, f.hash]))
  const ran = new Set((fresh?.tests ?? []).map((t) => fileOfTest(t.id)))
  const tests: TestResult[] = [...(fresh?.tests ?? [])]
  const perTest: Record<string, Record<string, number>> = { ...fresh?.mutantCoverage?.perTest }
  const statics: Record<string, number> = { ...fresh?.mutantCoverage?.static }
  const used: DryRunRecord[] = []
  for (const { record, file, path } of held) {
    if (ran.has(file)) continue
    used.push(record)
    for (const t of record.tests) {
      const base = {
        id: `${file}#${t.test}`,
        name: t.name,
        timeSpentMs: t.timeSpentMs,
        fileName: path,
        ...(t.startPosition === undefined ? {} : { startPosition: { ...t.startPosition } }),
      }
      tests.push(
        t.skipped
          ? { ...base, status: TestStatus.Skipped }
          : { ...base, status: TestStatus.Success },
      )
    }
    for (const [test, hits] of Object.entries(record.perTest)) {
      const into: Record<string, number> = {}
      addHits(into, hits, record, now, ids)
      perTest[`${file}#${test}`] = into
    }
    addHits(statics, record.static, record, now, ids)
  }
  const count = new Set(tests.map((t) => fileOfTest(t.id))).size
  const padMs =
    used.length > 0 && timing.factor > 0
      ? overheadOf(timing.overheadMs, used, count) * Math.max(1, 1 / timing.factor)
      : 0
  return {
    result: {
      status: DryRunStatus.Complete,
      tests: padMs > 0 ? padded(tests, padMs) : tests,
      mutantCoverage: { perTest, static: statics },
    },
    reused: used.length,
  }
}

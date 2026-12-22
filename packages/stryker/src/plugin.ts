// skore's Stryker plugins: a test runner, `skore`, that wraps the project's vitest runner
// and answers a mutant with a kill or a timeout it already saw while nothing that result
// depends on has changed, and a reporter, `skore`, that keeps each timeout and says at the
// end how many results the run reused, and with `skore.explain` why each other mutant ran.
//
// The prints are the ones the project's own skore vitest run keeps, under the label the
// Stryker config names as `skore.label`, read from the store that run uses. skore names
// test files from the directory its run started in: Stryker's own, or the one
// `skore.root` names from it. Stryker's test ids are named from Stryker's directory, so
// each is named from that root before it is looked up, as is each mutated file.
//
// A mutant runs as Stryker would run it wherever the plugin cannot vouch for a result: no
// label, a `coverageAnalysis` other than `perTest`, a mutant with no covering tests named
// (a static one, or a run whose dry run gave no coverage), a mutated file changed since the
// run started, or a record `missOf` refuses (see `kills.ts`).
//
// Stryker's dry run, which learns each test's time and coverage with no mutant active, runs
// only the test files whose kept record does not stand (see `dry-run.ts`); the rest answer
// from their records. It runs whole, as Stryker would run it, and keeps no record, where the
// plugin cannot vouch: no label, a `coverageAnalysis` other than `perTest`, a Vitest instance
// or instrumented file it cannot read, or a mutated file whose original is not where it takes
// Stryker's directory to be. Where any vitest project sets `isolate: false`, a test file run
// without the ones before it can fail for want of what they leave behind, so a run of some
// files that errs or fails a test is discarded, and the whole dry run runs in its place.
//
// Kills, timeouts and dry-run parts are kept and read under the run's record key, which
// adds the mutation config's files and the variables `skore.env` names to the print key
// (see `config.ts`). Each worker makes it from its own Vitest instance. Where it cannot, the
// worker reuses and keeps nothing, and its dry run runs whole. The reporter, in Stryker's
// main process, has no Vitest instance: the dry run's worker hands it the key, or why
// there is none, on the dry run's result.
//
// Stryker's main process times a mutant out by ending its worker, so the worker never sees
// the result: the reporter keeps each timeout, in the main process, from the run options
// Stryker planned for the mutant. Kills are kept by the worker that saw them.
//
// Where `skore.sync` names a git remote, the reporter publishes the records under the
// label's print key to it once the run ends, as `skore --sync` does (see `sync.ts`): the
// project's skore run fetches them, so another machine starts from this one's kills.
//
// Stryker runs this module in its own process and in each worker. It imports the project's
// `@stryker-mutator/vitest-runner` from the project at run time, as Stryker does.

import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { printKey } from "@skore/core/keys"
import { THIS_MACHINE } from "@skore/core/machine"
import { openStore, type Store, storeDir } from "@skore/core/store"
import { notSynced, publishShared } from "@skore/core/sync"
import type { MutantResult, StrykerOptions } from "@stryker-mutator/api/core"
import {
  commonTokens,
  declareFactoryPlugin,
  type Injector,
  PluginKind,
  type PluginContext,
  tokens,
} from "@stryker-mutator/api/plugin"
import type { Reporter } from "@stryker-mutator/api/report"
import {
  type CompleteDryRunResult,
  type DryRunOptions,
  type DryRunResult,
  DryRunStatus,
  type MutantRunOptions,
  type MutantRunResult,
  MutantRunStatus,
  type TestRunner,
  TestStatus,
} from "@stryker-mutator/api/test-runner"
import { type Directories, type RecordKey, recordKeyOf, vitestFilesOf } from "./config.ts"
import {
  decodeDryRun,
  dryRecordOf,
  earlierThan,
  fileOfTest,
  type Held,
  type Mutated,
  mergedRun,
  mutatedOf,
  type Ran,
  reachedIn,
  type Started,
  sharesAsThen,
  staticsIn,
  stands,
} from "./dry-run.ts"
import {
  type Configured,
  decodeKill,
  type KillRecord,
  type Miss,
  missOf,
  type Outcome,
  recordOf,
  REUSED,
  refusalOf,
  skoreOptionsOf,
  unitOfTest,
  unitsOf,
  type Vouching,
} from "./kills.ts"
import { changedSince, identityOf } from "./mutant.ts"

/** Where a run's records are: the store, the key of its prints, and how it names test files. */
interface Place {
  readonly store: Store
  readonly key: string
  /** The directory the skore run started in, which its test files are named from. */
  readonly root: string
  /** The test file a Stryker test id names, from `root`. */
  readonly unitOf: (id: string) => string
}

/** A run's place, with the record key its kills, timeouts and dry-run parts are kept under. */
interface Recorded extends Place {
  readonly records: string
}

/** Where the records are for a Stryker run in `stryker`, its own directory. */
export const placeOf = (options: Configured, stryker: string): Place | undefined => {
  const skore = skoreOptionsOf(options)
  if (skore.label === undefined) return undefined
  const root = resolve(stryker, skore.root ?? ".")
  const from = relative(root, stryker).split(sep).join("/")
  return {
    store: openStore(
      storeDir(root, skore.store === undefined ? undefined : resolve(root, skore.store)),
    ),
    key: printKey({ label: skore.label, machine: THIS_MACHINE, sealed: skore.seal }),
    root,
    unitOf: (id) => posix.join(from, unitOfTest(id)),
  }
}

/**
 * Stryker's directory, from a worker in Stryker's sandbox: the mutant's own file less the
 * path its sandbox copy has inside the sandbox, which is this process's directory.
 */
const rootOf = (options: MutantRunOptions): string | undefined => {
  const inside = relative(process.cwd(), options.sandboxFileName)
  if (inside.startsWith(`..${sep}`) || isAbsolute(inside)) return undefined
  const file = options.activeMutant.fileName
  return file.endsWith(`${sep}${inside}`) ? file.slice(0, -inside.length - 1) : undefined
}

const isTestRunner = (value: unknown): value is TestRunner =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "dryRun") === "function" &&
  typeof Reflect.get(value, "mutantRun") === "function" &&
  typeof Reflect.get(value, "capabilities") === "function"

/** The project's own vitest runner, made by its factory with Stryker's injector. */
const vitestRunner = async (injector: Injector<PluginContext>): Promise<TestRunner> => {
  const entry = createRequire(join(process.cwd(), "package.json")).resolve(
    "@stryker-mutator/vitest-runner",
  )
  const loaded: unknown = await import(pathToFileURL(entry).href)
  const plugins: unknown =
    typeof loaded === "object" && loaded !== null ? Reflect.get(loaded, "strykerPlugins") : []
  const plugin: unknown = Array.isArray(plugins)
    ? plugins.find(
        (p: unknown) => typeof p === "object" && p !== null && Reflect.get(p, "name") === "vitest",
      )
    : undefined
  const factory: unknown =
    typeof plugin === "object" && plugin !== null ? Reflect.get(plugin, "factory") : undefined
  // Its factory takes the injector alone, and makes the runner with it.
  const runner: unknown =
    typeof factory === "function" ? Reflect.apply(factory, undefined, [injector]) : undefined
  if (!isTestRunner(runner))
    throw new Error(`${entry}: no vitest test runner the skore plugin can wrap`)
  return runner
}

/** What the runner decided for one mutant before running it. */
type Decision =
  | { readonly reused: MutantRunResult }
  | { readonly keep: (result: MutantRunResult) => Promise<void> }
  | undefined

/**
 * When this Stryker run started, in milliseconds since the epoch: set as Stryker's own
 * process loads its plugins, before it reads a file, and inherited by every worker it forks.
 */
const STARTED_VARIABLE = "SKORE_STRYKER_STARTED"
process.env[STARTED_VARIABLE] ??= String(Date.now())
const STARTED = Number(process.env[STARTED_VARIABLE])

/**
 * The directory Stryker runs in, set as its own process loads its plugins and inherited by
 * every worker, which runs in a sandbox copy of it.
 */
const DIRECTORY_VARIABLE = "SKORE_STRYKER_DIRECTORY"
process.env[DIRECTORY_VARIABLE] ??= process.cwd()
const STRYKER = process.env[DIRECTORY_VARIABLE]

/** What one worker reads of the store once: prints and their inputs do not change while Stryker runs. */
interface Reading {
  /** The prints that hold now, by test file. */
  readonly holding: () => Promise<ReadonlyMap<string, readonly string[]>>
  /** A print's snapshot now, or `undefined` where it is gone or an input changed since the run started. */
  readonly snapshot: (name: string) => Promise<string | undefined>
  /** The files a print's inputs are, from the skore run's directory, where `snapshot` gives it one. */
  readonly inputs: (name: string) => Promise<ReadonlySet<string> | undefined>
}

export const readingOf = (place: Place): Reading => {
  let held: Promise<ReadonlyMap<string, readonly string[]>> | undefined
  type Snapshot = { readonly sha: string; readonly paths: readonly string[] } | undefined
  const snapshots = new Map<string, Promise<Snapshot>>()
  const snapshotOf = (name: string): Promise<Snapshot> => {
    const known = snapshots.get(name)
    if (known !== undefined) return known
    const made = place.store
      .snapshot(place.key, name, place.root)
      .then((s) => (s === undefined || changedSince(s.paths, STARTED) ? undefined : s))
    snapshots.set(name, made)
    return made
  }
  return {
    holding: () => {
      held ??= place.store.holding(place.key, place.root)
      return held
    },
    snapshot: async (name) => (await snapshotOf(name))?.sha,
    inputs: async (name) => {
      const paths = (await snapshotOf(name))?.paths
      return paths === undefined ? undefined : new Set(paths.map((p) => nameFrom(place.root, p)))
    },
  }
}

/** `path` named from `root`, with `/` between its parts. */
const nameFrom = (root: string, path: string): string => relative(root, path).split(sep).join("/")

/** The prints of each of `units` that hold now, each with its snapshot. */
const vouchingFor = async (
  units: readonly string[],
  reading: Reading,
): Promise<ReadonlyMap<string, Vouching>> => {
  const held = await reading.holding()
  const each = await Promise.all(
    units.map(async (unit): Promise<[string, Vouching]> => {
      const names = held.get(unit) ?? []
      const shas = await Promise.all(names.map(reading.snapshot))
      const vouched = names.flatMap((name, at): [string, string][] => {
        const sha = shas[at]
        return sha === undefined ? [] : [[name, sha]]
      })
      return [unit, new Map(vouched)]
    }),
  )
  return new Map(each)
}

/** What is known of one mutant before it runs: why it runs regardless, or its record and why that cannot stand. */
type Judgment =
  | { readonly runs: string }
  | {
      readonly identity: string
      readonly units: readonly string[]
      readonly vouching: ReadonlyMap<string, Vouching>
      readonly record: KillRecord | undefined
      readonly miss: Miss | undefined
    }

const judge = async (
  place: Recorded,
  options: MutantRunOptions,
  reading: Reading,
): Promise<Judgment> => {
  const mutant = options.activeMutant
  if (options.mutantActivation === "static")
    return { runs: "a static mutant, which Stryker gives no per-test coverage" }
  const filter = options.testFilter
  if (filter === undefined || filter.length === 0)
    return { runs: "Stryker named no test covering it" }
  // Stryker's locations are into the file as the run started.
  if (changedSince([mutant.fileName], STARTED))
    return { runs: `${relative(process.cwd(), mutant.fileName)} changed since the run started` }
  const identity = identityOf(
    { ...mutant, file: relative(place.root, mutant.fileName) },
    readFileSync(mutant.fileName, "utf8"),
  )
  // Read before anything is awaited: the reporter judges each mutant as Stryker plans the
  // run, and must see its record as it stood then, before a worker replaces it.
  const recorded = place.store.kill(place.records, identity)
  const units = unitsOf(filter, place.unitOf)
  const vouching = await vouchingFor(units, reading)
  const record = decodeKill(await recorded)
  return { identity, units, vouching, record, miss: missOf(record, units, vouching, place.unitOf) }
}

/** The result a reused record answers with. */
const answerOf = (record: KillRecord): MutantRunResult =>
  record.status === "Timeout"
    ? { status: MutantRunStatus.Timeout, reason: `${REUSED}${record.failureMessage}` }
    : {
        status: MutantRunStatus.Killed,
        killedBy: [...record.killedBy],
        failureMessage: `${REUSED}${record.failureMessage}`,
        nrOfTests: 0,
      }

/** Keep `result` as the record of the mutant `judged` is of, where its file is still the one Stryker read. */
const keep = async (
  place: Recorded,
  options: MutantRunOptions,
  judged: Judgment,
  result: {
    readonly status: Outcome
    readonly killedBy: readonly string[]
    readonly failureMessage: string
  },
): Promise<void> => {
  if ("runs" in judged) return
  if (changedSince([options.activeMutant.fileName], STARTED)) return
  const kept = recordOf(result, judged.units, judged.vouching, place.unitOf)
  if (kept !== undefined)
    await place.store.keepKill(place.records, judged.identity, JSON.stringify(kept))
}

const decide = async (
  place: Recorded,
  options: MutantRunOptions,
  reading: Reading,
): Promise<Decision> => {
  const judged = await judge(place, options, reading)
  if ("runs" in judged) return undefined
  if (judged.record !== undefined && judged.miss === undefined)
    return { reused: answerOf(judged.record) }
  return {
    // A timeout the worker sees is kept by the reporter, which sees every timeout.
    keep: async (result) => {
      if (result.status !== MutantRunStatus.Killed) return
      await keep(place, options, judged, { ...result, status: "Killed" })
    },
  }
}

/** What the plugin reads of the Vitest instance the inner runner made in `init`. */
interface Listing {
  /** Whether every vitest project runs each test file in isolation. */
  readonly isolated: boolean
  /** Every test file vitest would run, each once. */
  readonly files: readonly string[]
}

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined

/** The test files and isolation of `inner`'s Vitest instance, or `undefined` where it has none it can read. */
const listingOf = async (inner: TestRunner): Promise<Listing | undefined> => {
  const ctx = fieldOf(inner, "ctx")
  const projects = fieldOf(ctx, "projects")
  const glob = fieldOf(ctx, "globTestSpecifications")
  if (!Array.isArray(projects) || typeof glob !== "function") return undefined
  const isolated = projects.every(
    (p: unknown) => fieldOf(fieldOf(p, "config"), "isolate") !== false,
  )
  const specs: unknown = await Reflect.apply(glob, ctx, [])
  if (!Array.isArray(specs)) return undefined
  const files = specs.map((spec: unknown) => fieldOf(spec, "moduleId"))
  if (!files.every((f) => typeof f === "string")) return undefined
  return { isolated, files: [...new Set(files)] }
}

/** When each test file of `inner`'s last run started, by path: only those Vitest ran are in it. */
const startsOf = (inner: TestRunner): ReadonlyMap<string, Started> => {
  const state = fieldOf(fieldOf(inner, "ctx"), "state")
  const get = fieldOf(state, "getFiles")
  const files: unknown = typeof get === "function" ? Reflect.apply(get, state, []) : []
  const starts = new Map<string, Started>()
  for (const file of Array.isArray(files) ? files : []) {
    const path = fieldOf(file, "filepath")
    const at = fieldOf(fieldOf(file, "result"), "startTime")
    if (typeof path !== "string") continue
    const known = starts.get(path) ?? { first: Infinity, last: -Infinity }
    starts.set(path, {
      first: Math.min(known.first, typeof at === "number" ? at : -Infinity),
      last: Math.max(known.last, typeof at === "number" ? at : Infinity),
    })
  }
  return starts
}

/**
 * Keep the runs `inner` makes from now on out of Vitest's cache of results, and return what
 * undoes that, or `undefined` where the cache is not shaped as Vitest 4's or 5's. Vitest runs
 * first the test files its cache says failed last, so a test file that failed for want of one
 * before it would run before it in the whole dry run too, and in the next Stryker run.
 */
const holdResults = (inner: TestRunner): (() => void) | undefined => {
  const cache = fieldOf(fieldOf(inner, "ctx"), "cache")
  const results = fieldOf(cache, "results")
  const [owner, name] =
    typeof fieldOf(cache, "_update") === "function"
      ? [cache, "_update"]
      : [results, "updateResults"]
  if (typeof owner !== "object" || owner === null) return undefined
  if (typeof fieldOf(owner, name) !== "function") return undefined
  Object.defineProperty(owner, name, { value: () => undefined, configurable: true })
  return () => {
    Reflect.deleteProperty(owner, name)
  }
}

/**
 * Each mutated file of a dry run, from its copy in the sandbox, named by its original in
 * Stryker's directory. `undefined` where a copy is not in the sandbox or cannot be read, or
 * where an original is not there: then the directory named as Stryker's is not the one the
 * sandbox was copied from, as when the variable naming it was inherited from another run,
 * and no name would match a print's inputs.
 */
const mutatedIn = (
  files: readonly string[] | undefined,
  place: Place,
  at: Directories,
): Mutated[] | undefined => {
  if (files === undefined) return undefined
  const insides = files.map((file) => relative(at.sandbox, file))
  if (insides.some((inside) => inside.startsWith(`..${sep}`) || isAbsolute(inside)))
    return undefined
  const originals = insides.map((inside) => join(at.stryker, inside))
  if (!originals.every((original) => existsSync(original))) return undefined
  try {
    return files.map((file, index) =>
      mutatedOf(nameFrom(place.root, originals[index] ?? file), readFileSync(file, "utf8")),
    )
  } catch {
    return undefined
  }
}

/** The files the inputs of each print `vouching` names are, by print name. */
const inputsOf = async (
  vouching: ReadonlyMap<string, Vouching>,
  reading: Reading,
): Promise<ReadonlyMap<string, ReadonlySet<string>>> => {
  const names = new Set<string>()
  for (const of of vouching.values()) for (const name of of.keys()) names.add(name)
  const each = await Promise.all(
    [...names].map(
      async (name): Promise<[string, ReadonlySet<string> | undefined]> => [
        name,
        await reading.inputs(name),
      ],
    ),
  )
  const known = new Map<string, ReadonlySet<string>>()
  for (const [name, inputs] of each) if (inputs !== undefined) known.set(name, inputs)
  return known
}

/**
 * What a dry run through the plugin tells the reporter: how many test files it reused and
 * the record key, or why there is no record key.
 */
const DRY_RUN_MARK = "skoreDryRun"

/** A run of some test files, or of none, and its overhead as Stryker counts it. */
interface Timed {
  readonly fresh: DryRunResult | undefined
  /** The run's wall time less every test's own, in milliseconds. */
  readonly overheadMs: number
}

const timedRun = async (
  inner: TestRunner,
  dry: DryRunOptions,
  testFiles: string[],
): Promise<Timed> => {
  if (testFiles.length === 0) return { fresh: undefined, overheadMs: 0 }
  const started = performance.now()
  const fresh = await inner.dryRun({ ...dry, testFiles })
  const grossMs = performance.now() - started
  const tests = fresh.status === DryRunStatus.Complete ? fresh.tests : []
  const netMs = tests.reduce((sum, t) => sum + t.timeSpentMs, 0)
  return { fresh, overheadMs: Math.max(0, grossMs - netMs) }
}

/** Whether a run completed with no test failed. */
const passed = (fresh: DryRunResult | undefined): boolean =>
  fresh === undefined ||
  (fresh.status === DryRunStatus.Complete &&
    fresh.tests.every((t) => t.status !== TestStatus.Failed))

/** A test file of a dry run: its path, and its name from the skore run's directory. */
interface Unit {
  readonly path: string
  /** The file as its test ids name it. */
  readonly file: string
  readonly unit: string
}

/** A dry run of the test files in `toRun`, with the records of `held` to answer for the rest. */
interface Partly {
  readonly held: readonly Held[]
  readonly toRun: readonly Unit[]
  readonly timed: Timed
}

/**
 * `units` run but for those `standing` answers for. With isolation off, a test file can fail
 * without the held ones before it, where a whole run passes: then all of `units` run instead.
 */
const ranWith = async (
  inner: TestRunner,
  dry: DryRunOptions,
  units: readonly Unit[],
  standing: readonly Held[],
  isolated: boolean,
): Promise<Partly> => {
  const run = (some: readonly Unit[]): Promise<Timed> =>
    timedRun(
      inner,
      dry,
      some.map((u) => u.path),
    )
  const reusing = new Set(standing.map((h) => h.path))
  const toRun = units.filter((u) => !reusing.has(u.path))
  if (isolated || toRun.length === 0 || toRun.length === units.length)
    return { held: standing, toRun, timed: await run(toRun) }
  const release = holdResults(inner)
  if (release !== undefined) {
    const timed = await run(toRun)
      .catch(() => undefined)
      .finally(release)
    if (timed !== undefined && passed(timed.fresh)) return { held: standing, toRun, timed }
  }
  return { held: [], toRun: units, timed: await run(units) }
}

/** What a dry run's records are judged by and made from. */
interface Basis {
  readonly mutated: readonly Mutated[]
  readonly vouching: ReadonlyMap<string, Vouching>
  readonly inputs: ReadonlyMap<string, ReadonlySet<string>>
}

/** Keep a record of each of `units` that `fresh` ran and has a print holding. */
const keepParts = async (
  place: Recorded,
  fresh: CompleteDryRunResult,
  units: readonly Unit[],
  basis: Basis,
  overheadMs: number,
  /** When each test file started, under `isolate: false`; `undefined` with isolation on. */
  starts: ReadonlyMap<string, Started> | undefined,
): Promise<void> => {
  const { mutated, vouching, inputs } = basis
  const run = randomUUID()
  const reached = reachedIn(fresh.mutantCoverage, mutated)
  const statics = staticsIn(fresh.mutantCoverage, mutated)
  const namedBy = (unit: string): ReadonlySet<string> => {
    const named = new Set<string>()
    for (const name of vouching.get(unit)?.keys() ?? [])
      for (const input of inputs.get(name) ?? []) named.add(input)
    return named
  }
  const ran = new Map<string, Ran>()
  for (const { path, file, unit } of units) {
    const started = starts?.get(path)
    // Vitest leaves out a test file that reaches no mutated file: it ran before nothing.
    if (started === undefined) continue
    ran.set(unit, {
      unit,
      reached: reached.get(file) ?? new Set(),
      prints: vouching.get(unit) ?? new Map(),
      inputs: namedBy(unit),
      started,
    })
  }
  const ranFiles = new Set(fresh.tests.map((t) => fileOfTest(t.id))).size
  const keeping = units.map(async (of) => {
    const tests = fresh.tests.filter((t) => t.id.startsWith(`${of.file}#`))
    if (tests.length === 0) return
    const prints = vouching.get(of.unit) ?? new Map<string, string>()
    const here = ran.get(of.unit)
    // Under `isolate: false`, a test file whose run cannot be found has no order to keep.
    if (starts !== undefined && here === undefined) return
    const origin =
      here === undefined
        ? { overheadMs: overheadMs / ranFiles }
        : { shared: { run, overheadMs, ...earlierThan(here, [...ran.values()], statics) } }
    const named = here?.inputs ?? namedBy(of.unit)
    const record = dryRecordOf(tests, fresh.mutantCoverage, mutated, prints, named, origin)
    if (record !== undefined)
      await place.store.keepDryRun(place.records, of.unit, JSON.stringify(record))
  })
  await Promise.all(keeping)
}

type Mark = { readonly reused: number; readonly records: string } | { readonly why: string }

const marked = (result: DryRunResult, mark: Mark): DryRunResult =>
  Object.assign(result, { [DRY_RUN_MARK]: mark })

/**
 * The record key of a worker's run, whose Vitest instance is `inner`'s. The vitest runner's
 * own setup file is left out: it writes it into each sandbox, under a name of the worker's,
 * and adds it to every project's `setupFiles`, so it has no original to read.
 */
const recordKeyIn = (
  inner: TestRunner,
  options: Configured,
  place: Place,
  at: Directories = { stryker: STRYKER, sandbox: process.cwd() },
): RecordKey => {
  const own = fieldOf(inner, "localSetupFile")
  return recordKeyOf({
    options,
    printKey: place.key,
    vitest: vitestFilesOf(fieldOf(inner, "ctx"))?.filter((file) => file !== own),
    at,
    started: STARTED,
    env: process.env,
  })
}

/**
 * Stryker's dry run, `dry`, with every test file whose record stands answered from it and
 * the rest run by `inner`, which keeps a record of each that ran and has a print holding.
 */
export const dryRunOf = async (
  inner: TestRunner,
  dry: DryRunOptions,
  place: Recorded,
  reading: Reading,
  options: Pick<StrykerOptions, "timeoutFactor" | "ignoreStatic">,
  at: Directories = { stryker: STRYKER, sandbox: process.cwd() },
): Promise<DryRunResult> => {
  const listing = await listingOf(inner)
  const mutated = mutatedIn(dry.files, place, at)
  if (listing === undefined || mutated === undefined || listing.files.length === 0)
    return marked(await inner.dryRun(dry), { reused: 0, records: place.records })
  const { isolated } = listing
  const wanted = dry.testFiles === undefined ? undefined : new Set(dry.testFiles)
  const units = listing.files
    .filter((path) => wanted?.has(path) ?? true)
    .map((path): Unit => {
      const file = nameFrom(process.cwd(), path)
      return { path, file, unit: place.unitOf(file) }
    })
  const vouching = await vouchingFor(
    units.map((u) => u.unit),
    reading,
  )
  const inputs = await inputsOf(vouching, reading)
  const records = await Promise.all(
    units.map(async ({ path, file, unit }): Promise<Held | undefined> => {
      const record = decodeDryRun(await place.store.dryRun(place.records, unit))
      const stood =
        record !== undefined &&
        sharesAsThen(record, isolated, options.ignoreStatic, vouching) &&
        stands(record, vouching.get(unit) ?? new Map(), (p) => inputs.get(p), mutated)
      return stood ? { record, file, path } : undefined
    }),
  )
  const standing = records.filter((r) => r !== undefined)
  const { held, toRun, timed } = await ranWith(inner, dry, units, standing, isolated)
  const { fresh, overheadMs } = timed
  if (fresh !== undefined && fresh.status !== DryRunStatus.Complete) return fresh
  const ranFiles = new Set((fresh?.tests ?? []).map((t) => fileOfTest(t.id))).size
  const shareMs = ranFiles === 0 ? 0 : overheadMs / ranFiles
  const timing = { overheadMs: isolated ? shareMs : overheadMs, factor: options.timeoutFactor }
  const { result, reused } = mergedRun(fresh, held, mutated, timing)
  // With isolation off, a failed test stops the files after it, which then report no coverage.
  if (fresh !== undefined && (isolated || passed(fresh)))
    await keepParts(
      place,
      fresh,
      toRun,
      { mutated, vouching, inputs },
      overheadMs,
      isolated ? undefined : startsOf(inner),
    )
  return marked(result, { reused, records: place.records })
}

const createRunner = (injector: Injector<PluginContext>): TestRunner => {
  const options = injector.resolve(commonTokens.options)
  const refused = refusalOf(options)
  const ready = vitestRunner(injector)
  // `init` awaits it: until then, a failure to load is not yet anyone's to report.
  ready.catch(() => undefined)
  // Per worker, found from its dry run or its first mutant: where its records are, or why
  // it keeps none.
  type Found = { readonly place: Recorded; readonly reading: Reading } | { readonly why: string }
  let found: Found | undefined
  const find = (inner: TestRunner, place: Place): Found => {
    const key = recordKeyIn(inner, options, place)
    return "why" in key
      ? key
      : { place: { ...place, records: key.records }, reading: readingOf(place) }
  }
  return {
    capabilities: async () => (await ready).capabilities(),
    init: async () => {
      await (await ready).init?.()
    },
    dryRun: async (dry) => {
      const inner = await ready
      const place = refused === undefined ? placeOf(options, STRYKER) : undefined
      if (place === undefined) return inner.dryRun(dry)
      found ??= find(inner, place)
      if ("why" in found) return marked(await inner.dryRun(dry), { why: found.why })
      return dryRunOf(inner, dry, found.place, found.reading, options)
    },
    mutantRun: async (run) => {
      const inner = await ready
      if (refused !== undefined) return inner.mutantRun(run)
      if (found === undefined) {
        const root = rootOf(run)
        const place = root === undefined ? undefined : placeOf(options, root)
        found = place === undefined ? undefined : find(inner, place)
      }
      const decision =
        found === undefined || "why" in found
          ? undefined
          : await decide(found.place, run, found.reading)
      if (decision !== undefined && "reused" in decision) return decision.reused
      const result = await inner.mutantRun(run)
      await decision?.keep(result)
      return result
    },
    dispose: async () => {
      await (await ready).dispose?.()
    },
  }
}
createRunner.inject = tokens(commonTokens.injector)

/** The statuses of mutants a test run was spent on. */
const RAN = new Set<MutantResult["status"]>(["Killed", "Survived", "Timeout", "RuntimeError"])

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`

/** Why a run whose dry run said `dry` has no record key, where it has none. */
const unrecorded = (dry: DryReuse | undefined): string | undefined =>
  dry?.records !== undefined
    ? undefined
    : (dry?.why ??
      "its dry run did not run through the skore test runner, which makes the record key")

/**
 * Why no kill could be reused: the run's settings, no record key, or no print under its
 * label holding.
 */
const whyNone = async (
  options: Configured,
  stryker: string,
  dry: DryReuse | undefined,
): Promise<string | undefined> => {
  const refused = refusalOf(options)
  if (refused !== undefined) return refused
  const place = placeOf(options, stryker)
  if (place === undefined) return undefined
  const why = unrecorded(dry)
  if (why !== undefined) return why
  const printed = await place.store.printed(place.key, place.root)
  return printed.length === 0
    ? `no print under the skore.label "${skoreOptionsOf(options).label ?? ""}" holds`
    : undefined
}

/** A miss in words, naming the input that moved where a print no longer holds. */
const sayMiss = (
  miss: Miss,
  record: KillRecord | undefined,
  file: string,
  misses: ReadonlyMap<string, string>,
): string => {
  const then = record?.status === "Timeout" ? "the timeout" : "the kill"
  switch (miss.kind) {
    case "unrecorded":
      return `no kill or timeout is recorded for it in this text of ${file}: a new mutant, or ${file} changed`
    case "left":
      return miss.killer
        ? `${miss.unit}, which killed it, no longer covers it`
        : `${miss.unit} covered it at ${then} and no longer does`
    case "joined":
      return `${miss.unit} covers it now and did not at ${then}`
    case "unheld": {
      const why = misses.get(miss.unit)
      return `no print of ${miss.unit} holds${why === undefined ? "" : `: ${why}`}`
    }
    case "changed":
      return `no print of ${miss.unit} holds with every input byte for byte as it was at ${then}`
  }
}

/** A mutant as the explanation names it: its file from Stryker's directory, its line, and its replacement. */
const mutantName = (options: MutantRunOptions): string => {
  const mutant = options.activeMutant
  return `${relative(process.cwd(), mutant.fileName)}:${String(mutant.location.start.line + 1)} ${mutant.replacement}`
}

/**
 * What a dry run says: how much of it was reused, as test files answered from records of
 * every test file in it, and the run's record key or why it has none.
 */
interface DryReuse {
  readonly reused: number
  readonly total: number
  readonly records: string | undefined
  readonly why: string | undefined
}

/** What a completed dry run says of its reuse: none, where the plugin did not answer it. */
const dryReuseOf = (result: DryRunResult): DryReuse | undefined => {
  if (result.status !== DryRunStatus.Complete) return undefined
  const mark = fieldOf(result, DRY_RUN_MARK)
  const reused = fieldOf(mark, "reused")
  const records = fieldOf(mark, "records")
  const why = fieldOf(mark, "why")
  const total = new Set(result.tests.map((t) => fileOfTest(t.id))).size
  return {
    reused: typeof reused === "number" ? reused : 0,
    total,
    records: typeof records === "string" ? records : undefined,
    why: typeof why === "string" ? why : undefined,
  }
}

/** The reporter's closing line. */
const closingLine = (
  kills: number,
  timeouts: number,
  ran: number,
  dry: DryReuse | undefined,
  why: string | undefined,
): string => {
  const reused =
    timeouts === 0
      ? plural(kills, "kill", "kills")
      : `${plural(kills, "kill", "kills")} and ${plural(timeouts, "timeout", "timeouts")}`
  const dryPart =
    dry === undefined
      ? ""
      : `, dry run reused for ${String(dry.reused)} of ${plural(dry.total, "test file", "test files")}`
  const line = `skore: ${reused} reused, ${plural(ran, "mutant", "mutants")} ran${dryPart}`
  return `${line}${why === undefined ? "" : ` — no kill reused: ${why}`}`
}

const isReused = (result: Readonly<MutantResult>): boolean =>
  (result.status === "Killed" || result.status === "Timeout") &&
  (result.statusReason ?? "").startsWith(REUSED)

/** `place` with the record key the dry run's worker made, once a dry run gave one. */
const recordedAt = (place: Place | undefined, dry: DryReuse | undefined): Recorded | undefined =>
  place === undefined || dry?.records === undefined ? undefined : { ...place, records: dry.records }

/** Publish the records under `place`'s print key to the git remote `sync`, as `skore --sync` does. */
const publishTo = async (sync: string, place: Place): Promise<void> => {
  const at = { cwd: place.root, remote: sync, store: place.store }
  const keys = { prints: [place.key], tree: undefined, units: [], passes: [] }
  const unsynced = await publishShared(at, keys)
  if (unsynced !== undefined) process.stderr.write(notSynced(sync, unsynced))
}

const createReporter = (options: Configured): Reporter => {
  const stryker = process.cwd()
  const refused = refusalOf(options)
  const place = refused === undefined ? placeOf(options, stryker) : undefined
  const { explain, sync } = skoreOptionsOf(options)
  let reading: Reading | undefined
  const readingHere = (at: Place): Reading => {
    reading ??= readingOf(at)
    return reading
  }
  let dry: DryReuse | undefined
  /** The run options Stryker planned for each mutant it runs, by its id. */
  const planned = new Map<string, MutantRunOptions>()
  /** Why each planned mutant would not be reused, worked out before any of them ran. */
  const reasons = new Map<string, Promise<string>>()
  const kept: Promise<void>[] = []
  const ranIds: string[] = []
  let kills = 0
  let timeouts = 0

  const reasonFor = async (
    run: MutantRunOptions,
    misses: Promise<ReadonlyMap<string, string>>,
  ): Promise<string> => {
    if (refused !== undefined) return refused
    if (place === undefined) return "the Stryker config names no skore.label"
    const at = recordedAt(place, dry)
    if (at === undefined) return unrecorded(dry) ?? "no record key"
    const judged = await judge(at, run, readingHere(place))
    if ("runs" in judged) return judged.runs
    if (judged.miss === undefined) return "its record held as the run was planned"
    return sayMiss(
      judged.miss,
      judged.record,
      relative(stryker, run.activeMutant.fileName),
      await misses,
    )
  }

  return {
    onDryRunCompleted: ({ result }) => {
      dry = dryReuseOf(result)
    },
    onMutationTestingPlanReady: ({ mutantPlans }) => {
      const misses =
        explain && place !== undefined
          ? place.store.misses(place.key, place.root)
          : Promise.resolve(new Map<string, string>())
      for (const plan of mutantPlans) {
        // `PlanKind` is not imported: `@stryker-mutator/api/core` reads a file of its own as it loads,
        // which the bundle does not ship.
        if (!("runOptions" in plan)) continue
        planned.set(plan.mutant.id, plan.runOptions)
        if (explain) {
          const reason = reasonFor(plan.runOptions, misses)
          reason.catch(() => undefined)
          reasons.set(plan.mutant.id, reason)
        }
      }
    },
    onMutantTested: (result) => {
      if (isReused(result)) {
        if (result.status === "Killed") kills += 1
        else timeouts += 1
        return
      }
      if (!RAN.has(result.status)) return
      ranIds.push(result.id)
      const run = planned.get(result.id)
      const at = recordedAt(place, dry)
      if (result.status !== "Timeout" || at === undefined || run === undefined) return
      const keeping = judge(at, run, readingHere(at)).then((judged) =>
        keep(at, run, judged, {
          status: "Timeout",
          killedBy: [],
          failureMessage: result.statusReason ?? "",
        }),
      )
      keeping.catch(() => undefined)
      kept.push(keeping)
    },
    wrapUp: async () => {
      await Promise.all(kept)
      const why = kills + timeouts === 0 ? await whyNone(options, stryker, dry) : undefined
      const out = [closingLine(kills, timeouts, ranIds.length, dry, why)]
      if (explain && ranIds.length > 0) {
        const each = await Promise.all(
          ranIds.map(async (id) => {
            const run = planned.get(id)
            const reason = (await reasons.get(id)) ?? "Stryker planned no run of it"
            return { name: run === undefined ? `mutant ${id}` : mutantName(run), reason }
          }),
        )
        out.push("Why each mutant ran:")
        for (const { name, reason } of each.toSorted((a, b) =>
          a.name.localeCompare(b.name, "en", { numeric: true }),
        ))
          out.push(`  ${name} — ${reason}`)
      }
      process.stdout.write(`${out.join("\n")}\n`)
      if (sync !== undefined && place !== undefined) await publishTo(sync, place)
    },
  }
}
createReporter.inject = tokens(commonTokens.options)

/** What Stryker loads from this module, by these names. @public */
export const strykerPlugins = [
  declareFactoryPlugin(PluginKind.TestRunner, "skore", createRunner),
  declareFactoryPlugin(PluginKind.Reporter, "skore", createReporter),
]

/** The `skore` options, for Stryker to check a config against. @public */
export const strykerValidationSchema = {
  $schema: "http://json-schema.org/draft-07/schema",
  type: "object",
  properties: {
    skore: {
      description: "Where skore's Stryker plugins read the project's skore prints.",
      type: "object",
      additionalProperties: false,
      default: {},
      properties: {
        label: {
          description: "The label of the project's skore vitest run, as its --label names it.",
          type: "string",
        },
        seal: {
          description: "The tools that run seals, as its --seal names them.",
          type: "array",
          items: { type: "string" },
          default: [],
        },
        store: {
          description: "Where that run keeps its records, as its --store names it, from root.",
          type: "string",
        },
        root: {
          description:
            "The directory that run started in, from the directory Stryker runs in. Default: the same directory.",
          type: "string",
        },
        explain: {
          description: "Whether the skore reporter says why each mutant that ran was not reused.",
          type: "boolean",
          default: false,
        },
        sync: {
          description:
            "The git remote the skore reporter publishes the run's records to when it ends, as that run's --sync names it.",
          type: "string",
        },
        env: {
          description:
            "Environment variables whose values a kill, a timeout or a dry-run part was made under: a record made under other values is not reused.",
          type: "array",
          items: { type: "string" },
          default: [],
        },
        inputs: {
          description:
            "Files the mutation config depends on beyond the Stryker config, the Vitest config, its imports and its setup files, from the directory Stryker runs in.",
          type: "array",
          items: { type: "string" },
          default: [],
        },
      },
    },
  },
}

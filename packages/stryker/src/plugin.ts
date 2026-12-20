// skore's Stryker plugins: a test runner, `skore`, that wraps the project's vitest runner
// and answers a mutant with a kill it already saw while nothing that kill depends on has
// changed, and a reporter, `skore`, that says at the end how many kills the run reused.
//
// The prints are the ones the project's own skore vitest run keeps, under the label the
// Stryker config names as `skore.label`, read from the store that run uses. Stryker runs
// the tests in a sandbox, so test ids and the store are named from the project's root:
// skore and Stryker run from the same directory.
//
// A mutant runs as Stryker would run it wherever the plugin cannot vouch for a kill: no
// label, a `coverageAnalysis` other than `perTest`, a mutant with no covering tests named
// (a static one, or a run whose dry run gave no coverage), a covering test file without a
// print that held at the kill and holds now, or a mutant whose function changed.
//
// Stryker runs this module in its own process and in each worker. It imports the project's
// `@stryker-mutator/vitest-runner` from the project at run time, as Stryker does.

import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { printKey } from "@skore/core/keys"
import { THIS_MACHINE } from "@skore/core/machine"
import { openStore, type Store, storeDir } from "@skore/core/store"
import type { MutantResult } from "@stryker-mutator/api/core"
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
  type KilledMutantRunResult,
  type MutantRunOptions,
  type MutantRunResult,
  MutantRunStatus,
  type TestRunner,
} from "@stryker-mutator/api/test-runner"
import {
  type Configured,
  decodeKill,
  recordOf,
  REUSED,
  refusalOf,
  reusable,
  skoreOptionsOf,
  unitsOf,
} from "./kills.ts"
import { identityOf } from "./mutant.ts"

/** Where a run's records are: the store, the key of its prints, and the project's root. */
interface Place {
  readonly store: Store
  readonly key: string
  readonly root: string
}

const placeOf = (options: Configured, root: string): Place | undefined => {
  const skore = skoreOptionsOf(options)
  if (skore.label === undefined) return undefined
  return {
    store: openStore(
      storeDir(root, skore.store === undefined ? undefined : resolve(root, skore.store)),
    ),
    key: printKey({ label: skore.label, machine: THIS_MACHINE, sealed: skore.seal }),
    root,
  }
}

/**
 * The project's root, from a worker in Stryker's sandbox: the mutant's own file less the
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
  | { readonly reused: KilledMutantRunResult }
  | { readonly keep: (result: MutantRunResult) => Promise<void> }
  | undefined

const decide = async (
  place: Place,
  options: MutantRunOptions,
  holding: () => Promise<ReadonlyMap<string, readonly string[]>>,
): Promise<Decision> => {
  const filter = options.testFilter
  if (filter === undefined || filter.length === 0 || options.mutantActivation === "static")
    return undefined
  const mutant = options.activeMutant
  const identity = identityOf(
    { ...mutant, file: relative(place.root, mutant.fileName) },
    readFileSync(mutant.fileName, "utf8"),
  )
  if (identity === undefined) return undefined
  const units = unitsOf(filter)
  const held = await holding()
  const record = decodeKill(await place.store.kill(place.key, identity))
  if (record !== undefined && reusable(record, units, held))
    return {
      reused: {
        status: MutantRunStatus.Killed,
        killedBy: [...record.killedBy],
        failureMessage: `${REUSED}${record.failureMessage}`,
        nrOfTests: 0,
      },
    }
  return {
    keep: async (result) => {
      if (result.status !== MutantRunStatus.Killed) return
      const kept = recordOf(result, units, held)
      if (kept !== undefined) await place.store.keepKill(place.key, identity, JSON.stringify(kept))
    },
  }
}

const createRunner = (injector: Injector<PluginContext>): TestRunner => {
  const options = injector.resolve(commonTokens.options)
  const refused = refusalOf(options)
  const ready = vitestRunner(injector)
  // `init` awaits it: until then, a failure to load is not yet anyone's to report.
  ready.catch(() => undefined)
  // Per worker, found from its first mutant: prints do not change while Stryker runs.
  let place: Place | undefined
  let held: Promise<ReadonlyMap<string, readonly string[]>> | undefined
  const holding = (at: Place): Promise<ReadonlyMap<string, readonly string[]>> => {
    held ??= at.store.holding(at.key, at.root)
    return held
  }
  return {
    capabilities: async () => (await ready).capabilities(),
    init: async () => {
      await (await ready).init?.()
    },
    dryRun: async (dry) => (await ready).dryRun(dry),
    mutantRun: async (run) => {
      const inner = await ready
      if (refused !== undefined) return inner.mutantRun(run)
      const root = place?.root ?? rootOf(run)
      place ??= root === undefined ? undefined : placeOf(options, root)
      const at = place
      const decision = at === undefined ? undefined : await decide(at, run, () => holding(at))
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

/** Why no kill could be reused: the run's settings, or no print holding under its label. */
const whyNone = async (options: Configured, root: string): Promise<string | undefined> => {
  const refused = refusalOf(options)
  if (refused !== undefined) return refused
  const place = placeOf(options, root)
  if (place === undefined) return undefined
  const printed = await place.store.printed(place.key, root)
  return printed.length === 0
    ? `no print under the skore.label "${skoreOptionsOf(options).label ?? ""}" holds`
    : undefined
}

const createReporter = (options: Configured): Reporter => {
  let reused = 0
  let ran = 0
  return {
    onMutantTested: (result) => {
      if (result.status === "Killed" && (result.statusReason ?? "").startsWith(REUSED)) reused += 1
      else if (RAN.has(result.status)) ran += 1
    },
    wrapUp: async () => {
      const why = reused === 0 ? await whyNone(options, process.cwd()) : undefined
      const line = `skore: ${plural(reused, "kill", "kills")} reused, ${plural(ran, "mutant", "mutants")} ran`
      process.stdout.write(`${line}${why === undefined ? "" : ` — no kill reused: ${why}`}\n`)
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
          description: "Where that run keeps its records, as its --store names it.",
          type: "string",
        },
      },
    },
  },
}

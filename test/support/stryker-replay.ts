// Runs skore's Stryker plugins without Stryker, on what a real Stryker run planned and found:
// `node stryker-replay.ts <args>` in a project that run's `tape.json` and sandbox are in, or a
// copy of it. `stryker.ts` starts it.
//
// Each step loads the plugins afresh, as each Stryker run does, and hands them what Stryker
// would: the options it read, less its config file's own, which are read again; the project's
// own vitest runner, on Stryker's own instrumented files; and each mutant as Stryker planned
// it. The dry run is Vitest's, run then. Only the outcome of a mutant that runs is the tape's,
// so a step may change anything a mutant's outcome does not depend on: a config, an
// environment variable, or a record, and not a test or a mutated file.

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { isRecord, known } from "./project.ts"

/** A mutant as Stryker reports it, planned or tested: the parts a flow or a replay reads. */
export interface Tested {
  readonly id: string
  readonly fileName: string
  readonly replacement: string
  readonly location: { readonly start: { readonly line: number } }
  readonly status: string
  readonly statusReason?: string
  readonly killedBy?: readonly string[]
  readonly coveredBy?: readonly string[]
  readonly static?: boolean
}

interface RunOptions {
  readonly timeout: number
  readonly testFilter?: readonly string[]
  readonly activeMutant: { readonly id: string }
}

/** What the `tape` reporter writes of a run in `dir`. */
export interface Tape {
  readonly dir: string
  readonly options: Readonly<Record<string, unknown>>
  readonly plans: readonly { readonly mutant: Tested; readonly runOptions?: RunOptions }[]
  readonly tested: readonly Tested[]
}

/**
 * One run of the plugins: the files it first writes, from the project, its environment, and
 * the options its command line would set.
 */
export interface Step {
  readonly options?: Readonly<Record<string, unknown>>
  readonly files?: Readonly<Record<string, string>>
  readonly env?: Readonly<Record<string, string>>
}

/** What a step gave: what the reporter printed, the tests the dry run ran, and each mutant's outcome. */
export interface Replayed {
  readonly out: string
  readonly dry: readonly string[]
  readonly tested: readonly Tested[]
}

const isTape = (value: unknown): value is Tape =>
  isRecord(value) && Array.isArray(value["plans"]) && Array.isArray(value["tested"])

interface Args {
  readonly plugin: string
  readonly sandbox: string
  readonly log: string
  readonly steps: readonly Step[]
}

const isArgs = (value: unknown): value is Args => isRecord(value) && Array.isArray(value["steps"])

interface Result {
  readonly status: string
  readonly killedBy?: readonly string[]
  readonly failureMessage?: string
  readonly reason?: string
}

interface Runner {
  init: () => Promise<void>
  dryRun: (options: object) => Promise<object>
  mutantRun: (options: RunOptions) => Promise<Result>
  dispose: () => Promise<void>
}

interface Reporter {
  onDryRunCompleted: (event: object) => void
  onMutationTestingPlanReady: (event: object) => void
  onMutantTested: (result: Tested) => void
  wrapUp: () => Promise<void>
}

/** The part of Stryker's injector the two test runner factories use. */
interface Injector {
  readonly resolve: (token: string) => unknown
  readonly provideValue: (token: string, value: unknown) => Injector
  readonly injectClass: (made: RunnerClass) => Runner
}

type RunnerClass = (new (...args: readonly unknown[]) => Runner) & {
  readonly inject: readonly string[]
}

interface Plugins {
  readonly strykerPlugins: readonly [
    { readonly factory: (injector: Injector) => Runner },
    { readonly factory: (options: object) => Reporter },
  ]
}

const isPlugins = (value: unknown): value is Plugins =>
  isRecord(value) && Array.isArray(value["strykerPlugins"])

/** What the vitest runner answers for a mutant that Stryker then reported as `m`. */
const resultOf = (m: Tested): Result => {
  const reason = m.statusReason ?? ""
  if (m.status === "Killed")
    return { status: "killed", killedBy: m.killedBy ?? [], failureMessage: reason }
  return m.status === "Timeout" ? { status: "timeout", reason } : { status: "survived" }
}

/** `m` as Stryker reports it once `result` came back for it. */
const reportedAs = (m: Tested, result: Result): Tested =>
  result.status === "killed"
    ? {
        ...m,
        status: "Killed",
        statusReason: result.failureMessage ?? "",
        killedBy: result.killedBy ?? [],
      }
    : result.status === "timeout"
      ? { ...m, status: "Timeout", statusReason: result.reason ?? "" }
      : { ...m, status: "Survived" }

/** An injector of `values` whose vitest runner answers each mutant from `tested`. */
const injectorOf = (
  values: Readonly<Record<string, unknown>>,
  tested: ReadonlyMap<string, Tested>,
): Injector => ({
  resolve: (token) => values[token],
  provideValue: (token, value) => injectorOf({ ...values, [token]: value }, tested),
  injectClass: (Made) => {
    const runner = new Made(...Made.inject.map((token) => values[token]))
    runner.mutantRun = ({ activeMutant: { id } }) => {
      const found = tested.get(id)
      return found === undefined
        ? Promise.reject(new Error(`the tape has no mutant ${id}`))
        : Promise.resolve(resultOf(found))
    }
    return runner
  },
})

const LOGGER = {
  isDebugEnabled: () => false,
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
}

/** The project's files copied into the sandbox, as Stryker makes one, but for those of `mutated`. */
const refresh = (dir: string, sandbox: string, mutated: ReadonlySet<string>): void => {
  const left = new Set(["node_modules", ".git", ".store", ".stryker-tmp"])
  for (const name of readdirSync(dir).filter((n) => !left.has(n)))
    cpSync(join(dir, name), join(sandbox, name), {
      recursive: true,
      filter: (path) => !mutated.has(path),
    })
}

/** What the reporter prints while `run` goes on. */
const printed = async (run: () => Promise<void>): Promise<string> => {
  const write = process.stdout.write.bind(process.stdout)
  let out = ""
  process.stdout.write = (text: string | Uint8Array) => {
    out += String(text)
    return true
  }
  try {
    await run()
  } finally {
    process.stdout.write = write
  }
  return out
}

const { plugin, sandbox, log, steps } = known(JSON.parse(process.argv[2] ?? ""), isArgs)
const dir = process.cwd()
const text = readFileSync("tape.json", "utf8")
const { dir: made } = known(JSON.parse(text), isTape)
// The run may have been made in the project this one is a copy of, in a sandbox of the same name.
const tape = known(JSON.parse(text.replaceAll(made, dir)), isTape)
const tested = new Map(tape.tested.map((m) => [m.id, m]))
const mutated = new Set(tape.plans.map(({ mutant }) => mutant.fileName))

/** The options Stryker would read now: the tape's, with those of the config file as it stands. */
const optionsNow = (): Readonly<Record<string, unknown>> => {
  const config = known(JSON.parse(readFileSync("stryker.config.json", "utf8")), isRecord)
  const { skore: _, ...rest } = tape.options
  const vitest = { ...known(rest["vitest"], isRecord), ...known(config["vitest"] ?? {}, isRecord) }
  return { ...rest, ...config, vitest }
}

const play = async (step: Step, turn: number): Promise<Replayed> => {
  for (const [file, content] of Object.entries(step.files ?? {})) writeFileSync(file, content)
  refresh(dir, sandbox, mutated)
  rmSync(log, { force: true })
  // The plugin takes a file modified after it was loaded as one changed during the run.
  await wait(20)
  delete process.env["SKORE_STRYKER_STARTED"]
  Object.assign(process.env, step.env, { DRY_LOG: log, SKORE_STRYKER_DIRECTORY: dir })
  const loaded: unknown = await import(`${pathToFileURL(plugin).href}?turn=${String(turn)}`)
  const [runs, reports] = known(loaded, isPlugins).strykerPlugins
  const options = { ...optionsNow(), ...step.options }
  const reporter = reports.factory(options)

  process.chdir(sandbox)
  const runner = runs.factory(injectorOf({ options, logger: LOGGER }, tested))
  await runner.init()
  const result = await runner.dryRun({
    timeout: 60_000,
    coverageAnalysis: options["coverageAnalysis"],
    disableBail: false,
    files: [...mutated].map((file) => join(sandbox, relative(dir, file))),
  })
  reporter.onDryRunCompleted({ result })
  reporter.onMutationTestingPlanReady({ mutantPlans: tape.plans })
  const done: Tested[] = []
  for (const { mutant, runOptions } of tape.plans) {
    const was = tested.get(mutant.id) ?? mutant
    const covered = runOptions !== undefined && runOptions.testFilter?.length !== 0
    // oxlint-disable-next-line no-await-in-loop -- a worker runs its mutants in turn
    const now = covered ? reportedAs(was, await runner.mutantRun(runOptions)) : was
    reporter.onMutantTested(now)
    done.push(now)
  }
  await runner.dispose()
  process.chdir(dir)
  const out = await printed(() => reporter.wrapUp())
  for (const name of Object.keys(step.env ?? {})) delete process.env[name]
  const dry = existsSync(log) ? readFileSync(log, "utf8").split("\n") : []
  return { out, dry: dry.filter((l) => l !== ""), tested: done }
}

const all: Replayed[] = []
// oxlint-disable-next-line no-await-in-loop -- each step starts from the records the last one left
for (const [turn, step] of steps.entries()) all.push(await play(step, turn))
writeFileSync("replayed.json", JSON.stringify(all))

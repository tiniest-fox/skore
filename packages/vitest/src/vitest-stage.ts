// A vitest stage, run in a process of its own so the recording hook can load into it: the
// runner plugin starts this file with the session's environment, `NODE_OPTIONS` included,
// and the hook takes this process for vitest's runner by its name (see `profile` in
// `plugin.ts`). It reads the stage from `SKORE_STAGE` and writes how it ended, as JSON,
// to `SKORE_STAGE_RESULT`.
//
// It runs vitest through its Node API, from the package's own install, in the package's
// directory, with no printing reporter of vitest's unless the words name one:
//
// - **It is named as it starts**, `→ <command>`, since a suite takes minutes and a console
//   is otherwise blank meanwhile; **a pass is one line**:
//   `✓ <command> — test files: N ran, M already proven`.
// - **A failure is reported from vitest's structured errors** (`report.ts`).
// - **What reaches this process's stdout and stderr while it runs is held back**, and
//   printed only under a failure's report, trimmed and cut in the middle.
// - **Proven files are not run again.** The files `SKORE_UNITS_PROVEN` names are left out
//   of the suite before it runs.
// - **Each passing file is recorded** as that file finishes, in every file `SKORE_UNITS_OUT`
//   names (one path a line), one path a line, whole line and newline in one write — so a run
//   that fails or is killed still keeps what it proved.
// - **Where the run records, the setup file is listed with no project config.** This puts
//   `setup.ts` first in each resolved project's `setupFiles`, so it claims a test file before
//   any other setup runs, marks it to be evaluated again for each test file, as vitest marks
//   the setup files a config names, and adds it alone to that project's `server.fs.allow`: jsdom and
//   happy-dom load a setup file through Vite's server as `/@fs/…`, which refuses a file
//   outside the list. vitest reads `setupFiles` when it serializes a run and Vite reads
//   `fs.allow` on each request, so a change made after `createVitest` resolves and before
//   anything runs is seen by both.
//
// Paths in both unit files are from the directory the run started in — the root — because
// one label can cover several packages, and two packages can share a path below their own
// directory.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"
import { cutMiddle, trimmedOutput } from "@skore/core/output"
import type { Outcome, Stage } from "@skore/core/plugin"
import { branchBase, holdsTree } from "@skore/core/tree"
import type { UserConsoleLog } from "vitest"
import type * as VitestNodeModule from "vitest/node"
import type {
  Reporter,
  SerializedError,
  TestModule,
  TestProject,
  TestSpecification,
} from "vitest/node"
import {
  type Changes,
  changesOf,
  heldBackFiles,
  NO_SELECTION,
  Refused,
  type Selection,
  selectionOf,
} from "./related.ts"
import { type FailedError, type Failure, failureReport } from "./report.ts"

type VitestNode = typeof VitestNodeModule

/** A test stage: a stage whose text is vitest's own command. */
type TestStage = Stage

/** The setup file that claims each test file for the recording hook. */
const SETUP = fileURLToPath(
  new URL(import.meta.url.endsWith(".mjs") ? "./setup.mjs" : "./setup.ts", import.meta.url),
)

const ROOT = process.cwd()

/** How long the loop may take to drain once the stage has ended: vitest's own teardown. */
const DRAIN_MS = 10_000

const variable = (name: string): string | undefined => {
  const value = process.env[name]
  return value === undefined || value === "" ? undefined : value
}

/** The files already proven, from the root. */
/** The lines of the file the variable `name` names, or none. */
const linesOf = (name: string): ReadonlySet<string> => {
  const file = variable(name)
  if (file === undefined || !existsSync(file)) return new Set()
  return new Set(readFileSync(file, "utf8").split("\n"))
}

/** Of the files already proven, the ones only a print vouches for, from the root. */
const printedFiles = (): ReadonlySet<string> => linesOf("SKORE_UNITS_PRINTED")

const provenFiles = (): ReadonlySet<string> => linesOf("SKORE_UNITS_PROVEN")

/** How a test stage chooses its files under `--related`: the tables, and what changed. */
interface Related {
  readonly selection: Selection
  /** `undefined` where git could not say, and vitest's own `--changed` chooses instead. */
  readonly changes: Changes | undefined
  /** Where the branch began, for vitest's `--changed`. */
  readonly base: string
}

/** This process's stdout as it is before the stage holds it back. */
const write = process.stdout.write.bind(process.stdout)

/** Prints a line of this program's own, which the stage's held output never swallows. */
const say = (text: string): void => {
  write(text)
}

/**
 * Appends each test file that passes to each of `outs`. Only `passed`: a file with a failing
 * or skipped test is not proven, so it runs again.
 */
const unitsReporter = (outs: readonly string[]): Reporter => ({
  onTestModuleEnd: (module: TestModule) => {
    if (module.state() !== "passed") return
    const line = `${relative(ROOT, module.moduleId)}\n`
    for (const out of outs) appendFileSync(out, line)
  },
})

const quoted = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`

const escaped = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const failedError = (error: SerializedError): FailedError => {
  const diff: unknown = error["diff"]
  return {
    message: error.message,
    ...(error.name === undefined ? {} : { name: error.name }),
    ...(typeof diff === "string" ? { diff } : {}),
    ...(error.stacks === undefined ? {} : { stacks: error.stacks }),
  }
}

/**
 * Every failure in one file: its own errors, its suites' — a failing `beforeAll` lands
 * there — and its tests'. A test is run again by its file and its own name as `-t` reads
 * it; anything else by its file.
 */
const failuresOf = (
  stage: TestStage,
  module: TestModule,
  console: ReadonlyMap<string, readonly string[]>,
): readonly Failure[] => {
  const file = module.moduleId
  const byFile = `${stage.script} ${relative(stage.dir, file)}`
  const own = (
    id: string,
    name: string,
    errors: readonly SerializedError[],
    rerun: string,
  ): Failure => ({
    file,
    name,
    errors: errors.map(failedError),
    console: console.get(id) ?? [],
    rerun,
  })
  const errors = module.errors()
  return [
    ...(errors.length > 0 ? [own(module.id, "", errors, byFile)] : []),
    ...[...module.children.allSuites()]
      .filter((suite) => suite.errors().length > 0)
      .map((suite) => own(suite.id, suite.fullName, suite.errors(), byFile)),
    ...[...module.children.allTests("failed")].map((test) =>
      own(
        test.id,
        test.fullName,
        test.result().errors ?? [],
        `${byFile} -t ${quoted(escaped(test.name))}`,
      ),
    ),
  ]
}

/** What one run of a stage left for the report: its files and its failures. */
interface StageRun {
  readonly ran: number
  readonly failures: readonly Failure[]
}

/** A reporter that keeps what each test wrote and, at the run's end, what failed. */
const failureReporter = (stage: TestStage): { reporter: Reporter; run: () => StageRun } => {
  const console = new Map<string, string[]>()
  let run: StageRun = { ran: 0, failures: [] }
  const reporter: Reporter = {
    onUserConsoleLog: (log: UserConsoleLog) => {
      if (log.taskId === undefined) return
      console.set(log.taskId, [...(console.get(log.taskId) ?? []), log.content])
    },
    onTestRunEnd: (modules, unhandled) => {
      // In path order: vitest finishes files in whatever order its workers do.
      const sorted = [...modules].sort((a, b) => a.moduleId.localeCompare(b.moduleId))
      run = {
        ran: modules.length,
        failures: [
          ...sorted.flatMap((module) => failuresOf(stage, module, console)),
          ...(unhandled.length > 0
            ? [
                {
                  file: "",
                  name: "",
                  errors: unhandled.map(failedError),
                  console: [],
                  rerun: undefined,
                },
              ]
            : []),
        ],
      }
    },
  }
  return { reporter, run: () => run }
}

/**
 * Holds back what this process's stdout and stderr are written while a test stage runs,
 * until `release` hands it over, in the order it was written.
 *
 * vitest pipes each `forks` worker's stdout and stderr into this process's own streams, so a
 * child a test spawns with inherited stdio writes here, past vitest's console capture: git's
 * hints from a test that makes a scratch repository reached the top of every passing run.
 * Held by replacing each stream's `write`, rather than handing vitest streams of its own, so
 * what this process writes meanwhile — a global setup, Vite's warnings — is held as well. A
 * child holding this process's own descriptors — one the main process or a `threads` worker
 * starts — writes past it: Node cannot point a descriptor it holds anywhere else.
 */
const holdOutput = (): { release: () => string } => {
  const chunks: Buffer[] = []
  const restores = [process.stdout, process.stderr].map((stream) => {
    const original = stream.write.bind(stream)
    stream.write = (
      chunk: Uint8Array | string,
      encoding?: BufferEncoding | ((error?: Error | null) => void),
      done?: (error?: Error | null) => void,
    ): boolean => {
      chunks.push(
        typeof chunk === "string"
          ? Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8")
          : Buffer.from(chunk),
      )
      const callback = typeof encoding === "function" ? encoding : done
      if (callback !== undefined) process.nextTick(callback)
      return true
    }
    return () => {
      stream.write = original
    }
  })
  return {
    release: () => {
      for (const restore of restores) restore()
      return Buffer.concat(chunks).toString("utf8")
    },
  }
}

/** How a test stage ended once vitest has decided, from what it ran and what was proven. */
const verdict = (
  stage: TestStage,
  run: StageRun,
  skipped: { readonly proven: number; readonly byPrint: number },
  passed: boolean,
): Outcome => {
  const byPrint = skipped.byPrint === 0 ? "" : ` (${skipped.byPrint} by print)`
  const counts = `test files: ${run.ran} ran, ${skipped.proven} already proven${byPrint}`
  if (passed) return { passed, text: `✓ ${stage.command} — ${counts}\n` }
  const report = failureReport(ROOT, run.failures)
  // Where vitest failed with nothing to name — no test file found, say — what it said
  // about it is below, with the rest of what the run printed.
  return {
    passed,
    text:
      report === ""
        ? `${counts}\n\nvitest failed and named no failing test.\n`
        : `${counts}\n\n${report}`,
  }
}

/**
 * The setup file evaluated again for each test file, as vitest evaluates every setup file
 * its config named: vitest marks those to run through its own module runner as it creates
 * each project's resolver, before this lists one more. Left out, the published package's
 * `setup.mjs`, under `node_modules`, is imported by Node itself, which evaluates it once a
 * process, so a worker under `isolate: false` claims only its first test file. Reached
 * through vitest's internals; where they are not shaped so, nothing changes, and a later
 * test file in a worker keeps no print.
 */
const inlineSetup = (project: TestProject, file: string): void => {
  const resolver: unknown = Reflect.get(project, "_resolver")
  const options: unknown =
    typeof resolver === "object" && resolver !== null ? Reflect.get(resolver, "options") : undefined
  const inline: unknown =
    typeof options === "object" && options !== null
      ? Reflect.get(options, "inlineFiles")
      : undefined
  if (!Array.isArray(inline)) return
  for (const id of [file, pathToFileURL(file).href]) if (!inline.includes(id)) inline.push(id)
}

/** The recording setup file first in each project's `setupFiles`, and allowed by its server. */
const listRecording = (projects: readonly TestProject[], file: string): void => {
  for (const project of projects) {
    const setup = project.config.setupFiles
    if (!setup.includes(file)) setup.unshift(file)
    inlineSetup(project, file)
    const allow = project.vite.config.server.fs.allow
    if (!allow.includes(file)) allow.push(file)
  }
}

const isVitestNode = (loaded: unknown): loaded is VitestNode =>
  typeof loaded === "object" &&
  loaded !== null &&
  typeof Reflect.get(loaded, "createVitest") === "function" &&
  typeof Reflect.get(loaded, "parseCLI") === "function"

/**
 * vitest's colors off where nobody reads them as colors. `tinyrainbow`, which vitest colors
 * with, turns them on for any stream whose `TERM` is not `dumb`, a pipe included, and
 * vitest's own command line turns them off only under an agent — so through the Node API
 * the report a run prints carried `\x1b[2m` in every failing test's name. Turned off
 * where vitest turns them, so a person at a terminal keeps them.
 *
 * **Two ways, because the project's vitest may be either.** vitest 5 bundles `tinyrainbow`
 * and exports its switch from `vitest/node`, so it is turned off once that has loaded.
 * vitest 4 and earlier resolve `tinyrainbow` beside themselves, where a module colors a
 * separator once as it is evaluated, so there it is turned off before vitest loads.
 */
const switchOff = (colors: unknown): void => {
  const disable: unknown =
    typeof colors === "object" && colors !== null
      ? Reflect.get(colors, "disableDefaultColors")
      : undefined
  if (typeof disable === "function") Reflect.apply(disable, undefined, [])
}

/** vitest 4's `tinyrainbow`, beside it; none beside vitest 5, which bundles its own. */
const besideColors = (entry: string): string | undefined => {
  try {
    return createRequire(entry).resolve("tinyrainbow")
  } catch {
    return undefined
  }
}

/** The project's own `vitest/node`, resolved from the package as its scripts would. */
const vitestOf = async (dir: string): Promise<VitestNode> => {
  const entry = createRequire(join(dir, "package.json")).resolve("vitest/node")
  const beside = process.stdout.isTTY ? undefined : besideColors(entry)
  if (beside !== undefined) switchOff(await import(pathToFileURL(beside).href))
  const loaded: unknown = await import(pathToFileURL(entry).href)
  if (!isVitestNode(loaded)) throw new Refused(`${entry}: not a vitest this can run`)
  if (!process.stdout.isTTY) switchOff(loaded)
  return loaded
}

/** What a related stage prints where it leaves out a `held_back:` test, before the files. */
export const HELD_BACK = "Test files held back, as no changed file matches their `when`:"

const fromRoot = (spec: TestSpecification): string => relative(ROOT, spec.moduleId)

/** Paths from the root, once each, sorted: vitest's order varies between runs. */
const named = (specs: readonly TestSpecification[]): string =>
  [...new Set(specs.map(fromRoot))].sort().join(" ")

/**
 * The files a related stage runs, less the `held_back:` tests no changed file unlocks, after
 * saying which those are and, where some of the rest are proven, which ran. A held-back file
 * already proven stays, for the count, since it would not run either way.
 */
const relatedSpecs = (
  specs: readonly TestSpecification[],
  selection: Selection,
  changes: Changes,
  proven: ReadonlySet<string>,
): readonly TestSpecification[] => {
  const held = heldBackFiles(selection, changes.diffed)
  const left = specs.filter((spec) => held.has(fromRoot(spec)) && !proven.has(fromRoot(spec)))
  const kept = specs.filter((spec) => !left.includes(spec))
  if (left.length > 0) say(`${HELD_BACK} ${named(left)}\n`)
  const unproven = kept.filter((spec) => !proven.has(fromRoot(spec)))
  // Which files missed, so the next miss can be traced to its files without the database.
  if (unproven.length > 0 && unproven.length < kept.length) say(`  ran: ${named(unproven)}\n`)
  return kept
}

/** vitest's options for what `--related` selects: the changed files, or its own `--changed`. */
const selecting = (related: Related | undefined): Record<string, unknown> => {
  if (related === undefined) return {}
  if (related.changes === undefined) return { changed: related.base, passWithNoTests: true }
  return { related: related.changes.changed.map((file) => resolve(ROOT, file)) }
}

const noneSelected = (stage: TestStage): Outcome => ({
  passed: true,
  text: `✓ ${stage.command} — no test file selected\n`,
})

/** One run of vitest for a test stage, passing by the exit code vitest itself decides on. */
const runVitest = async (
  stage: TestStage,
  proven: ReadonlySet<string>,
  related: Related | undefined,
): Promise<Outcome> => {
  const changes = related?.changes
  if (changes?.changed.length === 0) return noneSelected(stage)
  const node = await vitestOf(stage.dir)
  const { filter, options } = node.parseCLI(stage.text)
  // `--reporter` arrives under its own name rather than the `reporters` it aliases, so both
  // are read. A reporter the words name runs beside this program's own.
  const { reporters, ...rest } = options
  const asked: unknown[] = [reporters, Reflect.get(rest, "reporter")].flat()
  Reflect.deleteProperty(rest, "reporter")
  const out = variable("SKORE_UNITS_OUT")
  const recording = variable("SKORE_RECORDING_DIR") === undefined ? undefined : SETUP
  const failures = failureReporter(stage)
  process.chdir(stage.dir)
  process.exitCode = 0
  const vitest = await node.createVitest("test", {
    ...rest,
    ...selecting(related),
    watch: false,
    run: true,
    root: stage.dir,
    reporters: [
      ...asked.filter((name): name is string => typeof name === "string"),
      failures.reporter,
      ...(out === undefined ? [] : [unitsReporter(out.split("\n"))]),
    ],
  })
  let skipped = 0
  let byPrint = 0
  try {
    if (recording !== undefined) listRecording(vitest.projects, recording)
    const all = await vitest.getRelevantTestSpecifications(filter)
    const chosen =
      related === undefined || changes === undefined
        ? all
        : relatedSpecs(all, related.selection, changes, proven)
    if (changes !== undefined && chosen.length === 0) return noneSelected(stage)
    say(`→ ${stage.command}\n`)
    const left = chosen.filter((spec) => !proven.has(fromRoot(spec)))
    skipped = chosen.length - left.length
    const printed = printedFiles()
    byPrint = chosen.filter((spec) => printed.has(fromRoot(spec))).length
    if (skipped === 0 && changes === undefined) {
      await vitest.start(filter).catch((error: unknown) => {
        // What `vitest run` does with an empty selection: `passWithNoTests` has already
        // decided the exit code, and its default reporter would say why it failed.
        // Matched by its code: its `name` is the plain `Error` it extends.
        if (!(error instanceof Error && Reflect.get(error, "code") === "VITEST_FILES_NOT_FOUND")) {
          throw error
        }
        if (process.exitCode !== 0) console.log(stripVTControlCharacters(error.message))
      })
    } else if (left.length > 0) {
      await vitest.standalone()
      await vitest.runTestSpecifications([...left], false)
    }
  } finally {
    await vitest.close()
    process.chdir(ROOT)
  }
  return verdict(stage, failures.run(), { proven: skipped, byPrint }, process.exitCode === 0)
}

/**
 * One test stage, with what it printed held back: dropped where it passed, and under the
 * report where it failed. Where the run throws, what it printed goes to stderr ahead of the
 * error, so nothing it said is lost to the crash.
 */
const runStage = async (
  stage: TestStage,
  proven: ReadonlySet<string>,
  related: Related | undefined,
): Promise<Outcome> => {
  const held = holdOutput()
  const outcome = await runVitest(stage, proven, related).catch((error: unknown) => {
    process.stderr.write(held.release())
    throw error
  })
  const printed = trimmedOutput(held.release())
  if (outcome.passed || printed.length === 0) return outcome
  return {
    passed: false,
    text: `${outcome.text}\nPrinted outside any test's console output:\n\n${cutMiddle(printed, stage.command).join("\n")}\n`,
  }
}

/** What the runner plugin hands this process, from `SKORE_STAGE`. */
interface Asked {
  readonly stage: TestStage
  readonly related?: Readonly<Partial<Record<"since" | "base" | "select", string>>>
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const asked = (): Asked => {
  const value: unknown = JSON.parse(variable("SKORE_STAGE") ?? "null")
  const stage: unknown = isRecord(value) ? value["stage"] : undefined
  if (!isRecord(stage)) throw new Refused("SKORE_STAGE names no stage")
  const { command, dir, text, script } = stage
  if (
    typeof command !== "string" ||
    typeof dir !== "string" ||
    typeof text !== "string" ||
    typeof script !== "string"
  )
    throw new Refused("SKORE_STAGE names no stage")
  const related: unknown = isRecord(value) ? value["related"] : undefined
  if (!isRecord(related)) return { stage: { command, dir, text, script } }
  const fields: Record<string, string> = {}
  for (const name of ["since", "base", "select"]) {
    const v: unknown = related[name]
    if (typeof v === "string") fields[name] = v
  }
  return { stage: { command, dir, text, script }, related: fields }
}

const relatedOf = async (given: Asked["related"]): Promise<Related | undefined> => {
  if (given === undefined) return undefined
  const selection = given.select === undefined ? NO_SELECTION : selectionOf(ROOT, given.select)
  const base = branchBase(ROOT, given.base)
  const from = given.since !== undefined && holdsTree(ROOT, given.since) ? given.since : base
  return { selection, changes: await changesOf(ROOT, selection, from), base }
}

const main = async (): Promise<Outcome> => {
  const { stage, related } = asked()
  // What `vitest`'s own command line sets before it creates anything.
  process.env["TEST"] = "true"
  process.env["VITEST"] = "true"
  process.env["NODE_ENV"] ??= "test"
  return runStage(stage, provenFiles(), await relatedOf(related))
}

const outcome = await main().catch((error: unknown): Outcome => {
  if (!(error instanceof Refused)) throw error
  return { passed: false, text: `${error.message}\n` }
})
const result = variable("SKORE_STAGE_RESULT")
if (result !== undefined) writeFileSync(result, JSON.stringify(outcome))
else write(outcome.text)
// Left to drain, as vitest's own command line leaves, and out after a grace only where
// something a suite left open holds the loop. Called straight after `close`, `process.exit`
// sometimes landed while Vite's native transform threads were still winding down, and the
// process then hung in its own exit, asleep.
const code = outcome.passed ? 0 : 1
process.exitCode = code
setTimeout(() => process.exit(code), DRAIN_MS).unref()

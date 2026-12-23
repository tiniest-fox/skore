// Stryker for the flows: a project whose Stryker config names the skore plugins, a run of it,
// a copy of a project whose run is over, and a replay of that run through the plugins alone.
//
// A Stryker run costs seconds however few its mutants, so a run several cases start from is
// made once and its project copied, and runs that do not depend on each other go side by side.

import { spawn } from "node:child_process"
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { CLI, isRecord, known, ownEnv, project, REPO } from "./project.ts"
import type { Replayed, Step, Tape, Tested } from "./stryker-replay.ts"

/** The plugin Stryker loads: the source, or the published package's where `SKORE_TEST_STRYKER` names it. */
const PLUGIN =
  process.env["SKORE_TEST_STRYKER"] ?? join(REPO, "packages", "stryker", "src", "plugin.ts")

const STRYKER = join(REPO, "node_modules", "@stryker-mutator", "core", "bin", "stryker.js")

const REPLAY = fileURLToPath(new URL("stryker-replay.ts", import.meta.url))

export const LABEL = "unit"

/**
 * A Stryker reporter that writes what a replay needs to `tape.json`: the options Stryker read,
 * how it planned each mutant, and what became of it. Where `PLAN_ONLY` is set, it then takes
 * the tests from each plan, so Stryker goes on to run no mutant: it reports each as uncovered.
 */
const TAPE_REPORTER = `import { writeFileSync } from "node:fs"
function create(options) {
  const tape = { dir: process.cwd(), options, plans: [], tested: [] }
  return {
    onMutationTestingPlanReady({ mutantPlans }) {
      tape.plans = structuredClone(mutantPlans)
      if (process.env.PLAN_ONLY)
        for (const { runOptions } of mutantPlans) if (runOptions) runOptions.testFilter = []
    },
    onMutantTested(result) { tape.tested.push(result) },
    wrapUp() { writeFileSync("tape.json", JSON.stringify(tape)) },
  }
}
create.inject = ["options"]
export const strykerPlugins = [{ kind: "Reporter", name: "tape", factory: create }]
`

/** The text of a Stryker config with the skore plugins, `skoreOptions` and `extra`. */
export const configOf = (skoreOptions: object | undefined, extra: object = {}): string =>
  `${JSON.stringify({
    testRunner: "skore",
    plugins: ["@stryker-mutator/vitest-runner", PLUGIN, "./tape.mjs"],
    coverageAnalysis: "perTest",
    mutate: ["src/**/*.js"],
    reporters: ["skore", "tape"],
    concurrency: 2,
    // A replay runs in the sandbox, whose files hold Stryker's own instrumentation.
    cleanTempDir: false,
    ...(skoreOptions === undefined ? {} : { skore: skoreOptions }),
    ...extra,
  })}\n`

/**
 * What became of each mutant, by its file, line and replacement: `reused`, or its status. One
 * of a mutator the config turns off is left out.
 */
export type Outcomes = Readonly<Record<string, string>>

/** How Stryker planned each mutant: the tests it named as covering it, and whether it was static. */
type Planned = Readonly<
  Record<string, { readonly coveredBy: readonly string[]; readonly static: boolean }>
>

export interface Mutated {
  /** The reporter's closing line. */
  readonly line: string
  readonly outcomes: Outcomes
  /** The tests its dry run ran, by the name each passes to `ran`, sorted. */
  readonly dry: readonly string[]
}

export interface Ran extends Mutated {
  /** The lines the reporter printed after its closing line. */
  readonly explained: readonly string[]
  readonly planned: Planned
  /** The time limit Stryker planned for each mutant it ran. */
  readonly limits: Readonly<Record<string, number>>
}

/** Stryker counts lines from 0 in a plan and from 1 in a result: `first` is which. */
const nameOf = (dir: string, m: Tested, first: 0 | 1): string =>
  `${m.fileName.slice(dir.length + 1)}:${String(m.location.start.line + 1 - first)} ${m.replacement}`

const outcomesOf = (dir: string, tested: readonly Tested[]): Outcomes =>
  Object.fromEntries(
    tested
      .filter((m) => m.status !== "Ignored")
      .map((m) => {
        const reused = m.statusReason?.startsWith("reused by skore: ") === true
        const outcome = reused
          ? m.status === "Killed"
            ? "reused"
            : `reused ${m.status}`
          : m.status
        return [nameOf(dir, m, 1), outcome]
      }),
  )

const plannedOf = (dir: string, tape: Tape): Planned =>
  Object.fromEntries(
    tape.plans.map(({ mutant }) => [
      nameOf(dir, mutant, 0),
      { coveredBy: (mutant.coveredBy ?? []).toSorted(), static: mutant.static === true },
    ]),
  )

/** Of the mutants Stryker runs: one it settles itself, or that no test covers, has no limit that matters. */
const limitsOf = (dir: string, tape: Tape): Readonly<Record<string, number>> =>
  Object.fromEntries(
    tape.plans.flatMap(({ mutant, runOptions }) =>
      runOptions === undefined || runOptions.testFilter?.length === 0
        ? []
        : [[nameOf(dir, mutant, 0), runOptions.timeout]],
    ),
  )

/** How many Stryker, skore and replay processes run at once: each keeps about a core busy. */
const AT_ONCE = Math.max(2, availableParallelism())
let running = 0
const waiting: (() => void)[] = []

/** Node run on `args` in `cwd` once there is room for it, and what it wrote; throws where it fails. */
const node = async (cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = {}) => {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go))
  else running += 1
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd,
        env: { ...ownEnv(), ...env },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let out = ""
      let err = ""
      child.stdout.setEncoding("utf8").on("data", (text: string) => (out += text))
      child.stderr.setEncoding("utf8").on("data", (text: string) => (err += text))
      child.on("error", reject)
      child.on("close", (status) => {
        if (status === 0) resolve(out)
        else reject(new Error(`${args.join(" ")} exited ${String(status)}:\n${out}${err}`))
      })
    })
  } finally {
    // The next one takes this one's room, or it is given back.
    const next = waiting.shift()
    if (next === undefined) running -= 1
    else next()
  }
}

/** The tests of `dir` run through skore under `LABEL`. */
export const tests = async (dir: string, more: readonly string[] = []): Promise<void> => {
  const store = ["--store", join(dir, ".store")]
  await node(dir, [CLI, ...store, ...more, "--label", LABEL, "--", "vitest", "run"])
}

const isTape = (value: unknown): value is Tape =>
  isRecord(value) && Array.isArray(value["plans"]) && Array.isArray(value["tested"])

const isReplays = (value: unknown): value is readonly Replayed[] => Array.isArray(value)

const readTape = (dir: string): Tape =>
  known(JSON.parse(readFileSync(join(dir, "tape.json"), "utf8")), isTape)

/** The lines `test/ran.js` wrote to `log`, sorted. */
const dryIn = (log: string): readonly string[] =>
  existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((l) => l !== "")
        .toSorted()
    : []

/** What a run is given beyond its config: words of its command line, and environment variables. */
interface Given {
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  /** Whether Stryker stops short of running any mutant, for a case that reads only its dry run and plan. */
  readonly planOnly?: boolean
}

/** Stryker run in `dir` as the project's own. */
export const stryker = async (
  dir: string,
  { args = [], env, planOnly = false }: Given = {},
): Promise<Ran> => {
  const log = `${dir}.dry.log`
  rmSync(log, { force: true })
  const out = await node(dir, [STRYKER, "run", ...args], {
    ...env,
    DRY_LOG: log,
    PLAN_ONLY: planOnly ? "1" : "",
  })
  const lines = out.split("\n")
  const at = lines.findIndex((l) => l.startsWith("skore: "))
  const rest = at < 0 ? [] : lines.slice(at + 1)
  const end = rest.findIndex((l, i) => i > 0 && !l.startsWith("  "))
  const tape = readTape(dir)
  return {
    line: lines[at] ?? out,
    explained: rest[0] === "Why each mutant ran:" ? rest.slice(0, end < 0 ? undefined : end) : [],
    outcomes: outcomesOf(dir, tape.tested),
    dry: dryIn(log),
    planned: plannedOf(dir, tape),
    limits: limitsOf(dir, tape),
  }
}

/** For a run that tests few mutants: a second worker costs more to start than it saves. */
export const ONE_WORKER = ["--concurrency", "1"]

/** The dry run and plan of Stryker in a copy of `from`, with the project's own vitest runner and no skore plugin. */
export const unplugged = (from: string, given: Given = {}): Promise<Ran> => {
  const dir = copyOf(from)
  const path = join(dir, "stryker.config.json")
  const { skore: _, ...value } = known(JSON.parse(readFileSync(path, "utf8")), isRecord)
  const plugins = ["@stryker-mutator/vitest-runner", "./tape.mjs"]
  const bare = { ...value, testRunner: "vitest", plugins, reporters: ["tape"] }
  writeFileSync(path, JSON.stringify(bare))
  const args = [...ONE_WORKER, ...(given.args ?? [])]
  return stryker(dir, { ...given, args, planOnly: true })
}

/** The folder of the one sandbox Stryker left in `dir`. */
const sandboxIn = (dir: string): string => {
  const [name, ...more] = readdirSync(join(dir, ".stryker-tmp"))
  if (name === undefined || more.length > 0) throw new Error(`${dir} holds no single sandbox`)
  return join(dir, ".stryker-tmp", name)
}

/** `from`, a project Stryker ran in once, as it stands, in a directory of its own. */
export const copyOf = (from: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "skore-copy-")))
  cpSync(from, dir, { recursive: true, verbatimSymlinks: true })
  // Stryker linked the sandbox's to the project it was made in.
  const modules = join(sandboxIn(dir), "node_modules")
  rmSync(modules)
  symlinkSync(join(dir, "node_modules"), modules)
  return dir
}

/** Lets a replay start in `to`, another checkout of the project of `from`, from the run made there. */
export const lendRun = (from: string, to: string): void => {
  const made = copyOf(from)
  for (const name of [".stryker-tmp", "tape.json"])
    cpSync(join(made, name), join(to, name), { recursive: true, verbatimSymlinks: true })
  const modules = join(sandboxIn(to), "node_modules")
  rmSync(modules)
  symlinkSync(join(to, "node_modules"), modules)
}

/**
 * The plugins run again in `dir`, once for each of `steps`, on what Stryker planned and found
 * in the one run made there or in the project it is a copy of (see `stryker-replay.ts`).
 */
export const replay = async (dir: string, steps: readonly Step[]): Promise<readonly Mutated[]> => {
  const args = { plugin: PLUGIN, sandbox: sandboxIn(dir), log: `${dir}.dry.log`, steps }
  await node(dir, [REPLAY, JSON.stringify(args)])
  const done = known(JSON.parse(readFileSync(join(dir, "replayed.json"), "utf8")), isReplays)
  return done.map(({ out, dry, tested }) => ({
    line: out.split("\n")[0] ?? "",
    dry: dry.toSorted(),
    outcomes: outcomesOf(dir, tested),
  }))
}

export const edit = (dir: string, file: string, from: string, to: string): void => {
  const path = join(dir, file)
  const text = readFileSync(path, "utf8")
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
  writeFileSync(path, text.replace(from, to))
}

/** A project of `files` whose tests ran through skore, then Stryker once under `config`. */
export const mutated = async (
  files: Readonly<Record<string, string>>,
  config: string,
  /** Stryker's directory, from the project's, and what its run is given. */
  { inside = ".", ...given }: Given & { readonly inside?: string } = {},
): Promise<{ readonly dir: string; readonly first: Ran }> => {
  const dir = project(files, true)
  // Vitest's cache, which orders test files by how they last ran, is each project's own.
  const cache = join(dir, "node_modules", ".vite")
  if (lstatSync(cache, { throwIfNoEntry: false }) !== undefined) rmSync(cache)
  writeFileSync(join(dir, inside, "tape.mjs"), TAPE_REPORTER)
  writeFileSync(join(dir, inside, "stryker.config.json"), config)
  await tests(dir)
  return { dir, first: await stryker(join(dir, inside), given) }
}

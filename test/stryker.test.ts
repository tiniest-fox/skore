// The Stryker plugin, on real Stryker: a project's tests run through skore under a label,
// then Stryker runs with `"testRunner": "skore"` and that label, and each case reads which
// mutants the second Stryker run reused, which test files its dry run ran, how it planned
// each mutant, and what the `skore` reporter printed.

import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { linkModules, ownEnv, project, REPO, skore } from "./support/project.ts"

/** The plugin Stryker loads: the source, or the published package's where `SKORE_TEST_STRYKER` names it. */
const PLUGIN =
  process.env["SKORE_TEST_STRYKER"] ?? join(REPO, "packages", "stryker", "src", "plugin.ts")

const STRYKER = join(REPO, "node_modules", "@stryker-mutator", "core", "bin", "stryker.js")

const LABEL = "unit"

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify({ type: "module" })}\n`,
  "vitest.config.js": `export default { test: { include: ["test/**/*.test.js"] } }\n`,
  "src/helper.js": "export const double = (n) => {\n  return n * 2\n}\n",
  "src/math.js": `import { double } from "./helper.js"

export const THREE = 1 + 2

export function add(a, b) {
  return a + b
}

export function quad(n) {
  return double(double(n))
}

export function unused(n) {
  return n - 1
}
`,
  "test/math.test.js": `import { expect, test } from "vitest"
import { add, THREE } from "../src/math.js"
import { ran } from "./ran.js"
test("add", () => {
  ran("math")
  expect(add(1, 2)).toBe(THREE)
})
`,
  "test/quad.test.js": `import { expect, test } from "vitest"
import { quad } from "../src/math.js"
import { ran } from "./ran.js"
test("quad", () => {
  ran("quad")
  expect(quad(1)).toBeGreaterThan(0)
})
`,
  "src/sub.js": "export function sub(a, b) {\n  return a - b\n}\n",
  "test/sub.test.js": `import { expect, test } from "vitest"
import { sub } from "../src/sub.js"
import { ran } from "./ran.js"
test("sub", () => {
  ran("sub")
  expect(sub(3, 1)).toBe(2)
})
`,
  // Notes a test in the file `DRY_LOG` names where Stryker runs it in its dry run, which
  // sets no hit count. skore's own run sets no `DRY_LOG`, so it writes nothing there.
  "test/ran.js": `import { appendFileSync } from "node:fs"
export const ran = (name) => {
  const log = process.env.DRY_LOG
  const stryker = globalThis.__stryker__
  if (log && stryker && stryker.hitCount === undefined) appendFileSync(log, \`\${name}\\n\`)
}
`,
  "notes.txt": "Nothing a test reads.\n",
}

/**
 * A vitest config with `isolate: false` and test files run in the order of their names. skore's
 * run gives each its own worker, so no print names another's test file; Stryker runs them all in one.
 */
const SHARED = `class ByName {
  async shard(files) { return files }
  async sort(files) { return [...files].sort((x, y) => x.moduleId.localeCompare(y.moduleId)) }
}
export default {
  test: { include: ["test/**/*.test.js"], isolate: false, maxWorkers: 4, sequence: { sequencer: ByName } },
}
`

const config = (dir: string, skoreOptions: object | undefined, extra: object = {}): void => {
  const value = {
    testRunner: "skore",
    plugins: ["@stryker-mutator/vitest-runner", PLUGIN],
    coverageAnalysis: "perTest",
    mutate: ["src/**/*.js"],
    reporters: ["json", "skore"],
    jsonReporter: { fileName: "report.json" },
    concurrency: 2,
    ...(skoreOptions === undefined ? {} : { skore: skoreOptions }),
    ...extra,
  }
  writeFileSync(join(dir, "stryker.config.json"), `${JSON.stringify(value)}\n`)
}

/** What became of each mutant, by its file, line and replacement: `reused`, or its status. */
type Outcomes = Readonly<Record<string, string>>

interface Mutated {
  /** The reporter's closing line. */
  readonly line: string
  /** The lines the reporter printed after it. */
  readonly explained: readonly string[]
  readonly outcomes: Outcomes
  /** The tests its dry run ran, by the name each passes to `ran`, sorted. */
  readonly dry: readonly string[]
  readonly planned: Planned
}

/** How Stryker planned each mutant: the tests it named as covering it, and whether it was static. */
type Planned = Readonly<
  Record<string, { readonly coveredBy: readonly string[]; readonly static: boolean }>
>

const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined

const outcomesIn = (dir: string): Outcomes => {
  const report: unknown = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"))
  const outcomes: Record<string, string> = {}
  for (const [file, of] of Object.entries(field(report, "files") ?? {})) {
    const mutants = field(of, "mutants")
    for (const m of Array.isArray(mutants) ? mutants : []) {
      const line = String(field(field(field(m, "location"), "start"), "line"))
      const status = String(field(m, "status"))
      const reason = field(m, "statusReason")
      const reused = typeof reason === "string" && reason.startsWith("reused by skore: ")
      outcomes[`${file}:${line} ${String(field(m, "replacement"))}`] = !reused
        ? status
        : status === "Killed"
          ? "reused"
          : `reused ${status}`
    }
  }
  return outcomes
}

/** Each mutant of the report in `dir`, as Stryker planned it, its tests named by file and name. */
const plannedIn = (dir: string): Planned => {
  const report: unknown = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"))
  const names = new Map<string, string>()
  for (const [file, of] of Object.entries(field(report, "testFiles") ?? {})) {
    const each = field(of, "tests")
    for (const t of Array.isArray(each) ? each : [])
      names.set(String(field(t, "id")), `${file}#${String(field(t, "name"))}`)
  }
  const planned: Record<string, { coveredBy: readonly string[]; static: boolean }> = {}
  for (const [file, of] of Object.entries(field(report, "files") ?? {})) {
    const mutants = field(of, "mutants")
    for (const m of Array.isArray(mutants) ? mutants : []) {
      const line = String(field(field(field(m, "location"), "start"), "line"))
      const covered = field(m, "coveredBy")
      planned[`${file}:${line} ${String(field(m, "replacement"))}`] = {
        coveredBy: (Array.isArray(covered) ? covered : [])
          .map((id) => names.get(String(id)) ?? String(id))
          .toSorted(),
        static: field(m, "static") === true,
      }
    }
  }
  return planned
}

/**
 * A Stryker reporter that writes the time limit Stryker planned for each mutant it runs to
 * `limits.json`, by its file, line and replacement.
 */
const LIMITS_REPORTER = `import { writeFileSync } from "node:fs"
import { relative } from "node:path"
function create() {
  return {
    onMutationTestingPlanReady({ mutantPlans }) {
      const limits = {}
      for (const plan of mutantPlans) {
        // A mutant Stryker settles without running it has no limit that matters: an early
        // result, or a run of no test, which it reports as not covered.
        const filter = plan.runOptions && plan.runOptions.testFilter
        if (plan.plan !== "Run" || (filter && filter.length === 0)) continue
        const m = plan.mutant
        limits[\`\${relative(process.cwd(), m.fileName)}:\${m.location.start.line + 1} \${m.replacement}\`] = plan.runOptions.timeout
      }
      writeFileSync("limits.json", JSON.stringify(limits))
    },
  }
}
create.inject = []
export const strykerPlugins = [{ kind: "Reporter", name: "limits", factory: create }]
`

/** The time limit Stryker planned for each mutant, as the `limits` reporter wrote it in `dir`. */
const limitsIn = (dir: string): Readonly<Record<string, number>> => {
  const value: unknown = JSON.parse(readFileSync(join(dir, "limits.json"), "utf8"))
  const limits: Record<string, number> = {}
  for (const [mutant, limit] of Object.entries(
    typeof value === "object" && value !== null ? value : {},
  ))
    if (typeof limit === "number") limits[mutant] = limit
  return limits
}

/** The entries of `list` but `left`, where it is a list. */
const without = (list: unknown, left: string): unknown[] =>
  Array.isArray(list) ? list.filter((entry) => entry !== left) : []

/**
 * Stryker run once in `dir` with `"testRunner": "vitest"` and no skore plugin, every other
 * plugin and reporter kept, and how it planned each mutant.
 */
const unplugged = (dir: string): Planned => {
  const path = join(dir, "stryker.config.json")
  const mine = readFileSync(path, "utf8")
  const value: unknown = JSON.parse(mine)
  writeFileSync(
    path,
    JSON.stringify({
      ...(typeof value === "object" ? value : {}),
      testRunner: "vitest",
      plugins: without(field(value, "plugins"), PLUGIN),
      reporters: without(field(value, "reporters"), "skore"),
      skore: undefined,
    }),
  )
  try {
    stryker(dir)
    return plannedIn(dir)
  } finally {
    writeFileSync(path, mine)
  }
}

/** Stryker run in `dir` as the project's own, with `env` added to its environment and `args` to its command line, and what it reported. */
const stryker = (
  dir: string,
  env: NodeJS.ProcessEnv = {},
  args: readonly string[] = [],
): Mutated => {
  const log = `${dir}.dry.log`
  rmSync(log, { force: true })
  const ran = spawnSync(process.execPath, [STRYKER, "run", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...ownEnv(), ...env, DRY_LOG: log },
  })
  if (ran.status !== 0)
    throw new Error(`stryker exited ${String(ran.status)}:\n${ran.stdout}${ran.stderr}`)
  const dry = existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((l) => l !== "")
        .toSorted()
    : []
  const lines = ran.stdout.split("\n")
  const at = lines.findIndex((l) => l.startsWith("skore: "))
  const line = lines[at] ?? ran.stdout
  const rest = at < 0 ? [] : lines.slice(at + 1)
  const end = rest.findIndex((l, i) => i > 0 && !l.startsWith("  "))
  const explained =
    rest[0] === "Why each mutant ran:" ? rest.slice(0, end < 0 ? undefined : end) : []
  return { line, explained, outcomes: outcomesIn(dir), dry, planned: plannedIn(dir) }
}

const gitIn = (cwd: string, ...args: readonly string[]): void => {
  const ran = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`)
}

const tests = (dir: string, more: readonly string[] = []): void => {
  const ran = skore(dir, [...more, "--label", LABEL, "--", "vitest", "run"])
  if (ran.status !== 0)
    throw new Error(`skore exited ${String(ran.status)}:\n${ran.stdout}${ran.stderr}`)
}

const edit = (dir: string, file: string, from: string, to: string): void => {
  const path = join(dir, file)
  const text = readFileSync(path, "utf8")
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
  writeFileSync(path, text.replace(from, to))
}

/** A project of `files` with its tests run through skore and Stryker run once. */
const mutated = (
  files: Readonly<Record<string, string>> = FILES,
  skoreOptions: object = {},
  extra: object = {},
): { readonly dir: string; readonly first: Mutated } => {
  const dir = project(files, true)
  config(dir, { label: LABEL, store: ".store", ...skoreOptions }, extra)
  tests(dir)
  return { dir, first: stryker(dir) }
}

const FIRST: Outcomes = {
  "src/helper.js:1 {}": "Killed",
  "src/helper.js:2 n / 2": "Survived",
  "src/math.js:3 1 - 2": "Killed",
  "src/math.js:5 {}": "Killed",
  "src/math.js:6 a - b": "Killed",
  "src/math.js:9 {}": "Killed",
  "src/math.js:13 {}": "NoCoverage",
  "src/math.js:14 n + 1": "NoCoverage",
  "src/sub.js:1 {}": "Killed",
  "src/sub.js:2 a + b": "Killed",
}

/** Every kill of `FIRST` reused. `1 + 2` is a static mutant, which always runs. */
const REUSED_ALL: Outcomes = {
  ...FIRST,
  "src/helper.js:1 {}": "reused",
  "src/math.js:5 {}": "reused",
  "src/math.js:6 a - b": "reused",
  "src/math.js:9 {}": "reused",
  "src/sub.js:1 {}": "reused",
  "src/sub.js:2 a + b": "reused",
}

/** The outcome of `pick.js`'s mutant `n > 100 → true`, wherever its line is. */
const pickTrue = (o: Outcomes): string | undefined =>
  Object.entries(o).find(([k]) => k.startsWith("src/pick.js:") && k.endsWith(" true"))?.[1]

/** A test file whose one test, `name`, runs `body`, with `imports` from `sub.js` or `rules.js`. */
const using = (name: string, imports: string, body: string): string =>
  `import { expect, test } from "vitest"\nimport { ${imports} } from "../src/${imports === "sub" ? "sub" : "rules"}.js"\nimport { ran } from "./ran.js"\ntest("${name}", () => {\n  ran("${name}")\n  ${body}\n})\n`

describe("skore's Stryker plugin", () => {
  it(
    "reuses every kill and every test file's dry run on a second run with nothing changed",
    { timeout: 180_000 },
    () => {
      const { dir, first } = mutated()
      expect(first.outcomes).toEqual(FIRST)
      expect(first.dry).toEqual(["math", "quad", "sub"])
      expect(first.line).toBe(
        "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files",
      )

      const second = stryker(dir)
      expect(second.outcomes).toEqual(REUSED_ALL)
      expect(second.dry).toEqual([])
      expect(second.line).toBe(
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files",
      )
      // Every mutant planned with the covering tests, and as static, as a full dry run has it.
      expect(second.planned).toEqual(first.planned)
      expect(second.planned).toEqual(unplugged(dir))
    },
  )

  it(
    "runs in the dry run only the test files an edit broke, and renames kept coverage past a mutant added before it",
    { timeout: 180_000 },
    () => {
      const { dir } = mutated()
      // `helper.js` comes first in Stryker's ids: its new mutants renumber every later one.
      edit(dir, "src/helper.js", "return n * 2", "return n * 2 + 0")
      tests(dir)
      const after = stryker(dir)
      expect(after.dry).toEqual(["math", "quad"])
      expect(after.line).toMatch(/, dry run reused for 1 of 3 test files$/u)
      expect(after.planned["src/sub.js:2 a + b"]).toEqual({
        coveredBy: ["test/sub.test.js#sub"],
        static: false,
      })
      expect(after.planned).toEqual(unplugged(dir))
    },
  )

  it(
    "runs a test file added since the last skore run in the dry run, and plans its coverage",
    { timeout: 180_000 },
    () => {
      const { dir } = mutated()
      writeFileSync(
        join(dir, "test/again.test.js"),
        `import { expect, test } from "vitest"\nimport { sub } from "../src/sub.js"\nimport { ran } from "./ran.js"\ntest("again", () => {\n  ran("again")\n  expect(sub(5, 1)).toBe(4)\n})\n`,
      )
      const after = stryker(dir)
      expect(after.dry).toEqual(["again"])
      expect(after.line).toMatch(/, dry run reused for 3 of 4 test files$/u)
      expect(after.planned["src/sub.js:2 a + b"]).toEqual({
        coveredBy: ["test/again.test.js#again", "test/sub.test.js#sub"],
        static: false,
      })
      expect(after.planned).toEqual(unplugged(dir))
    },
  )

  /** Each mutant whose time limit the last Stryker run in `dir` planned shorter than a run without the plugin does. */
  const shortened = (dir: string): readonly unknown[] => {
    const plugged = limitsIn(dir)
    unplugged(dir)
    const full = limitsIn(dir)
    expect(Object.keys(plugged).toSorted()).toEqual(Object.keys(full).toSorted())
    return Object.entries(full).flatMap(([mutant, limit]) => {
      const reusedLimit = plugged[mutant] ?? 0
      return reusedLimit < limit ? [[mutant, reusedLimit, limit]] : []
    })
  }

  /**
   * Added to a test file: a second's wait before its tests in Stryker's dry run, which sets no
   * hit count. Stryker counts it as overhead, not as a test's time. `shortened` compares two
   * separate runs, whose own overhead differs by hundreds of milliseconds on a busy machine; a
   * reused limit's margin is a share of the overhead, so with this it is over a second.
   */
  const SLOW_START = `import { beforeAll } from "vitest"
beforeAll(async () => {
  const stryker = globalThis.__stryker__
  if (stryker && stryker.hitCount === undefined) await new Promise((resolve) => setTimeout(resolve, 1000))
})
`

  /**
   * A project of `files`, each test file with `SLOW_START`, whose Stryker config also writes
   * the limits it plans, run once.
   */
  const limited = (files: Readonly<Record<string, string>>): string => {
    const all: Record<string, string> = { "limits.mjs": LIMITS_REPORTER }
    for (const [path, text] of Object.entries(files))
      all[path] = path.endsWith(".test.js") ? text + SLOW_START : text
    const dir = project(all, true)
    config(
      dir,
      { label: LABEL, store: ".store" },
      {
        plugins: ["@stryker-mutator/vitest-runner", PLUGIN, "./limits.mjs"],
        reporters: ["json", "skore", "limits"],
      },
    )
    tests(dir)
    stryker(dir)
    return dir
  }

  it(
    "plans no mutant a shorter time limit from a reused dry run than a full dry run gives it",
    { timeout: 180_000 },
    () => {
      const dir = limited(FILES)
      expect(stryker(dir).dry).toEqual([])
      expect(shortened(dir)).toEqual([])
    },
  )

  it(
    "plans no mutant a shorter time limit from a partial dry run under isolate: false",
    { timeout: 180_000 },
    () => {
      const dir = limited({ ...FILES, "vitest.config.js": SHARED })
      edit(dir, "test/sub.test.js", "sub(3, 1)", "sub(4, 2)")
      tests(dir)
      expect(stryker(dir).dry).toEqual(["sub"])
      expect(shortened(dir)).toEqual([])
    },
  )

  it(
    "reuses every test file's dry run under isolate: false on a second run with nothing changed",
    { timeout: 180_000 },
    () => {
      const { dir, first } = mutated({ ...FILES, "vitest.config.js": SHARED })
      expect(first.dry).toEqual(["math", "quad", "sub"])
      expect(first.line).toMatch(/, dry run reused for 0 of 3 test files$/u)
      const second = stryker(dir)
      expect(second.dry).toEqual([])
      expect(second.line).toMatch(/, dry run reused for 3 of 3 test files$/u)
      expect(second.planned).toEqual(first.planned)
    },
  )

  it(
    "reruns under isolate: false a test file that used a cache a changed one before it filled, and no other",
    { timeout: 180_000 },
    () => {
      const { dir, first } = mutated({
        "package.json": FILES["package.json"] ?? "",
        "vitest.config.js": SHARED,
        "test/ran.js": FILES["test/ran.js"] ?? "",
        "src/sub.js": FILES["src/sub.js"] ?? "",
        "src/rules.js": `let kept
export function rules() {
  kept ??= compute()
  return kept
}

function compute() {
  return 2 + 3
}

export function name(n) {
  return n + 1
}
`,
        // Reaches `rules.js` too, and runs before the file that changes.
        "test/a.test.js": using("a", "name", "expect(name(1)).toBe(2)"),
        "test/b.test.js": using("b", "rules", "expect(rules()).toBe(5)"),
        "test/c.test.js": using("c", "rules", "expect(rules()).toBe(5)"),
        "test/d.test.js": using("d", "sub", "expect(sub(3, 1)).toBe(2)"),
      })
      // `c` took the answer `b` left, and never reached the code that computes it.
      expect(first.planned["src/rules.js:8 2 - 3"]?.coveredBy).toEqual(["test/b.test.js#b"])

      edit(
        dir,
        "test/b.test.js",
        "expect(rules()).toBe(5)",
        "expect(typeof rules).toBe('function')",
      )
      tests(dir)
      const after = stryker(dir)
      expect(after.dry).toEqual(["b", "c"])
      expect(after.line).toMatch(/, dry run reused for 2 of 4 test files$/u)
      expect(after.planned["src/rules.js:8 2 - 3"]?.coveredBy).toEqual(["test/c.test.js#c"])
      expect(after.outcomes["src/rules.js:8 2 - 3"]).toBe("Killed")
      expect(after.planned).toEqual(unplugged(dir))
    },
  )

  /** `b` fills the cache of `rules.js` with `fill`, outside its test, and `c` takes the answer. */
  const filledOutside = (fill: string): Readonly<Record<string, string>> => ({
    "package.json": FILES["package.json"] ?? "",
    "vitest.config.js": SHARED,
    "test/ran.js": FILES["test/ran.js"] ?? "",
    "src/sub.js": FILES["src/sub.js"] ?? "",
    "src/rules.js": `let kept
export function rules() {
  kept ??= compute()
  return kept
}

function compute() {
  return 2 + 3
}
`,
    "test/b.test.js": `import { beforeAll } from "vitest"\n${using("b", "rules", "expect(typeof rules).toBe('function')")}${fill}\n`,
    "test/c.test.js": using("c", "rules", "expect(rules()).toBe(5)"),
    "test/d.test.js": using("d", "sub", "expect(sub(3, 1)).toBe(2)"),
  })
  const COMPUTED = "src/rules.js:8 2 - 3"

  it.each([
    ["in beforeAll", "beforeAll(() => { rules() })"],
    ["as it loads", "rules()"],
  ])(
    "reruns with ignoreStatic a test file that used a cache a changed one before it filled %s",
    { timeout: 180_000 },
    (_, fill) => {
      const { dir, first } = mutated(filledOutside(fill), {}, { ignoreStatic: true })
      expect(first.outcomes[COMPUTED]).toBe("Ignored")
      expect(stryker(dir).dry).toEqual([])

      edit(dir, "test/b.test.js", fill, "beforeAll(() => {})")
      tests(dir)
      const after = stryker(dir)
      expect(after.dry).toEqual(["b", "c"])
      expect(after.line).toMatch(/, dry run reused for 1 of 3 test files$/u)
      expect(after.outcomes[COMPUTED]).toBe("Killed")
      unplugged(dir)
      expect(outcomesIn(dir)[COMPUTED]).toBe("Killed")
    },
  )

  it(
    "reuses that test file without ignoreStatic, and reruns it once ignoreStatic is on",
    { timeout: 180_000 },
    () => {
      const fill = "beforeAll(() => { rules() })"
      const { dir } = mutated(filledOutside(fill))
      edit(dir, "test/b.test.js", fill, "beforeAll(() => {})")
      tests(dir)
      const off = stryker(dir)
      expect(off.dry).toEqual(["b"])
      expect(off.outcomes[COMPUTED]).toBe("Killed")

      // The part kept without it names `b` as it was, so it does not stand. Set on the command
      // line, since an edit to the Stryker config file would discard every part.
      const on = stryker(dir, {}, ["--ignoreStatic"])
      expect(on.dry).toEqual(["c"])
      expect(on.planned[COMPUTED]?.coveredBy).toEqual(["test/c.test.js#c"])
    },
  )

  it(
    "runs the whole dry run under isolate: false where a test file fails without a reused one before it",
    { timeout: 180_000 },
    () => {
      // Vitest's own order, which runs a longer test file first, and one that failed last before
      // any other, from a cache of this project's own: the default one is under the linked
      // `node_modules/.vite`, which every fixture shares. No test kills a mutant, so no mutant's run leaves a test file failed.
      const { dir } = mutated({
        "package.json": FILES["package.json"] ?? "",
        "vitest.config.js": `import { realpathSync } from "node:fs"
export default {
  cacheDir: \`\${realpathSync("node_modules")}/.own\`,
  test: { include: ["test/**/*.test.js"], isolate: false, maxWorkers: 1 },
}
`,
        "test/ran.js": FILES["test/ran.js"] ?? "",
        "src/sub.js": FILES["src/sub.js"] ?? "",
        "test/sets.test.js": `import { test } from "vitest"
import { sub } from "../src/sub.js"
import { ran } from "./ran.js"
// Longer than the other test file, in bytes and in time, so vitest runs it first.
test("sets", async () => {
  ran("sets")
  await new Promise((resolve) => setTimeout(resolve, 500))
  sub(3, 1)
  globalThis.ready = true
})
`,
        "test/needs.test.js": `import { expect, test } from "vitest"
import { sub } from "../src/sub.js"
import { ran } from "./ran.js"
test("needs", () => {
  ran("needs")
  sub(3, 1)
  expect(globalThis.ready).toBe(true)
})
`,
      })
      expect(stryker(dir).line).toMatch(/, dry run reused for 2 of 2 test files$/u)

      edit(dir, "test/needs.test.js", "toBe(true)", "toEqual(true)")
      const after = stryker(dir)
      // `needs` alone, then both.
      expect(after.dry).toEqual(["needs", "needs", "sets"])
      expect(after.line).toMatch(/, dry run reused for 0 of 2 test files$/u)
    },
  )

  it(
    "reuses no part of a dry run kept under the other isolate setting",
    { timeout: 240_000 },
    () => {
      // An environment variable is in no print, so every print holds under either setting.
      const { dir } = mutated({
        ...FILES,
        "vitest.config.js": `export default { test: { include: ["test/**/*.test.js"], isolate: !process.env.SHARE } }\n`,
      })
      const off = { SHARE: "1" }
      expect(stryker(dir).dry).toEqual([])
      expect(stryker(dir, off).dry).toEqual(["math", "quad", "sub"])
      expect(stryker(dir, off).dry).toEqual([])
      expect(stryker(dir).dry).toEqual(["math", "quad", "sub"])
    },
  )

  it(
    "reruns every mutant a test reaches once a helper it loads changes",
    { timeout: 180_000 },
    () => {
      const { dir } = mutated()
      // Both math tests load `helper.js` through `math.js`, which is itself unchanged.
      edit(dir, "src/helper.js", "n * 2", "n + n")
      tests(dir)
      const after = stryker(dir)
      expect(after.outcomes).toEqual({
        ...FIRST,
        "src/helper.js:2 n - n": "Killed",
        "src/helper.js:2 n / 2": undefined,
        "src/sub.js:1 {}": "reused",
        "src/sub.js:2 a + b": "reused",
      })
      expect(after.line).toBe(
        "skore: 2 kills reused, 6 mutants ran, dry run reused for 1 of 3 test files",
      )
    },
  )

  it(
    "reuses past a file no covering test loads, reruns a whole mutated file on any edit, and runs a new mutant",
    { timeout: 240_000 },
    () => {
      const { dir } = mutated()

      edit(dir, "notes.txt", "Nothing", "Still nothing")
      tests(dir)
      const elsewhere = stryker(dir)
      expect(elsewhere.outcomes).toEqual(REUSED_ALL)
      expect(elsewhere.line).toBe(
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files",
      )

      // A comment: no function changes, yet every mutant of `math.js`, and every mutant a
      // test that loads it reaches, runs again.
      edit(dir, "src/math.js", "  return n - 1\n}\n", "  return n - 1\n}\n// a comment\n")
      tests(dir)
      const commented = stryker(dir)
      expect(commented.outcomes).toEqual({
        ...FIRST,
        "src/sub.js:1 {}": "reused",
        "src/sub.js:2 a + b": "reused",
      })
      expect(commented.line).toBe(
        "skore: 2 kills reused, 6 mutants ran, dry run reused for 1 of 3 test files",
      )

      // A new file and its test: its mutants are new, and run; every other kill is reused.
      writeFileSync(
        join(dir, "src/triple.js"),
        "export const triple = (n) => {\n  return n * 3\n}\n",
      )
      writeFileSync(
        join(dir, "test/triple.test.js"),
        `import { expect, test } from "vitest"\nimport { triple } from "../src/triple.js"\ntest("triple", () => expect(triple(2)).toBe(6))\n`,
      )
      tests(dir)
      const added = stryker(dir)
      expect(added.outcomes).toEqual({
        ...REUSED_ALL,
        "src/triple.js:1 {}": "Killed",
        "src/triple.js:2 n / 3": "Killed",
      })
      expect(added.line).toBe(
        "skore: 6 kills reused, 4 mutants ran, dry run reused for 3 of 4 test files",
      )
    },
  )

  const PICK = `export function pick(n) {
  return n > 100 ? big(n) : n
}
`
  const BIG = `export function big(n) {
  throw new Error("too big")
}
`
  const PICKED = {
    "package.json": FILES["package.json"] ?? "",
    "vitest.config.js": FILES["vitest.config.js"] ?? "",
    "test/pick.test.js": `import { expect, test } from "vitest"
import { pick } from "../src/pick.js"
test("pick", () => expect(pick(5)).toBe(5))
`,
  }

  /** What became of `n > 100 → true` in `pick.js` before and after `big` stops throwing. */
  const pickedTrue = (files: Readonly<Record<string, string>>, bigIn: string) => {
    const { dir, first } = mutated({ ...PICKED, ...files })
    edit(dir, bigIn, 'throw new Error("too big")', "return n")
    // `pick.test.js` never called `big`, so its print still holds and skore skips it.
    tests(dir)
    const after = stryker(dir)
    return {
      before: pickTrue(first.outcomes),
      after: pickTrue(after.outcomes),
    }
  }

  it(
    "reruns a kill made in a function the unmutated run never called, once that function changes",
    { timeout: 180_000 },
    () => {
      expect(pickedTrue({ "src/pick.js": `${PICK}\n${BIG}` }, "src/pick.js")).toEqual({
        before: "Killed",
        after: "Survived",
      })
      expect(
        pickedTrue(
          { "src/pick.js": `import { big } from "./big.js"\n\n${PICK}`, "src/big.js": BIG },
          "src/big.js",
        ),
      ).toEqual({ before: "Killed", after: "Survived" })
    },
  )

  it(
    "reruns a kill once the test file that made it stops covering the mutant, and says why",
    { timeout: 180_000 },
    () => {
      const { dir, first } = mutated(
        {
          "package.json": FILES["package.json"] ?? "",
          "vitest.config.js": FILES["vitest.config.js"] ?? "",
          "src/add.js": "export function add(a, b) {\n  return a + b\n}\n",
          "test/adds.test.js": `import { expect, test } from "vitest"
import { add } from "../src/add.js"
test("adds", () => expect(add(1, 2)).toBe(3))
`,
          // Covers `add`, and asserts nothing.
          "test/calls.test.js": `import { test } from "vitest"
import { add } from "../src/add.js"
test("calls", () => {
  add(1, 2)
})
`,
        },
        { explain: true },
      )
      expect(first.outcomes).toEqual({
        "src/add.js:1 {}": "Killed",
        "src/add.js:2 a - b": "Killed",
      })
      expect(first.explained).toEqual([
        "Why each mutant ran:",
        "  src/add.js:1 {} — no kill or timeout is recorded for it in this text of src/add.js: a new mutant, or src/add.js changed",
        "  src/add.js:2 a - b — no kill or timeout is recorded for it in this text of src/add.js: a new mutant, or src/add.js changed",
      ])
      edit(dir, "test/adds.test.js", "expect(add(1, 2))", "expect(1 + 2)")
      tests(dir)
      const after = stryker(dir)
      expect(after.outcomes).toEqual({
        "src/add.js:1 {}": "Survived",
        "src/add.js:2 a - b": "Survived",
      })
      expect(after.explained).toEqual([
        "Why each mutant ran:",
        "  src/add.js:1 {} — test/adds.test.js, which killed it, no longer covers it",
        "  src/add.js:2 a - b — test/adds.test.js, which killed it, no longer covers it",
      ])
    },
  )

  it(
    "reuses a kill while a covering test file that did not kill it joins",
    { timeout: 180_000 },
    () => {
      const { dir } = mutated()
      // Covers `add`, and asserts nothing.
      writeFileSync(
        join(dir, "test/calls.test.js"),
        `import { test } from "vitest"\nimport { add } from "../src/math.js"\ntest("calls", () => {\n  add(1, 2)\n})\n`,
      )
      tests(dir)
      const after = stryker(dir)
      expect(after.outcomes).toEqual(REUSED_ALL)
      expect(after.line).toBe(
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 4 test files",
      )
      // Without `skore.explain`, the closing line is all the reporter prints.
      expect(after.explained).toEqual([])
    },
  )

  it(
    "reuses a timeout while its covering test files and their inputs are as they were",
    { timeout: 240_000 },
    () => {
      const { dir, first } = mutated({
        "package.json": FILES["package.json"] ?? "",
        "vitest.config.js": FILES["vitest.config.js"] ?? "",
        "src/count.js": `export function count(n) {
  let i = 0
  while (i < n) {
    i++
  }
  return i
}
`,
        "test/count.test.js": `import { expect, test } from "vitest"
import { count } from "../src/count.js"
test("count", () => expect(count(3)).toBe(3))
`,
      })
      const COUNTED: Outcomes = {
        "src/count.js:1 {}": "Killed",
        "src/count.js:3 false": "Killed",
        "src/count.js:3 i <= n": "Killed",
        "src/count.js:3 i >= n": "Killed",
        "src/count.js:3 {}": "Timeout",
        "src/count.js:4 i--": "Timeout",
      }
      expect(first.outcomes).toEqual(COUNTED)

      const second = stryker(dir)
      expect(second.outcomes).toEqual({
        "src/count.js:1 {}": "reused",
        "src/count.js:3 false": "reused",
        "src/count.js:3 i <= n": "reused",
        "src/count.js:3 i >= n": "reused",
        "src/count.js:3 {}": "reused Timeout",
        "src/count.js:4 i--": "reused Timeout",
      })
      expect(second.line).toBe(
        "skore: 4 kills and 2 timeouts reused, 0 mutants ran, dry run reused for 1 of 1 test file",
      )

      // The covering test file's own text is an input of its print.
      edit(dir, "test/count.test.js", "count(3)).toBe(3)", "count(4)).toBe(4)")
      tests(dir)
      const changed = stryker(dir)
      expect(changed.outcomes).toEqual(COUNTED)
      expect(changed.line).toBe(
        "skore: 0 kills reused, 6 mutants ran, dry run reused for 0 of 1 test file",
      )
    },
  )

  it(
    "reuses kills from prints a skore run started above Stryker's directory made, named by skore.root",
    { timeout: 240_000 },
    () => {
      const dir = project(
        {
          "package.json": FILES["package.json"] ?? "",
          "vitest.config.js": `export default { test: { include: ["packages/*/test/**/*.test.js"] } }\n`,
          "packages/sub/package.json": FILES["package.json"] ?? "",
          "packages/sub/vitest.config.js": FILES["vitest.config.js"] ?? "",
          "packages/sub/src/sub.js": FILES["src/sub.js"] ?? "",
          "packages/sub/test/sub.test.js": FILES["test/sub.test.js"] ?? "",
          "packages/sub/test/ran.js": FILES["test/ran.js"] ?? "",
        },
        true,
      )
      const sub = join(dir, "packages", "sub")
      tests(dir)

      // Without skore.root, Stryker names test files from its own directory, as no print does.
      config(sub, { label: LABEL, store: "../../.store" })
      stryker(sub)
      expect(stryker(sub).line).toBe(
        'skore: 0 kills reused, 2 mutants ran, dry run reused for 0 of 1 test file — no kill reused: no print under the skore.label "unit" holds',
      )

      config(sub, { label: LABEL, store: ".store", root: "../.." })
      expect(stryker(sub).line).toBe(
        "skore: 0 kills reused, 2 mutants ran, dry run reused for 0 of 1 test file",
      )
      const again = stryker(sub)
      expect(again.outcomes).toEqual({
        "src/sub.js:1 {}": "reused",
        "src/sub.js:2 a + b": "reused",
      })
      expect(again.line).toBe(
        "skore: 2 kills reused, 0 mutants ran, dry run reused for 1 of 1 test file",
      )
    },
  )

  it(
    "reuses in a second clone the kills a first clone published through skore.sync",
    { timeout: 240_000 },
    () => {
      const first = project(FILES, true)
      const origin = realpathSync(mkdtempSync(join(tmpdir(), "skore-origin-")))
      gitIn(origin, "init", "-q", "--bare")
      gitIn(first, "remote", "add", "origin", origin)
      gitIn(first, "push", "-q", "origin", "HEAD:refs/heads/main")
      config(first, { label: LABEL, store: ".store", sync: "origin" })
      tests(first, ["--sync", "origin"])
      const made = stryker(first)
      expect(made.outcomes).toEqual(FIRST)

      const second = realpathSync(mkdtempSync(join(tmpdir(), "skore-clone-")))
      gitIn(second, "clone", "-q", "-b", "main", origin, ".")
      linkModules(second)
      // The same config as the first clone's, byte for byte, as a committed one would be.
      config(second, { label: LABEL, store: ".store", sync: "origin" })
      tests(second, ["--sync", "origin"])
      const reused = stryker(second)
      expect(reused.outcomes).toEqual(REUSED_ALL)
      expect(reused.dry).toEqual([])
      expect(reused.line).toBe(
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files",
      )
    },
  )

  /** The fixture with a mutation config of its own, which imports a file and names a setup file. */
  const MUTATION: Record<string, string> = {
    ...FILES,
    "shared.js": `export const include = ["test/**/*.test.js"]\n`,
    "setup.js": "// Runs before each test file.\n",
    "vitest.mutate.config.js": `import { include } from "./shared.js"
export default { test: { include, setupFiles: ["./setup.js"] } }
`,
    "fixture.json": "{}\n",
  }

  const CONFIG_EDITS: readonly (readonly [string, string, string])[] = [
    ["stryker.config.json", '"concurrency":2', '"concurrency":1'],
    ["vitest.mutate.config.js", "setupFiles", "/* edited */ setupFiles"],
    ["shared.js", "export const", "// edited\nexport const"],
    ["setup.js", "Runs", "Still runs"],
    ["fixture.json", "{}", '{ "edited": true }'],
  ]

  it(
    "reruns every mutant once any file of the mutation config changes, and reuses again once it is reverted",
    { timeout: 600_000 },
    () => {
      const dir = project(MUTATION, true)
      config(
        dir,
        { label: LABEL, store: ".store", inputs: ["fixture.json"] },
        { vitest: { configFile: "vitest.mutate.config.js" } },
      )
      tests(dir)
      stryker(dir)
      const ALL = "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files"
      const NONE = "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files"
      expect(stryker(dir).line).toBe(ALL)
      // For each file: the closing line once it is edited, and once the edit is reverted.
      const lines = CONFIG_EDITS.map(([file, from, to]) => {
        edit(dir, file, from, to)
        const edited = stryker(dir)
        edit(dir, file, to, from)
        const reverted = stryker(dir)
        return [file, edited.line, edited.dry.length, reverted.outcomes, reverted.line]
      })
      expect(lines).toEqual(CONFIG_EDITS.map(([file]) => [file, NONE, 3, REUSED_ALL, ALL]))
    },
  )

  it(
    "keeps kills made under each value of a skore.env variable apart, reading the same prints",
    { timeout: 240_000 },
    () => {
      const dir = project(FILES, true)
      config(dir, { label: LABEL, store: ".store", env: ["TEST_LEVEL"] })
      tests(dir)
      const quick = { TEST_LEVEL: "quick" }
      const standard = { TEST_LEVEL: "standard" }
      expect([stryker(dir, quick), stryker(dir, standard)].map((m) => m.line)).toEqual([
        "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files",
        "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files",
      ])
      const again = [stryker(dir, quick), stryker(dir, standard)]
      expect(again.map((m) => m.outcomes)).toEqual([REUSED_ALL, REUSED_ALL])
      expect(again.map((m) => m.line)).toEqual([
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files",
        "skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 3 test files",
      ])
    },
  )

  it(
    "reuses and keeps nothing, and runs the whole dry run, where a file of the mutation config cannot be read",
    { timeout: 240_000 },
    () => {
      const dir = project(FILES, true)
      config(dir, { label: LABEL, store: ".store", inputs: ["missing.json"] })
      tests(dir)
      stryker(dir)
      const second = stryker(dir)
      expect(second.dry).toEqual(["math", "quad", "sub"])
      expect(second.outcomes).toEqual(FIRST)
      expect(second.line).toBe(
        "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files — no kill reused: cannot read missing.json, which the mutation config is made of",
      )
      expect(existsSync(join(dir, ".store", "kills"))).toBe(false)
      expect(existsSync(join(dir, ".store", "dry-runs"))).toBe(false)
    },
  )

  it("says why a run reuses nothing", { timeout: 240_000 }, () => {
    const dir = project(FILES, true)
    tests(dir)
    const twice = (): string => {
      stryker(dir)
      return stryker(dir).line
    }

    config(dir, undefined)
    expect(twice()).toBe(
      "skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files — no kill reused: the Stryker config names no skore.label",
    )

    config(dir, { label: LABEL, store: ".store" }, { coverageAnalysis: "all" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files — no kill reused: coverageAnalysis is "all", not "perTest"',
    )

    config(dir, { label: "elsewhere", store: ".store" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 8 mutants ran, dry run reused for 0 of 3 test files — no kill reused: no print under the skore.label "elsewhere" holds',
    )
  })
})

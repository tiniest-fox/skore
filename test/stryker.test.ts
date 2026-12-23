// The Stryker plugin, on real Stryker: a project's tests run through skore under a label,
// then Stryker runs with `"testRunner": "skore"` and that label, and each case reads which
// mutants a later run reused, which test files its dry run ran, how it planned each mutant,
// and what the `skore` reporter printed.
//
// A Stryker run costs seconds however few its mutants, so cases share runs. One project holds
// a module for each rule, since what one module's tests depend on says nothing of another's:
// one edit to each, then one run, shows every rule at once. A rule that turns on a config, an
// environment variable or where the records are is shown by a replay: the plugins alone, on
// what the real run just made here planned and found (see `support/stryker-replay.ts`).
//
// `pnpm test:packed` sets `SKORE_TEST_STRYKER_FEW`, which leaves only the first two cases:
// that the packed plugin loads into Stryker, reuses, and reruns after an edit.
// `pnpm test:packed:full` runs them all against the package.

import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { linkModules } from "./support/project.ts"
import {
  configOf,
  copyOf,
  edit,
  LABEL,
  lendRun,
  mutated,
  ONE_WORKER,
  type Outcomes,
  type Ran,
  replay,
  stryker,
  tests,
  unplugged,
} from "./support/stryker.ts"

const FEW = (process.env["SKORE_TEST_STRYKER_FEW"] ?? "") !== ""

/** A run several cases start from, made once, by the first that asks for it. */
const once = <T>(make: () => Promise<T>): (() => Promise<T>) => {
  let made: Promise<T> | undefined
  return () => (made ??= make())
}

/**
 * Added to a test file: a second's wait before its tests in the dry run of a Stryker run
 * `SLOWLY` is given to, a dry run being one that sets no hit count. Stryker counts it as overhead, not as a test's time. The time limits of two
 * separate runs are compared, whose own overhead differs by hundreds of milliseconds on a busy
 * machine; a reused limit's margin is a share of the overhead, so two such files make it over
 * a second.
 */
const SLOW_START = `import { beforeAll as before } from "vitest"
before(async () => {
  const stryker = globalThis.__stryker__
  if (process.env.SLOW_START && stryker && stryker.hitCount === undefined) await new Promise((resolve) => setTimeout(resolve, 1000))
})
`

const SLOWLY = { env: { SLOW_START: "1" } }

/** A test file whose one test, `name`, runs `body`, with `imported` from `src/<module>.js`. */
const using = (name: string, module: string, imported: string, body: string): string =>
  `import { beforeAll, expect, test } from "vitest"
import { ${imported} } from "../src/${module}.js"
import { ran } from "./ran.js"
test("${name}", () => {
  ran("${name}")
  ${body}
})
`

const SHARED_FILES = {
  "package.json": `${JSON.stringify({ type: "module" })}\n`,
  // Notes a test in the file `DRY_LOG` names where Stryker runs it in its dry run, which
  // sets no hit count. skore's own run sets no `DRY_LOG`, so it writes nothing there.
  "test/ran.js": `import { appendFileSync } from "node:fs"
export const ran = (name) => {
  const log = process.env.DRY_LOG
  const stryker = globalThis.__stryker__
  if (log && stryker && stryker.hitCount === undefined) appendFileSync(log, \`\${name}\\n\`)
}
`,
  "src/sub.js": "export function sub(a, b) {\n  return a - b\n}\n",
}

const BIG = `export function big(n) {
  throw new Error("too big")
}
`
const PICK = `export function pick(n) {
  return n > 100 ? big(n) : n
}
`

/** One module for each rule, each with its own tests, and a mutation config of several files. */
const FILES: Readonly<Record<string, string>> = {
  ...SHARED_FILES,
  "vitest.config.js": `export default { test: { include: ["test/**/*.test.js"] } }\n`,
  // The mutation config the replays edit: it imports a file and names a setup file.
  "vitest.mutate.config.js": `import { include } from "./shared.js"
export default { test: { include, setupFiles: ["./setup.js"] } }
`,
  "shared.js": `export const include = ["test/**/*.test.js"]\n`,
  "setup.js": "// Runs before each test file.\n",
  "fixture.json": "{}\n",
  "vitest.isolate.config.js": `export default { test: { include: ["test/**/*.test.js"], isolate: !process.env.SHARE } }\n`,
  "notes.txt": "Nothing a test reads.\n",

  "test/sub.test.js": using("sub", "sub", "sub", "expect(sub(3, 1)).toBe(2)") + SLOW_START,

  // A helper two test files load through a module that does not change with it.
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
  "test/math.test.js":
    using("math", "math", "add, THREE", "expect(add(1, 2)).toBe(THREE)") + SLOW_START,
  "test/quad.test.js": using("quad", "math", "quad", "expect(quad(1)).toBeGreaterThan(0)"),

  // A file that gains a comment.
  "src/area.js": "export function area(a) {\n  return a * a\n}\n",
  "test/area.test.js": using("area", "area", "area", "expect(area(3)).toBe(9)"),

  // A function no unmutated run calls, in the mutated file and out of it.
  "src/pick.js": `${PICK}\n${BIG}`,
  "test/pick.test.js": using("pick", "pick", "pick", "expect(pick(5)).toBe(5)"),
  "src/pickfar.js": `import { big } from "./big.js"\n\n${PICK}`,
  "src/big.js": BIG,
  "test/pickfar.test.js": using("pickfar", "pickfar", "pick", "expect(pick(5)).toBe(5)"),

  // Two test files that cover one function, of which one asserts nothing.
  "src/plus.js": "export function plus(a, b) {\n  return a + b\n}\n",
  "test/adds.test.js": using("adds", "plus", "plus", "expect(plus(1, 2)).toBe(3)"),
  "test/calls.test.js": using("calls", "plus", "plus", "plus(1, 2)"),

  // Mutants that never end.
  "src/count.js": `export function count(n) {
  let i = 0
  while (i < n) {
    i++
  }
  return i
}
`,
  "test/count.test.js": using("count", "count", "count", "expect(count(3)).toBe(3)"),
}

const SUBTRACTED: Outcomes = { "src/sub.js:1 {}": "Killed", "src/sub.js:2 a + b": "Killed" }

const COUNTED: Outcomes = {
  "src/count.js:1 {}": "Killed",
  "src/count.js:3 false": "Killed",
  "src/count.js:3 {}": "Timeout",
  "src/count.js:4 i--": "Timeout",
}

const picked = (file: string, line: number): Outcomes => ({
  [`src/${file}.js:${String(line)} {}`]: "Killed",
  [`src/${file}.js:${String(line + 1)} true`]: "Killed",
  [`src/${file}.js:${String(line + 1)} false`]: "Survived",
})

const FIRST: Outcomes = {
  ...SUBTRACTED,
  ...COUNTED,
  "src/helper.js:1 {}": "Killed",
  "src/helper.js:2 n / 2": "Survived",
  "src/math.js:3 1 - 2": "Killed",
  "src/math.js:5 {}": "Killed",
  "src/math.js:6 a - b": "Killed",
  "src/math.js:9 {}": "Killed",
  "src/math.js:13 {}": "NoCoverage",
  "src/math.js:14 n + 1": "NoCoverage",
  "src/area.js:1 {}": "Killed",
  "src/area.js:2 a / a": "Killed",
  ...picked("pick", 1),
  "src/pick.js:5 {}": "NoCoverage",
  'src/pick.js:6 ""': "NoCoverage",
  ...picked("pickfar", 3),
  "src/big.js:1 {}": "NoCoverage",
  'src/big.js:2 ""': "NoCoverage",
  "src/plus.js:1 {}": "Killed",
  "src/plus.js:2 a - b": "Killed",
}

/** `outcomes` with every kill and timeout reused. `1 + 2` is a static mutant, which always runs. */
const reusedIn = (outcomes: Outcomes): Outcomes =>
  Object.fromEntries(
    Object.entries(outcomes).map(([mutant, outcome]) => {
      if (mutant === "src/math.js:3 1 - 2") return [mutant, outcome]
      return [
        mutant,
        outcome === "Killed" ? "reused" : outcome === "Timeout" ? "reused Timeout" : outcome,
      ]
    }),
  )

const SKORE = { label: LABEL, store: ".store" }

/**
 * The project of `FILES` after its first Stryker run. No case changes it: each works in a copy.
 * Every mutant costs each run of it a run of Vitest: the mutator the cases do not read is off.
 */
const finished = once(() =>
  mutated(
    FILES,
    configOf({ ...SKORE, explain: true }, { mutator: { excludedMutations: ["EqualityOperator"] } }),
    FEW ? {} : SLOWLY,
  ),
)

/** Stryker run a second time there. */
const unchanged = once(async () => stryker(copyOf((await finished()).dir), { args: ONE_WORKER }))

const ALL =
  "skore: 16 kills and 2 timeouts reused, 4 mutants ran, dry run reused for 9 of 9 test files"
const NONE = "skore: 0 kills reused, 22 mutants ran, dry run reused for 0 of 9 test files"
const EVERY = ["adds", "area", "calls", "count", "math", "pick", "pickfar", "quad", "sub"]

/** One edit for each rule, the tests run through skore, and a test file added after that. */
const edited = once(async () => {
  const dir = copyOf((await finished()).dir)
  edit(dir, "notes.txt", "Nothing", "Still nothing")
  // `helper.js` comes before most files in Stryker's ids: its new mutant renumbers theirs.
  edit(dir, "src/helper.js", "return n * 2", "return n * 2 + 0")
  edit(dir, "src/area.js", "}\n", "}\n// a comment\n")
  // `pick` never called `big`, so the prints of its tests still hold and skore skips them.
  edit(dir, "src/pick.js", 'throw new Error("too big")', "return n")
  edit(dir, "src/big.js", 'throw new Error("too big")', "return n")
  edit(dir, "test/adds.test.js", "expect(plus(1, 2))", "expect(1 + 2)")
  edit(dir, "test/count.test.js", "count(3)).toBe(3)", "count(4)).toBe(4)")
  writeFileSync(join(dir, "src/triple.js"), "export const triple = (n) => {\n  return n * 3\n}\n")
  const triples = using("triple", "triple", "triple", "expect(triple(2)).toBe(6)")
  writeFileSync(join(dir, "test/triple.test.js"), triples)
  // Covers `sub`, whose kills are another's, and asserts nothing.
  writeFileSync(join(dir, "test/joins.test.js"), using("joins", "sub", "sub", "sub(3, 1)"))
  await tests(dir)
  // No skore run has seen this one, so it has no print.
  writeFileSync(
    join(dir, "test/again.test.js"),
    using("again", "sub", "sub", "expect(sub(5, 1)).toBe(4)"),
  )
  const full = FEW ? undefined : unplugged(dir)
  full?.catch(() => undefined)
  return { after: await stryker(dir), full }
})

/** Each mutant whose time limit `run` planned shorter than `full`, a run without the plugin. */
const shortened = (run: Ran, full: Ran): readonly unknown[] => {
  expect(Object.keys(run.limits).toSorted()).toEqual(Object.keys(full.limits).toSorted())
  return Object.entries(full.limits).flatMap(([mutant, limit]) => {
    const reused = run.limits[mutant] ?? 0
    return reused < limit ? [[mutant, reused, limit]] : []
  })
}

/** The tests `run` planned for each mutant. */
const covering = (run: Ran) =>
  Object.entries(run.planned).map(([mutant, { coveredBy }]) => [mutant, coveredBy])

const gitIn = (cwd: string, ...args: readonly string[]): void => {
  const ran = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`)
}

const CONCURRENT = { concurrent: true, timeout: 180_000 }

describe("skore's Stryker plugin", CONCURRENT, () => {
  it("reuses every kill, timeout and test file's dry run on a second run with nothing changed", async () => {
    const { first } = await finished()
    expect(first.outcomes).toEqual(FIRST)
    expect(first.dry).toEqual(EVERY)
    expect(first.line).toBe(NONE)
    expect(first.explained).toContain(
      "  src/plus.js:2 a - b — no kill or timeout is recorded for it in this text of src/plus.js: a new mutant, or src/plus.js changed",
    )

    const second = await unchanged()
    expect(second.outcomes).toEqual(reusedIn(FIRST))
    expect(second.dry).toEqual([])
    expect(second.line).toBe(ALL)
    // Every mutant planned with the covering tests, and as static, as a full dry run has it.
    expect(second.planned).toEqual(first.planned)
  })

  it("reruns after an edit what the edit reached, and says why", async () => {
    const { after } = await edited()
    const rerun: Record<string, string> = {
      ...FIRST,
      // A file no covering test loads changed, and a test file that kills nothing joined.
      ...reusedIn(SUBTRACTED),
      // The helper two tests load: its own mutants, and those of the file that loads it.
      "src/helper.js:2 n * 2 - 0": "Survived",
      // What `big` did when a mutant reached it is what killed the mutant.
      "src/pick.js:2 true": "Survived",
      "src/pickfar.js:4 true": "Survived",
      // The test file that killed them no longer covers them; the one that does asserts nothing.
      "src/plus.js:1 {}": "Survived",
      "src/plus.js:2 a - b": "Survived",
      "src/triple.js:1 {}": "Killed",
      "src/triple.js:2 n / 3": "Killed",
    }
    delete rerun['src/pick.js:6 ""']
    delete rerun['src/big.js:2 ""']
    expect(after.outcomes).toEqual(rerun)
    expect(after.dry).toEqual(
      [...EVERY.filter((t) => t !== "calls" && t !== "sub"), "again", "joins", "triple"].toSorted(),
    )
    expect(after.line).toBe(
      "skore: 2 kills reused, 23 mutants ran, dry run reused for 2 of 12 test files",
    )
    expect(after.explained.filter((l) => l.includes("plus.js"))).toEqual([
      "  src/plus.js:1 {} — test/adds.test.js, which killed it, no longer covers it",
      "  src/plus.js:2 a - b — test/adds.test.js, which killed it, no longer covers it",
    ])
    expect(after.planned["src/sub.js:2 a + b"]).toEqual({
      coveredBy: ["test/again.test.js#again", "test/joins.test.js#joins", "test/sub.test.js#sub"],
      static: false,
    })
  })
})

describe.skipIf(FEW)("a dry run answered in part", CONCURRENT, () => {
  it("plans each mutant as a full dry run does, and none a shorter time limit", async () => {
    const { dir, first } = await finished()
    const [second, full] = await Promise.all([unchanged(), unplugged(dir, SLOWLY)])
    expect(first.planned).toEqual(full.planned)
    expect(second.dry).toEqual([])
    expect(shortened(second, full)).toEqual([])
  })

  it("renames kept coverage past a mutant added before it, and adds a new test file's", async () => {
    const { after, full } = await edited()
    expect(after.planned).toEqual((await full)?.planned)
  })
})

/** A project of two modules, for the replays, which run its whole dry run many times. */
const SMALL: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(FILES).filter(
    ([name]) => !/^(?:src|test)\//u.test(name) || /\/(?:sub|plus|adds|calls|ran)\./u.test(name),
  ),
)
const SUMS: Outcomes = {
  ...SUBTRACTED,
  "src/plus.js:1 {}": "Killed",
  "src/plus.js:2 a - b": "Killed",
}
const THREE = ["adds", "calls", "sub"]
const ALL_SUMS = "skore: 4 kills reused, 0 mutants ran, dry run reused for 3 of 3 test files"
const NO_SUMS = "skore: 0 kills reused, 4 mutants ran, dry run reused for 0 of 3 test files"
const small = once(() => mutated(SMALL, configOf(SKORE, { concurrency: 1 })))

/** Two replays under `config`, so the second would find what the first kept. */
const under = (config: string) => [{ files: { "stryker.config.json": config } }, {}]

describe.skipIf(FEW)("the records of a Stryker run", CONCURRENT, () => {
  it("are missed once any file of the mutation config changes, and found again once it is reverted", async () => {
    const dir = copyOf((await small()).dir)
    const config = configOf(
      { ...SKORE, inputs: ["fixture.json"] },
      { vitest: { configFile: "vitest.mutate.config.js" } },
    )
    const edits = [
      ["stryker.config.json", '"concurrency":2', '"concurrency":1'],
      ["vitest.mutate.config.js", "setupFiles", "/* edited */ setupFiles"],
      ["shared.js", "export const", "// edited\nexport const"],
      ["setup.js", "Runs", "Still runs"],
      ["fixture.json", "{}", '{ "edited": true }'],
    ] as const
    const texts: Readonly<Record<string, string>> = { ...SMALL, "stryker.config.json": config }
    // Each step edits one file of the config as it was: the file edited before is reverted.
    const steps = edits.map(([file, from, to]) => {
      const text = texts[file] ?? ""
      expect(text).toContain(from)
      return { files: { ...texts, [file]: text.replace(from, to) } }
    })
    const ran = await replay(dir, [{ files: texts }, {}, ...steps, { files: texts }])
    const missed = { line: NO_SUMS, dry: THREE, outcomes: SUMS }
    const found = { line: ALL_SUMS, dry: [], outcomes: reusedIn(SUMS) }
    expect(ran).toEqual([missed, found, ...edits.map(() => missed), found])
  })

  it("are kept apart under each value of a skore.env variable, reading the same prints", async () => {
    const dir = copyOf((await small()).dir)
    const config = configOf({ ...SKORE, env: ["TEST_LEVEL"] })
    writeFileSync(join(dir, "stryker.config.json"), config)
    const [quick, standard] = [
      { env: { TEST_LEVEL: "quick" } },
      { env: { TEST_LEVEL: "standard" } },
    ]
    const ran = await replay(dir, [quick, standard, quick, standard])
    expect(ran.map((m) => m.line)).toEqual([NO_SUMS, NO_SUMS, ALL_SUMS, ALL_SUMS])
  })

  it("answer for no part of a dry run under the other isolate setting", async () => {
    const dir = copyOf((await small()).dir)
    const config = configOf(SKORE, { vitest: { configFile: "vitest.isolate.config.js" } })
    writeFileSync(join(dir, "stryker.config.json"), config)
    // An environment variable is in no print, so every print holds under either setting.
    const off = { env: { SHARE: "1" } }
    const ran = await replay(dir, [{}, {}, off, off, {}])
    expect(ran.map((m) => m.dry)).toEqual([THREE, [], THREE, [], THREE])
  })

  it("are neither read nor kept, and the whole dry run runs, where a file of the mutation config cannot be read", async () => {
    const dir = copyOf((await small()).dir)
    const config = configOf({ ...SKORE, inputs: ["missing.json"] })
    writeFileSync(join(dir, "stryker.config.json"), config)
    const kept = ["kills", "dry-runs"].map((name) => join(dir, ".store", name))
    expect(kept.map((path) => existsSync(path))).toEqual([true, true])
    for (const path of kept) rmSync(path, { recursive: true })
    const [, second] = await replay(dir, [{}, {}])
    expect(second).toEqual({
      line: `${NO_SUMS} — no kill reused: cannot read missing.json, which the mutation config is made of`,
      dry: THREE,
      outcomes: SUMS,
    })
    expect(kept.map((path) => existsSync(path))).toEqual([false, false])
  })

  it("are left alone where the settings allow no reuse, and the run says why", async () => {
    const dir = copyOf((await small()).dir)
    const ran = await replay(dir, [
      ...under(configOf(undefined)),
      ...under(configOf(SKORE, { coverageAnalysis: "all" })),
      ...under(configOf({ ...SKORE, label: "elsewhere" })),
    ])
    expect([1, 3, 5].map((at) => ran[at]?.line)).toEqual([
      `${NO_SUMS} — no kill reused: the Stryker config names no skore.label`,
      `${NO_SUMS} — no kill reused: coverageAnalysis is "all", not "perTest"`,
      `${NO_SUMS} — no kill reused: no print under the skore.label "elsewhere" holds`,
    ])
  })

  it("answer in a second clone once a first clone published them through skore.sync", async () => {
    const { dir } = await small()
    const first = copyOf(dir)
    const origin = realpathSync(mkdtempSync(join(tmpdir(), "skore-origin-")))
    gitIn(origin, "init", "-q", "--bare")
    gitIn(first, "remote", "add", "origin", origin)
    gitIn(first, "push", "-q", "origin", "HEAD:refs/heads/main")
    const config = configOf({ ...SKORE, sync: "origin" })
    writeFileSync(join(first, "stryker.config.json"), config)
    // The reporter publishes the prints with the kills, so no skore run syncs here.
    const [made] = await replay(first, [{}])
    expect(made?.line).toBe(NO_SUMS)

    const second = realpathSync(mkdtempSync(join(tmpdir(), "skore-clone-")))
    gitIn(second, "clone", "-q", "-b", "main", origin, ".")
    linkModules(second)
    // The same config as the first clone's, byte for byte, as a committed one would be.
    writeFileSync(join(second, "stryker.config.json"), config)
    await tests(second, ["--sync", "origin"])
    lendRun(dir, second)
    expect(await replay(second, [{}])).toEqual([
      { line: ALL_SUMS, dry: [], outcomes: reusedIn(SUMS) },
    ])
  })
})

describe.skipIf(FEW)("Stryker in a directory below skore's", CONCURRENT, () => {
  it("reuses kills from the prints skore.root names, and without it finds none", async () => {
    const inside = Object.fromEntries(
      ["package.json", "vitest.config.js", "src/sub.js", "test/sub.test.js", "test/ran.js"].map(
        (name) => [`packages/sub/${name}`, FILES[name] ?? ""],
      ),
    )
    const rooted = configOf({ ...SKORE, root: "../.." }, { concurrency: 1 })
    const { dir, first } = await mutated(
      {
        ...inside,
        "package.json": SHARED_FILES["package.json"],
        "vitest.config.js": `export default { test: { include: ["packages/*/test/**/*.test.js"] } }\n`,
      },
      rooted,
      { inside: "packages/sub" },
    )
    expect(first.line).toBe(
      "skore: 0 kills reused, 2 mutants ran, dry run reused for 0 of 1 test file",
    )
    const sub = join(dir, "packages", "sub")

    // Without skore.root, Stryker names test files from its own directory, as no print does.
    const unrooted = configOf({ ...SKORE, store: "../../.store" }, { concurrency: 1 })
    const [, without] = await replay(sub, [{ files: { "stryker.config.json": unrooted } }, {}])
    expect(without?.line).toBe(
      'skore: 0 kills reused, 2 mutants ran, dry run reused for 0 of 1 test file — no kill reused: no print under the skore.label "unit" holds',
    )

    writeFileSync(join(sub, "stryker.config.json"), rooted)
    const again = await stryker(sub)
    expect(again.outcomes).toEqual(reusedIn(SUBTRACTED))
    expect(again.line).toBe(
      "skore: 2 kills reused, 0 mutants ran, dry run reused for 1 of 1 test file",
    )
  })
})

/** A module that computes its rules on the first call, and gives that answer to every later one. */
const RULES = `let kept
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
`
const COMPUTED = "8 2 - 3"

/** What fills the cache of a module outside a test: a hook, or the test file as it loads. */
const FILLS = { early: "beforeAll(() => { rules() })", loads: "rules()" }

const isRules = "expect(rules()).toBe(5)"
const isFunction = "expect(typeof rules).toBe('function')"

/**
 * Test files that share one process under `isolate: false`, in the order of their names. For
 * each module of rules, a `b` file fills its cache and a `c` file takes the answer: in a test
 * for `rules.js`, outside one for the others. skore's run gives each its own worker, so no
 * print names another's test file; Stryker runs them all in one.
 */
const IN_TURN: Readonly<Record<string, string>> = {
  ...SHARED_FILES,
  "vitest.config.js": `class ByName {
  async shard(files) { return files }
  async sort(files) { return [...files].sort((x, y) => x.moduleId.localeCompare(y.moduleId)) }
}
export default {
  test: { include: ["test/**/*.test.js"], isolate: false, maxWorkers: 8, sequence: { sequencer: ByName } },
}
`,
  // A mutant of its own in `rules`, so that a file which only takes the answer covers one too.
  "src/rules.js": RULES.replace("return kept", "return kept + 0"),
  "src/early.js": RULES,
  "src/loads.js": RULES,
  // Reaches `rules.js` too, and runs before the file that changes.
  "test/a.test.js": using("a", "rules", "name", "expect(name(1)).toBe(2)"),
  "test/b.test.js": using("b", "rules", "rules", isRules) + SLOW_START,
  "test/bearly.test.js": `${using("bearly", "early", "rules", isFunction)}${FILLS.early}\n`,
  "test/bloads.test.js": `${using("bloads", "loads", "rules", isFunction)}${FILLS.loads}\n`,
  "test/c.test.js": using("c", "rules", "rules", isRules),
  "test/cearly.test.js": using("cearly", "early", "rules", isRules),
  "test/cloads.test.js": using("cloads", "loads", "rules", isRules),
  "test/d.test.js": using("d", "sub", "sub", "expect(sub(3, 1)).toBe(2)") + SLOW_START,
}

describe.skipIf(FEW)("under isolate: false", CONCURRENT, () => {
  // A static mutant costs a worker of its own: the mutators the cases do not read are off.
  const inTurn = once(() =>
    mutated(
      IN_TURN,
      configOf(SKORE, {
        concurrency: 1,
        mutator: {
          excludedMutations: ["BlockStatement", "AssignmentOperator", "LogicalOperator"],
        },
      }),
      { ...SLOWLY, planOnly: true },
    ),
  )

  /** That project once no `b` file fills a cache, its tests run through skore. */
  const unfilled = once(async () => {
    const dir = copyOf((await inTurn()).dir)
    edit(dir, "test/b.test.js", isRules, isFunction)
    edit(dir, "test/bearly.test.js", FILLS.early, "beforeAll(() => {})")
    edit(dir, "test/bloads.test.js", `\n${FILLS.loads}\n`, "\nbeforeAll(() => {})\n")
    await tests(dir)
    return dir
  })

  it("reuses every test file's dry run on a second run with nothing changed", async () => {
    const { dir, first } = await inTurn()
    expect(first.dry).toEqual(["a", "b", "bearly", "bloads", "c", "cearly", "cloads", "d"])
    expect(first.line).toMatch(/, dry run reused for 0 of 8 test files$/u)
    // Without `skore.explain`, the closing line is all the reporter prints.
    expect(first.explained).toEqual([])
    // `c` took the answer `b` left, and never reached the code that computes it.
    expect(first.planned[`src/rules.js:${COMPUTED}`]?.coveredBy).toEqual(["test/b.test.js#b"])
    for (const file of ["early", "loads"])
      expect(first.planned[`src/${file}.js:${COMPUTED}`]).toEqual({ coveredBy: [], static: true })

    const [second, [ignoring]] = await Promise.all([
      stryker(copyOf(dir), { planOnly: true }),
      replay(copyOf(dir), [{ options: { ignoreStatic: true } }]),
    ])
    expect(second.dry).toEqual([])
    expect(second.line).toMatch(/, dry run reused for 8 of 8 test files$/u)
    expect(second.planned).toEqual(first.planned)
    expect(ignoring?.dry).toEqual([])
  })

  it("reruns a test file that used a cache a changed one before it filled in a test, and no other", async () => {
    const dir = copyOf(await unfilled())
    const [after, full] = await Promise.all([
      stryker(dir, SLOWLY),
      unplugged(await unfilled(), SLOWLY),
    ])
    expect(after.dry).toEqual(["b", "bearly", "bloads", "c"])
    expect(after.line).toMatch(/, dry run reused for 4 of 8 test files$/u)
    expect(after.planned[`src/rules.js:${COMPUTED}`]?.coveredBy).toEqual(["test/c.test.js#c"])
    for (const file of ["rules", "early", "loads"])
      expect(after.outcomes[`src/${file}.js:${COMPUTED}`]).toBe("Killed")
    for (const [mutant, plan] of Object.entries(full.planned))
      if (/^src\/(?:rules|sub)\.js/u.test(mutant)) expect(after.planned[mutant]).toEqual(plan)
    expect(shortened(after, full)).toEqual([])

    // Kept without ignoreStatic, the parts of `cearly` and `cloads` name the `b` files as they
    // were, so they do not stand with it. It is set on the command line, since an edit to the
    // Stryker config file would discard every part.
    const on = await stryker(dir, { args: ["--ignoreStatic"], planOnly: true })
    expect(on.dry).toEqual(["cearly", "cloads"])
    expect(on.planned[`src/early.js:${COMPUTED}`]?.coveredBy).toEqual([
      "test/cearly.test.js#cearly",
    ])
    expect(on.planned[`src/loads.js:${COMPUTED}`]?.coveredBy).toEqual([
      "test/cloads.test.js#cloads",
    ])
  })

  it("reruns with ignoreStatic a test file that used a cache a changed one filled outside a test", async () => {
    const dir = await unfilled()
    const ignoring = { args: ["--ignoreStatic"] }
    const [after, full] = await Promise.all([
      stryker(copyOf(dir), ignoring),
      unplugged(dir, ignoring),
    ])
    expect(after.dry).toEqual(["b", "bearly", "bloads", "c", "cearly", "cloads"])
    expect(after.line).toMatch(/, dry run reused for 2 of 8 test files$/u)
    // A reused part keeps the static coverage of its run, which only makes more of them static.
    expect(covering(after)).toEqual(covering(full))
    for (const file of ["rules", "early", "loads"])
      expect(after.outcomes[`src/${file}.js:${COMPUTED}`]).toBe("Killed")
  })

  it("runs the whole dry run where a test file fails without a reused one before it", async () => {
    // Vitest's own order, which runs a longer test file first, and one that failed last before
    // any other, from a cache of this project's own. No test kills a mutant, so no mutant's
    // run leaves a test file failed.
    const { dir } = await mutated(
      {
        ...SHARED_FILES,
        "vitest.config.js": `import { realpathSync } from "node:fs"
export default {
  cacheDir: \`\${realpathSync("node_modules")}/.own\`,
  test: { include: ["test/**/*.test.js"], isolate: false, maxWorkers: 1 },
}
`,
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
      },
      configOf(SKORE, { concurrency: 1 }),
    )
    const [again] = await replay(copyOf(dir), [{}])
    expect(again?.line).toMatch(/, dry run reused for 2 of 2 test files$/u)

    edit(dir, "test/needs.test.js", "toBe(true)", "toEqual(true)")
    const after = await stryker(dir)
    // `needs` alone, then both.
    expect(after.dry).toEqual(["needs", "needs", "sets"])
    expect(after.line).toMatch(/, dry run reused for 0 of 2 test files$/u)
  })
})

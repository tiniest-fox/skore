// The Stryker plugin, on real Stryker: a project's tests run through skore under a label,
// then Stryker runs with `"testRunner": "skore"` and that label, and each case reads which
// mutants the second Stryker run reused and what the `skore` reporter printed.

import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ownEnv, project, REPO, skore } from "./support/project.ts"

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
test("add", () => expect(add(1, 2)).toBe(THREE))
`,
  "test/quad.test.js": `import { expect, test } from "vitest"
import { quad } from "../src/math.js"
test("quad", () => expect(quad(1)).toBeGreaterThan(0))
`,
  "src/sub.js": "export function sub(a, b) {\n  return a - b\n}\n",
  "test/sub.test.js": `import { expect, test } from "vitest"
import { sub } from "../src/sub.js"
test("sub", () => expect(sub(3, 1)).toBe(2))
`,
  "notes.txt": "Nothing a test reads.\n",
}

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
}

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

/** Stryker run in `dir` as the project's own, and what it reported. */
const stryker = (dir: string): Mutated => {
  const ran = spawnSync(process.execPath, [STRYKER, "run"], {
    cwd: dir,
    encoding: "utf8",
    env: ownEnv(),
  })
  if (ran.status !== 0)
    throw new Error(`stryker exited ${String(ran.status)}:\n${ran.stdout}${ran.stderr}`)
  const lines = ran.stdout.split("\n")
  const at = lines.findIndex((l) => l.startsWith("skore: "))
  const line = lines[at] ?? ran.stdout
  const rest = at < 0 ? [] : lines.slice(at + 1)
  const end = rest.findIndex((l, i) => i > 0 && !l.startsWith("  "))
  const explained =
    rest[0] === "Why each mutant ran:" ? rest.slice(0, end < 0 ? undefined : end) : []
  return { line, explained, outcomes: outcomesIn(dir) }
}

const tests = (dir: string): void => {
  const ran = skore(dir, ["--label", LABEL, "--", "vitest", "run"])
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
): { readonly dir: string; readonly first: Mutated } => {
  const dir = project(files, true)
  config(dir, { label: LABEL, store: ".store", ...skoreOptions })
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

describe("skore's Stryker plugin", () => {
  it("reuses every kill on a second run with nothing changed", { timeout: 180_000 }, () => {
    const { dir, first } = mutated()
    expect(first.outcomes).toEqual(FIRST)
    expect(first.line).toBe("skore: 0 kills reused, 8 mutants ran")

    const second = stryker(dir)
    expect(second.outcomes).toEqual(REUSED_ALL)
    expect(second.line).toBe("skore: 6 kills reused, 2 mutants ran")
  })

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
      expect(after.line).toBe("skore: 2 kills reused, 6 mutants ran")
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
      expect(elsewhere.line).toBe("skore: 6 kills reused, 2 mutants ran")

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
      expect(commented.line).toBe("skore: 2 kills reused, 6 mutants ran")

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
      expect(added.line).toBe("skore: 6 kills reused, 4 mutants ran")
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
      expect(after.line).toBe("skore: 6 kills reused, 2 mutants ran")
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
      expect(second.line).toBe("skore: 4 kills and 2 timeouts reused, 0 mutants ran")

      // The covering test file's own text is an input of its print.
      edit(dir, "test/count.test.js", "count(3)).toBe(3)", "count(4)).toBe(4)")
      tests(dir)
      const changed = stryker(dir)
      expect(changed.outcomes).toEqual(COUNTED)
      expect(changed.line).toBe("skore: 0 kills reused, 6 mutants ran")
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
        },
        true,
      )
      const sub = join(dir, "packages", "sub")
      tests(dir)

      // Without skore.root, Stryker names test files from its own directory, as no print does.
      config(sub, { label: LABEL, store: "../../.store" })
      stryker(sub)
      expect(stryker(sub).line).toBe(
        'skore: 0 kills reused, 2 mutants ran — no kill reused: no print under the skore.label "unit" holds',
      )

      config(sub, { label: LABEL, store: ".store", root: "../.." })
      expect(stryker(sub).line).toBe("skore: 0 kills reused, 2 mutants ran")
      const again = stryker(sub)
      expect(again.outcomes).toEqual({
        "src/sub.js:1 {}": "reused",
        "src/sub.js:2 a + b": "reused",
      })
      expect(again.line).toBe("skore: 2 kills reused, 0 mutants ran")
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
      "skore: 0 kills reused, 8 mutants ran — no kill reused: the Stryker config names no skore.label",
    )

    config(dir, { label: LABEL, store: ".store" }, { coverageAnalysis: "all" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 8 mutants ran — no kill reused: coverageAnalysis is "all", not "perTest"',
    )

    config(dir, { label: "elsewhere", store: ".store" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 8 mutants ran — no kill reused: no print under the skore.label "elsewhere" holds',
    )
  })
})

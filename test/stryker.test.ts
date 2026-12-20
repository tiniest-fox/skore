// The Stryker plugin, on real Stryker: a project's tests run through skore under a label,
// then Stryker runs with `"testRunner": "skore"` and that label, and each case reads which
// mutants the second Stryker run reused and the line the `skore` reporter printed.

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
  readonly line: string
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
      const reused =
        status === "Killed" && typeof reason === "string" && reason.startsWith("reused by skore: ")
      outcomes[`${file}:${line} ${String(field(m, "replacement"))}`] = reused ? "reused" : status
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
  const line = ran.stdout.split("\n").find((l) => l.startsWith("skore: ")) ?? ran.stdout
  return { line, outcomes: outcomesIn(dir) }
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

/** A project with its tests run through skore and Stryker run once. */
const mutated = (): { readonly dir: string; readonly first: Mutated } => {
  const dir = project(FILES, true)
  config(dir, { label: LABEL, store: ".store" })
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
}

describe("skore's Stryker plugin", () => {
  it("reuses every kill on a second run with nothing changed", { timeout: 180_000 }, () => {
    const { dir, first } = mutated()
    expect(first.outcomes).toEqual(FIRST)
    expect(first.line).toBe("skore: 0 kills reused, 6 mutants ran")

    const second = stryker(dir)
    // `1 + 2` is a static mutant: no per-test coverage names its tests, so it runs again.
    expect(second.outcomes).toEqual({
      ...FIRST,
      "src/helper.js:1 {}": "reused",
      "src/math.js:5 {}": "reused",
      "src/math.js:6 a - b": "reused",
      "src/math.js:9 {}": "reused",
    })
    expect(second.line).toBe("skore: 4 kills reused, 2 mutants ran")
  })

  it(
    "reruns every mutant a test reaches once a helper it imports changes",
    { timeout: 180_000 },
    () => {
      const { dir } = mutated()
      // Code `quad.test.js` runs, through `quad`; `math.js` itself is unchanged.
      edit(dir, "src/helper.js", "n * 2", "n + n")
      tests(dir)
      const after = stryker(dir)
      expect(after.outcomes).toEqual({
        ...FIRST,
        "src/helper.js:1 {}": "Killed",
        "src/helper.js:2 n - n": "Killed",
        "src/helper.js:2 n / 2": undefined,
        "src/math.js:5 {}": "reused",
        "src/math.js:6 a - b": "reused",
        "src/math.js:9 {}": "Killed",
      })
      expect(after.line).toBe("skore: 2 kills reused, 4 mutants ran")
    },
  )

  it(
    "reruns a mutant whose function changed and a new one, and reuses past an edit no test runs",
    { timeout: 240_000 },
    () => {
      const { dir } = mutated()
      const reusedAll = {
        ...FIRST,
        "src/helper.js:1 {}": "reused",
        "src/math.js:5 {}": "reused",
        "src/math.js:6 a - b": "reused",
        "src/math.js:9 {}": "reused",
      }

      // Inside `unused`, which no test calls: every print holds, and no kill's function changed.
      edit(dir, "src/math.js", "n - 1", "n - 3")
      tests(dir)
      const elsewhere = stryker(dir)
      expect(elsewhere.outcomes).toEqual({
        ...reusedAll,
        "src/math.js:14 n + 1": undefined,
        "src/math.js:14 n + 3": "NoCoverage",
      })
      expect(elsewhere.line).toBe("skore: 4 kills reused, 2 mutants ran")

      // Inside `add`: its mutants run; `quad`'s, in the same file, are still reused.
      edit(dir, "src/math.js", "return a + b", "return b + a")
      tests(dir)
      const changed = stryker(dir)
      expect(changed.outcomes).toEqual({
        ...reusedAll,
        "src/math.js:5 {}": "Killed",
        "src/math.js:6 a - b": undefined,
        "src/math.js:6 b - a": "Killed",
        "src/math.js:14 n + 1": undefined,
        "src/math.js:14 n + 3": "NoCoverage",
      })
      expect(changed.line).toBe("skore: 2 kills reused, 4 mutants ran")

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
        ...reusedAll,
        "src/math.js:6 a - b": undefined,
        "src/math.js:6 b - a": "reused",
        "src/math.js:14 n + 1": undefined,
        "src/math.js:14 n + 3": "NoCoverage",
        "src/triple.js:1 {}": "Killed",
        "src/triple.js:2 n / 3": "Killed",
      })
      expect(added.line).toBe("skore: 4 kills reused, 4 mutants ran")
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
      "skore: 0 kills reused, 6 mutants ran — no kill reused: the Stryker config names no skore.label",
    )

    config(dir, { label: LABEL, store: ".store" }, { coverageAnalysis: "all" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 6 mutants ran — no kill reused: coverageAnalysis is "all", not "perTest"',
    )

    config(dir, { label: "elsewhere", store: ".store" })
    expect(twice()).toBe(
      'skore: 0 kills reused, 6 mutants ran — no kill reused: no print under the skore.label "elsewhere" holds',
    )
  })
})

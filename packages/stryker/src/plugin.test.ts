// The runner's dry run where it cannot vouch for a record: it hands Stryker's own options to
// the inner runner unchanged, so every test file runs, and keeps nothing.

import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type DryRunOptions,
  type DryRunResult,
  DryRunStatus,
  type TestRunner,
} from "@stryker-mutator/api/test-runner"
import { describe, expect, it } from "vitest"
import { dryRunOf, placeOf, readingOf } from "./plugin.ts"

/** An inner runner whose Vitest instance is `ctx`, and the options each dry run was handed. */
const innerWith = (
  ctx: unknown,
): { readonly runner: TestRunner; readonly calls: DryRunOptions[] } => {
  const calls: DryRunOptions[] = []
  const runner = {
    ctx,
    capabilities: () => ({ reloadEnvironment: true }),
    dryRun: (options: DryRunOptions): Promise<DryRunResult> => {
      calls.push(options)
      return Promise.resolve({ status: DryRunStatus.Complete, tests: [] })
    },
    mutantRun: () => Promise.reject(new Error("no mutant runs here")),
  }
  return { runner, calls }
}

const vitestOf = (isolate: boolean) => ({
  projects: [{ config: { isolate } }],
  globTestSpecifications: () => Promise.resolve([{ moduleId: "/sandbox/test/a.test.js" }]),
})

/**
 * The dry run of `inner` in a fresh project, its own sandbox, whose one mutated file is
 * `mutated`, with Stryker's directory `stryker` (by default the project, so the sandbox copy
 * is its own original), and whether a record was kept.
 */
const dryRunIn = async (
  runner: TestRunner,
  mutated: (dir: string) => string,
  stryker?: string,
): Promise<{ readonly options: DryRunOptions; readonly kept: boolean }> => {
  const dir = mkdtempSync(join(tmpdir(), "skore-dry-"))
  const place = placeOf(
    { coverageAnalysis: "perTest", skore: { label: "unit", store: "store" } },
    dir,
  )
  if (place === undefined) throw new Error("no place")
  const options: DryRunOptions = {
    timeout: 1000,
    disableBail: false,
    coverageAnalysis: "perTest",
    files: [mutated(dir)],
  }
  const timing = { timeoutFactor: 1.5, ignoreStatic: false }
  await dryRunOf(runner, options, { ...place, records: "records" }, readingOf(place), timing, {
    stryker: stryker ?? dir,
    sandbox: dir,
  })
  return { options, kept: existsSync(join(dir, "store", "dry-runs")) }
}

const readable = (dir: string): string => {
  writeFileSync(join(dir, "add.js"), 'stryCov_9fa48("0")\n')
  return join(dir, "add.js")
}

describe("the skore runner's dry run", () => {
  it("runs only the test files no record stands for, where it can read everything", async () => {
    const { runner, calls } = innerWith(vitestOf(true))
    const { options, kept } = await dryRunIn(runner, readable)
    expect(calls).toEqual([{ ...options, testFiles: ["/sandbox/test/a.test.js"] }])
    expect(kept).toBe(false)
  })

  it("runs whole and keeps nothing where the inner runner has no Vitest instance", async () => {
    const { runner, calls } = innerWith(undefined)
    const { options, kept } = await dryRunIn(runner, readable)
    expect({ calls, kept }).toEqual({ calls: [options], kept: false })
  })

  it("runs only the test files no record stands for under isolate: false too", async () => {
    const { runner, calls } = innerWith(vitestOf(false))
    const { options, kept } = await dryRunIn(runner, readable)
    expect(calls).toEqual([{ ...options, testFiles: ["/sandbox/test/a.test.js"] }])
    expect(kept).toBe(false)
  })

  it("runs whole and keeps nothing where a mutated file cannot be read", async () => {
    const { runner, calls } = innerWith(vitestOf(true))
    const { options, kept } = await dryRunIn(runner, (dir) => join(dir, "gone.js"))
    expect({ calls, kept }).toEqual({ calls: [options], kept: false })
  })

  it("runs whole and keeps nothing where Stryker's directory holds no original of a mutated file", async () => {
    const { runner, calls } = innerWith(vitestOf(true))
    // As where the variable naming it was inherited from another Stryker run.
    const elsewhere = mkdtempSync(join(tmpdir(), "skore-elsewhere-"))
    const { options, kept } = await dryRunIn(runner, readable, elsewhere)
    expect({ calls, kept }).toEqual({ calls: [options], kept: false })
  })
})

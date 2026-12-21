// A test file's part of Stryker's dry run: what is kept of it, when that stands, and how
// kept parts and a fresh run make one result under this run's mutant ids.

import type { MutantCoverage } from "@stryker-mutator/api/core"
import {
  type CompleteDryRunResult,
  DryRunStatus,
  type TestResult,
  TestStatus,
} from "@stryker-mutator/api/test-runner"
import { describe, expect, it } from "vitest"
import {
  decodeDryRun,
  type DryRunRecord,
  dryRecordOf,
  earlierThan,
  idsIn,
  mergedRun,
  mutatedOf,
  type Ran,
  reachedIn,
  type SharedRun,
  sharesAsThen,
  staticsIn,
  stands,
} from "./dry-run.ts"

/** `src/add.js` as Stryker instruments it, its mutants numbered from `first`. */
const add = (first: number, body = "a + b"): string => `function stryCov_9fa48() {}
export function add(a, b) {
  if (stryMutAct_9fa48("${String(first)}")) {
    {}
  } else {
    stryCov_9fa48("${String(first)}");
    return stryMutAct_9fa48("${String(first + 1)}") ? a - b : (stryCov_9fa48("${String(first + 1)}"), ${body});
  }
}
`
const sub = (first: number): string =>
  `export const ONE = stryMutAct_9fa48('${String(first)}') ? 2 - 1 : (stryCov_9fa48('${String(first)}', '${String(first + 1)}'), 2 + 1)\n`

const test = (id: string, failed = false): TestResult => {
  const base = {
    id,
    name: id.slice(id.indexOf("#") + 1),
    timeSpentMs: 3,
    fileName: `/sandbox/${id.slice(0, id.indexOf("#"))}`,
    startPosition: { line: 2, column: 0 },
  }
  return failed
    ? { ...base, status: TestStatus.Failed, failureMessage: "no" }
    : { ...base, status: TestStatus.Success }
}

/** The coverage of a run where `add.js` holds ids 0 and 1, and `sub.js` ids 2 and 3. */
const COVERAGE: MutantCoverage = {
  perTest: { "test/add.test.js#adds": { "0": 1, "1": 2 }, "test/sub.test.js#subs": { "3": 1 } },
  static: { "2": 1 },
}
const THEN = [mutatedOf("src/add.js", add(0)), mutatedOf("src/sub.js", sub(2))]
const PRINTS = new Map([["p1", "s1"]])
/** Timing that pads no test. */
const NO_PAD = { overheadMs: 0, factor: 1.5 }

/** The record of `add.test.js`, kept with isolation on, or from `shared` with it off. */
const recordOfAdd = (shared?: SharedRun): DryRunRecord => {
  const kept = dryRecordOf(
    [test("test/add.test.js#adds")],
    COVERAGE,
    THEN,
    PRINTS,
    new Set(["src/add.js"]),
    shared === undefined ? { overheadMs: 40 } : { shared },
  )
  if (kept === undefined) throw new Error("no record")
  return kept
}

describe("a mutated file", () => {
  it("reads each mutant id its instrumentation names, in either quote", () => {
    expect(idsIn(add(4))).toEqual([4, 5])
    expect(idsIn(sub(7))).toEqual([7, 8])
    expect(idsIn("function stryMutAct_9fa48(id) { return id }\n")).toEqual([])
  })

  it("hashes the same wherever its ids start, and differently once its text changes", () => {
    expect(mutatedOf("src/add.js", add(0)).hash).toBe(mutatedOf("src/add.js", add(9)).hash)
    expect(mutatedOf("src/add.js", add(0)).hash).not.toBe(
      mutatedOf("src/add.js", add(0, "b + a")).hash,
    )
  })
})

describe("a dry-run record", () => {
  it("names each covered mutant by its file and place, and the files its prints read", () => {
    const kept = recordOfAdd()
    expect(kept).toEqual({
      tests: [
        {
          test: "adds",
          name: "adds",
          timeSpentMs: 3,
          skipped: false,
          startPosition: { line: 2, column: 0 },
        },
      ],
      perTest: {
        adds: [
          ["src/add.js", 0, 1],
          ["src/add.js", 1, 2],
        ],
      },
      static: [["src/sub.js", 0, 1]],
      files: { "src/add.js": THEN[0]?.hash, "src/sub.js": THEN[1]?.hash },
      prints: { p1: "s1" },
      overheadMs: 40,
    })
    expect(decodeDryRun(JSON.stringify(kept))).toEqual(JSON.parse(JSON.stringify(kept)))
  })

  it("is not kept with no print holding, a failed test, or a mutant in no file read", () => {
    const adds = [test("test/add.test.js#adds")]
    expect(
      dryRecordOf(adds, COVERAGE, THEN, new Map(), new Set(), { overheadMs: 0 }),
    ).toBeUndefined()
    expect(
      dryRecordOf([test("test/add.test.js#adds", true)], COVERAGE, THEN, PRINTS, new Set(), {
        overheadMs: 0,
      }),
    ).toBeUndefined()
    expect(
      dryRecordOf(adds, COVERAGE, THEN.slice(0, 1), PRINTS, new Set(), { overheadMs: 0 }),
    ).toBeUndefined()
  })

  it("keeps its run under isolate: false, and no overhead share the version before it would read", () => {
    const shared = {
      run: "r1",
      overheadMs: 900,
      earlier: { "test/b.test.js": { p2: "s2" } },
      earlierStatic: { "test/c.test.js": {} },
    }
    const kept = recordOfAdd(shared)
    expect(kept.overheadMs).toBeUndefined()
    expect(decodeDryRun(JSON.stringify(kept))?.shared).toEqual(shared)
    for (const broken of [
      [],
      { ...shared, run: 1 },
      { ...shared, earlier: { b: { p: 1 } } },
      { ...shared, earlierStatic: undefined },
    ])
      expect(decodeDryRun(JSON.stringify({ ...kept, overheadMs: 1, shared: broken }))).toBe(
        undefined,
      )
  })

  it("decodes nothing that is not one", () => {
    expect(decodeDryRun(undefined)).toBeUndefined()
    expect(decodeDryRun("{")).toBeUndefined()
    expect(
      decodeDryRun(JSON.stringify({ ...recordOfAdd(), static: [["a", "b", 1]] })),
    ).toBeUndefined()
    // A record kept before records kept an overhead share: its file runs, and keeps one.
    expect(
      decodeDryRun(JSON.stringify({ ...recordOfAdd(), overheadMs: undefined })),
    ).toBeUndefined()
  })
})

/** A print's inputs, whichever print it is. */
const inputs = (files: readonly string[]) => () => new Set(files)

describe("whether a dry-run record stands", () => {
  it("stands while a print it names holds with its snapshot and its files are as they were", () => {
    const kept = recordOfAdd()
    // `sub.js` moved up in id order: its places are unchanged.
    const now = [mutatedOf("src/add.js", add(0)), mutatedOf("src/sub.js", sub(12))]
    expect(stands(kept, PRINTS, inputs(["src/add.js"]), now)).toBe(true)
    expect(stands(kept, new Map([["p1", "other"]]), inputs(["src/add.js"]), now)).toBe(false)
    expect(stands(kept, new Map([["p2", "s1"]]), inputs(["src/add.js"]), now)).toBe(false)
    expect(stands(kept, PRINTS, () => undefined, now)).toBe(false)
  })

  it("falls once a file it covers or its print reads is instrumented otherwise", () => {
    const kept = recordOfAdd()
    const changed = [mutatedOf("src/add.js", add(0, "b + a")), mutatedOf("src/sub.js", sub(2))]
    expect(stands(kept, PRINTS, inputs(["src/add.js"]), changed)).toBe(false)
    // A mutated file the print reads, which it kept no hash of.
    const other = [...THEN, mutatedOf("src/other.js", sub(4))]
    expect(stands(kept, PRINTS, inputs(["src/add.js", "src/other.js"]), other)).toBe(false)
    expect(stands(kept, PRINTS, inputs(["src/add.js"]), other)).toBe(true)
    // A file only its static coverage names: another file's, so it does not hold the record back.
    const edited = [THEN[0], mutatedOf("src/sub.js", `${sub(2)}// edited\n`)].filter(
      (f) => f !== undefined,
    )
    expect(stands(kept, PRINTS, inputs(["src/add.js"]), edited)).toBe(true)
    expect(
      mergedRun(undefined, [{ record: kept, file: "test/add.test.js", path: "/a" }], edited, NO_PAD)
        .result.mutantCoverage?.static,
    ).toEqual({})
    // A file no longer mutated has no ids to cover.
    expect(stands(kept, PRINTS, inputs(["src/add.js"]), THEN.slice(0, 1))).toBe(true)
  })
})

describe("a dry run made of kept records and a fresh run", () => {
  it("renames kept coverage to this run's ids, and adds the fresh run's", () => {
    const kept = recordOfAdd()
    // A file before `add.js` gained two mutants, so `add.js` now holds ids 2 and 3.
    const now = [
      mutatedOf("src/a.js", sub(0)),
      mutatedOf("src/add.js", add(2)),
      mutatedOf("src/sub.js", sub(4)),
    ]
    const fresh: CompleteDryRunResult = {
      status: DryRunStatus.Complete,
      tests: [test("test/sub.test.js#subs")],
      mutantCoverage: { perTest: { "test/sub.test.js#subs": { "5": 1 } }, static: { "0": 1 } },
    }
    const held = [{ record: kept, file: "test/add.test.js", path: "/sandbox/test/add.test.js" }]
    const { result, reused } = mergedRun(fresh, held, now, NO_PAD)
    expect(reused).toBe(1)
    expect(result.tests.map((t) => [t.id, t.status, t.fileName])).toEqual([
      ["test/sub.test.js#subs", TestStatus.Success, "/sandbox/test/sub.test.js"],
      ["test/add.test.js#adds", TestStatus.Success, "/sandbox/test/add.test.js"],
    ])
    expect(result.mutantCoverage).toEqual({
      perTest: { "test/sub.test.js#subs": { "5": 1 }, "test/add.test.js#adds": { "2": 1, "3": 2 } },
      static: { "0": 1, "4": 1 },
    })
  })

  it("takes a test file the fresh run ran from the fresh run, not from its record", () => {
    const fresh: CompleteDryRunResult = {
      status: DryRunStatus.Complete,
      tests: [test("test/add.test.js#adds")],
      mutantCoverage: { perTest: {}, static: {} },
    }
    const held = [
      { record: recordOfAdd(), file: "test/add.test.js", path: "/sandbox/test/add.test.js" },
    ]
    const { result, reused } = mergedRun(fresh, held, THEN, { overheadMs: 10, factor: 2 })
    expect(reused).toBe(0)
    // Nothing reused: the times are the fresh run's own.
    expect(result.tests.map((t) => t.timeSpentMs)).toEqual([3])
    expect(result.mutantCoverage).toEqual({ perTest: {}, static: {} })
  })

  it("raises every test's time by the overhead a held file hides", () => {
    const fresh: CompleteDryRunResult = {
      status: DryRunStatus.Complete,
      tests: [test("test/sub.test.js#subs")],
      mutantCoverage: { perTest: {}, static: {} },
    }
    const held = [
      { record: recordOfAdd(), file: "test/add.test.js", path: "/sandbox/test/add.test.js" },
    ]
    // The largest share, the record's 40, over two test files is 80.
    const { result } = mergedRun(fresh, held, THEN, { overheadMs: 5, factor: 2 })
    expect(result.tests.map((t) => [t.id, t.timeSpentMs])).toEqual([
      ["test/sub.test.js#subs", 83],
      ["test/add.test.js#adds", 83],
    ])
    // Below a factor of 1, by that over the factor, so the factor gives it back whole.
    const low = mergedRun(fresh, held, THEN, { overheadMs: 5, factor: 0.5 })
    expect(low.result.tests.map((t) => t.timeSpentMs)).toEqual([163, 163])
    // The fresh run's own results are left as they were, for its records.
    expect(fresh.tests[0]?.timeSpentMs).toBe(3)
  })
})

/**
 * A test file a dry run ran, whose tests reached the files `reached` names and whose one print
 * names those and `loaded`.
 */
const ran = (
  unit: string,
  reached: readonly string[],
  started?: number,
  loaded: readonly string[] = [],
): Ran => ({
  unit,
  reached: new Set(reached),
  prints: new Map([[`print of ${unit}`, "s"]]),
  inputs: new Set([...reached, ...loaded]),
  started: { first: started ?? -Infinity, last: started ?? Infinity },
})

describe("a dry run under isolate: false", () => {
  it("reads what each test file's tests reached from the coverage of each test", () => {
    expect(reachedIn(COVERAGE, THEN)).toEqual(
      new Map([
        ["test/add.test.js", new Set(["src/add.js"])],
        ["test/sub.test.js", new Set(["src/sub.js"])],
      ]),
    )
  })

  it("names as earlier each test file that ran before and reached a file the prints name", () => {
    const of = ran("b", ["src/x.js"], 20)
    const all = [ran("a", ["src/x.js"], 10), ran("other", ["src/y.js"], 11), of]
    const earlier = (more: Ran) => earlierThan(of, [...all, more], new Set()).earlier
    expect(earlier(ran("c", ["src/x.js"], 30))).toEqual({ a: { "print of a": "s" } })
    // Started in the same millisecond, or with no start known: either may have run before it.
    expect(earlier(ran("c", ["src/x.js"], 20))).toHaveProperty("c")
    expect(earlier(ran("c", ["src/x.js"]))).toHaveProperty("c")
    // Run by two projects, once before it and once after.
    expect(earlier({ ...ran("c", ["src/x.js"]), started: { first: 5, last: 30 } })).toHaveProperty(
      "c",
    )
  })

  it("names apart each earlier test file that may have reached such a file outside a test", () => {
    const of = ran("b", ["src/x.js"], 20, ["src/z.js"])
    const statics = staticsIn({ perTest: {}, static: { "2": 1 } }, THEN)
    expect(statics).toEqual(new Set(["src/sub.js"]))
    const all = [
      ran("tested", ["src/x.js"], 1),
      ran("loads", [], 2, ["src/x.js"]),
      { ...ran("unprinted", [], 3), prints: new Map<string, string>() },
      ran("elsewhere", [], 4, ["src/y.js"]),
      // `z.js` has no static coverage, so nothing reached it outside a test.
      ran("nothing static", [], 5, ["src/z.js"]),
      of,
      ran("later", [], 30, ["src/x.js"]),
    ]
    expect(earlierThan(of, all, new Set(["src/x.js", "src/y.js"]))).toEqual({
      earlier: { tested: { "print of tested": "s" } },
      earlierStatic: { loads: { "print of loads": "s" }, unprinted: {} },
    })
    // None where the record's own prints name no file with static coverage.
    expect(earlierThan(of, all, new Set(["src/y.js"])).earlierStatic).toEqual({})
  })

  it("holds a record to what an earlier test file reached outside a test only with ignoreStatic", () => {
    const kept = recordOfAdd({
      run: "r",
      overheadMs: 1,
      earlier: {},
      earlierStatic: { b: { p1: "s1" } },
    })
    const changed = new Map([["b", new Map([["p1", "s2"]])]])
    expect(sharesAsThen(kept, false, false, changed)).toBe(true)
    expect(sharesAsThen(kept, false, true, changed)).toBe(false)
    expect(sharesAsThen(kept, false, true, new Map([["b", new Map([["p1", "s1"]])]]))).toBe(true)
  })

  it("reuses a record only under its own isolation, while each earlier test file holds a print it had", () => {
    const kept = recordOfAdd({
      run: "r",
      overheadMs: 1,
      earlier: { b: { p1: "s1", p2: "s2" } },
      earlierStatic: {},
    })
    const holding = new Map([["b", new Map([["p2", "s2"]])]])
    expect(sharesAsThen(kept, false, false, holding)).toBe(true)
    expect(sharesAsThen(kept, true, false, holding)).toBe(false)
    expect(sharesAsThen(recordOfAdd(), true, true, holding)).toBe(true)
    expect(sharesAsThen(recordOfAdd(), false, false, holding)).toBe(false)
    // Another snapshot, a test file gone, and one that had no print.
    expect(sharesAsThen(kept, false, false, new Map([["b", new Map([["p2", "s3"]])]]))).toBe(false)
    expect(sharesAsThen(kept, false, false, new Map())).toBe(false)
    const unprinted = recordOfAdd({
      run: "r",
      overheadMs: 1,
      earlier: { b: {} },
      earlierStatic: {},
    })
    expect(sharesAsThen(unprinted, false, false, holding)).toBe(false)
  })

  it("counts each run's overhead once, however many test files are held from it", () => {
    const from = (run: string, overheadMs: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        record: recordOfAdd({ run, overheadMs, earlier: {}, earlierStatic: {} }),
        file: `test/${run}${String(i)}.test.js`,
        path: `/sandbox/test/${run}${String(i)}.test.js`,
      }))
    const fresh: CompleteDryRunResult = {
      status: DryRunStatus.Complete,
      tests: [test("test/sub.test.js#subs")],
      mutantCoverage: { perTest: {}, static: {} },
    }
    const held = [...from("whole", 1000, 426), ...from("later", 600, 1)]
    const { result, reused } = mergedRun(fresh, held, THEN, { overheadMs: 500, factor: 1.5 })
    expect(reused).toBe(427)
    expect(new Set(result.tests.map((t) => t.timeSpentMs))).toEqual(new Set([3 + 2100]))
  })
})

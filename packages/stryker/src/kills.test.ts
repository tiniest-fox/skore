// When a kill or a timeout is reused: every killer still covers the mutant with a print the
// record names at the snapshot it had then, or, for a timeout or a kill no covering file
// made, the covering test files are exactly the recorded ones and each vouches so; and the
// run's settings allow it at all.

import { describe, expect, it } from "vitest"
import {
  decodeKill,
  missOf,
  recordOf,
  refusalOf,
  reusable,
  skoreOptionsOf,
  unitsOf,
} from "./kills.ts"

const kill = {
  status: "Killed" as const,
  killedBy: ["test/a.test.js#adds"],
  failureMessage: "expected 3",
}
const timeout = { status: "Timeout" as const, killedBy: [], failureMessage: "" }

const A = "test/a.test.js"
const B = "test/b.test.js"
const C = "test/c.test.js"

/** Names a test file from a directory two above Stryker's. */
const unitOf = (id: string) => `packages/p/${id.split("#")[0] ?? id}`

const vouching = (entries: Record<string, Record<string, string>>) =>
  new Map(Object.entries(entries).map(([unit, of]) => [unit, new Map(Object.entries(of))]))

describe("a kill record", () => {
  it("ties a kill to the prints of its killers, and of each other covering file that has one", () => {
    const now = vouching({ [A]: { p1: "s1", p2: "s2" }, [B]: { p3: "s3" } })
    expect(recordOf(kill, [A, B], now)).toEqual({
      ...kill,
      prints: { [A]: { p1: "s1", p2: "s2" }, [B]: { p3: "s3" } },
    })
    // A covering file that did not kill, with no print, is left out.
    expect(recordOf(kill, [A, C], now)).toEqual({
      ...kill,
      prints: { [A]: { p1: "s1", p2: "s2" } },
    })
    // A killer with no print leaves nothing to tie the kill to.
    expect(recordOf(kill, [A], vouching({ [A]: {} }))).toBeUndefined()
    expect(recordOf(kill, [], now)).toBeUndefined()
  })

  it("needs every covering file to vouch where there is no killer among them", () => {
    const now = vouching({ [A]: { p1: "s1" }, [B]: { p3: "s3" } })
    expect(recordOf(timeout, [A, B], now)).toEqual({
      ...timeout,
      prints: { [A]: { p1: "s1" }, [B]: { p3: "s3" } },
    })
    expect(recordOf(timeout, [A, C], now)).toBeUndefined()
    // A kill made in no covering file, such as a failure at the level of a suite.
    const suite = { ...kill, killedBy: ["test/z.test.js#"] }
    expect(recordOf(suite, [A, C], now)).toBeUndefined()
  })

  it("is reused while each killer has a print it names with the same snapshot", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1", p2: "s2" } } }
    expect(reusable(record, [A], vouching({ [A]: { p2: "s2" } }))).toBe(true)
    // The print holds, but an input is no longer byte for byte what it was at the kill.
    expect(missOf(record, [A], vouching({ [A]: { p2: "s9" } }))).toEqual({
      kind: "changed",
      unit: A,
    })
    expect(missOf(record, [A], vouching({ [A]: { p9: "s1" } }))).toEqual({
      kind: "changed",
      unit: A,
    })
    expect(missOf(record, [A], new Map())).toEqual({ kind: "unheld", unit: A })
    expect(missOf(undefined, [A], new Map())).toEqual({ kind: "unrecorded" })
  })

  it("is reused as covering files that did not kill come and go, and not once a killer leaves", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1" }, [B]: { p3: "s3" } } }
    const now = vouching({ [A]: { p1: "s1" }, [B]: { p3: "s3" }, [C]: { p4: "s4" } })
    expect(reusable(record, [A, B], now)).toBe(true)
    expect(reusable(record, [A], now)).toBe(true)
    expect(reusable(record, [A, C], now)).toBe(true)
    // A file that did not kill changed: it does not vouch, so it does not matter.
    expect(reusable(record, [A, B], vouching({ [A]: { p1: "s1" }, [B]: { p3: "s9" } }))).toBe(true)
    // The test file that killed it no longer covers it; one that may assert nothing still does.
    expect(missOf(record, [B], now)).toEqual({ kind: "left", unit: A, killer: true })
  })

  it("names its killers from the directory skore's run started in", () => {
    const record = {
      ...kill,
      prints: { [`packages/p/${A}`]: { p1: "s1" } },
    }
    const now = vouching({ [`packages/p/${A}`]: { p1: "s1" } })
    expect(reusable(record, [`packages/p/${A}`, `packages/p/${B}`], now, unitOf)).toBe(true)
    expect(unitsOf(["test/a.test.js#adds", "test/b.test.js#x"], unitOf)).toEqual([
      `packages/p/${A}`,
      `packages/p/${B}`,
    ])
  })

  it("needs the exact match for a timeout, and for a kill no covering file made", () => {
    const now = vouching({ [A]: { p1: "s1" }, [B]: { p3: "s3" }, [C]: { p4: "s4" } })
    for (const record of [
      { ...timeout, prints: { [A]: { p1: "s1" }, [B]: { p3: "s3" } } },
      { ...kill, killedBy: ["test/z.test.js#"], prints: { [A]: { p1: "s1" }, [B]: { p3: "s3" } } },
    ]) {
      expect(reusable(record, [A, B], now)).toBe(true)
      const then = record.status
      expect([then, missOf(record, [A], now)]).toEqual([
        then,
        { kind: "left", unit: B, killer: false },
      ])
      expect([then, missOf(record, [A, B, C], now)]).toEqual([then, { kind: "joined", unit: C }])
      expect([
        then,
        missOf(record, [A, B], vouching({ [A]: { p1: "s1" }, [B]: { p3: "s9" } })),
      ]).toEqual([then, { kind: "changed", unit: B }])
    }
  })

  it("decodes what it encoded, a record without a status as a kill, and nothing from text it did not", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1" } } }
    expect(decodeKill(JSON.stringify(record))).toEqual(record)
    const timedOut = { ...timeout, prints: { [A]: { p1: "s1" } } }
    expect(decodeKill(JSON.stringify(timedOut))).toEqual(timedOut)
    const { status: _, ...older } = record
    expect(decodeKill(JSON.stringify(older))).toEqual(record)
    expect(decodeKill(JSON.stringify({ ...record, status: "Survived" }))).toBeUndefined()
    expect(decodeKill(JSON.stringify({ ...kill, prints: { [A]: ["p1"] } }))).toBeUndefined()
    expect(decodeKill("{")).toBeUndefined()
    expect(decodeKill(JSON.stringify({ killedBy: "x" }))).toBeUndefined()
    expect(decodeKill(undefined)).toBeUndefined()
  })

  it("names test files by their ids up to the first #", () => {
    expect(unitsOf(["test/a.test.js#adds", "test/a.test.js#x # y", "b.test.js#z"])).toEqual([
      "test/a.test.js",
      "b.test.js",
    ])
  })
})

describe("a run's settings", () => {
  it("refuse to reuse without a label or per-test coverage", () => {
    expect(refusalOf({ coverageAnalysis: "perTest" })).toBe(
      "the Stryker config names no skore.label",
    )
    expect(refusalOf({ coverageAnalysis: "all", skore: { label: "unit" } })).toBe(
      'coverageAnalysis is "all", not "perTest"',
    )
    expect(refusalOf({ coverageAnalysis: "perTest", skore: { label: "unit" } })).toBeUndefined()
  })

  it("read the skore options, leaving out what is not a string", () => {
    expect(
      skoreOptionsOf({
        coverageAnalysis: "perTest",
        skore: { label: "unit", seal: ["git", 3], store: "" },
      }),
    ).toEqual({
      label: "unit",
      seal: ["git"],
      store: undefined,
      root: undefined,
      explain: false,
      env: [],
      inputs: [],
    })
    expect(
      skoreOptionsOf({
        coverageAnalysis: "perTest",
        skore: { root: "../..", explain: true, env: ["TEST_LEVEL", 1], inputs: ["fixtures.json"] },
      }),
    ).toMatchObject({
      root: "../..",
      explain: true,
      env: ["TEST_LEVEL"],
      inputs: ["fixtures.json"],
    })
  })
})

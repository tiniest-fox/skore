// When a kill is reused: the test files covering the mutant now are the ones at the kill,
// each has a print the record names with the snapshot it had then, and the run's settings
// allow it at all.

import { describe, expect, it } from "vitest"
import { decodeKill, recordOf, refusalOf, reusable, skoreOptionsOf, unitsOf } from "./kills.ts"

const kill = { killedBy: ["test/a.test.js#adds"], failureMessage: "expected 3" }

const A = "test/a.test.js"
const B = "test/b.test.js"

const vouching = (entries: Record<string, Record<string, string>>) =>
  new Map(Object.entries(entries).map(([unit, of]) => [unit, new Map(Object.entries(of))]))

describe("a kill record", () => {
  it("ties a kill to the prints vouching for every covering test file, or to nothing", () => {
    const now = vouching({ [A]: { p1: "s1", p2: "s2" }, [B]: { p3: "s3" } })
    expect(recordOf(kill, [A, B], now)).toEqual({
      ...kill,
      prints: { [A]: { p1: "s1", p2: "s2" }, [B]: { p3: "s3" } },
    })
    expect(recordOf(kill, [A, "test/c.test.js"], now)).toBeUndefined()
    expect(recordOf(kill, [A], vouching({ [A]: {} }))).toBeUndefined()
    expect(recordOf(kill, [], now)).toBeUndefined()
  })

  it("is reused while each covering test file has a print it names with the same snapshot", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1", p2: "s2" } } }
    expect(reusable(record, [A], vouching({ [A]: { p2: "s2" } }))).toBe(true)
    // The print holds, but an input is no longer byte for byte what it was at the kill.
    expect(reusable(record, [A], vouching({ [A]: { p2: "s9" } }))).toBe(false)
    expect(reusable(record, [A], vouching({ [A]: { p9: "s1" } }))).toBe(false)
    expect(reusable(record, [A], new Map())).toBe(false)
  })

  it("is not reused once the covering test files differ from the ones at the kill", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1" }, [B]: { p3: "s3" } } }
    const now = vouching({ [A]: { p1: "s1" }, [B]: { p3: "s3" } })
    expect(reusable(record, [A, B], now)).toBe(true)
    // The test file that killed it no longer covers it; one that may assert nothing still does.
    expect(reusable(record, [B], now)).toBe(false)
    // A test file covers it now that did not at the kill.
    expect(reusable({ ...kill, prints: { [A]: { p1: "s1" } } }, [A, B], now)).toBe(false)
  })

  it("decodes what it encoded, and nothing from text it did not", () => {
    const record = { ...kill, prints: { [A]: { p1: "s1" } } }
    expect(decodeKill(JSON.stringify(record))).toEqual(record)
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
    ).toEqual({ label: "unit", seal: ["git"], store: undefined })
  })
})

// When a kill is reused: each test file covering the mutant now has a print holding that
// the record names, and the run's settings allow it at all.

import { describe, expect, it } from "vitest"
import { decodeKill, recordOf, refusalOf, reusable, skoreOptionsOf, unitsOf } from "./kills.ts"

const kill = { killedBy: ["test/a.test.js#adds"], failureMessage: "expected 3" }

describe("a kill record", () => {
  it("ties a kill to the prints holding for every covering test file, or to nothing", () => {
    const holding = new Map([
      ["test/a.test.js", ["p1", "p2"]],
      ["test/b.test.js", ["p3"]],
    ])
    expect(recordOf(kill, ["test/a.test.js", "test/b.test.js"], holding)).toEqual({
      ...kill,
      prints: { "test/a.test.js": ["p1", "p2"], "test/b.test.js": ["p3"] },
    })
    expect(recordOf(kill, ["test/a.test.js", "test/c.test.js"], holding)).toBeUndefined()
    expect(recordOf(kill, [], holding)).toBeUndefined()
  })

  it("is reused while each covering test file has a print it names holding", () => {
    const record = { ...kill, prints: { "test/a.test.js": ["p1", "p2"] } }
    const units = ["test/a.test.js"]
    expect(reusable(record, units, new Map([["test/a.test.js", ["p2"]]]))).toBe(true)
    expect(reusable(record, units, new Map([["test/a.test.js", ["p9"]]]))).toBe(false)
    expect(reusable(record, units, new Map())).toBe(false)
    // A test file that covers the mutant now and did not at the kill.
    expect(
      reusable(
        record,
        [...units, "test/b.test.js"],
        new Map([
          ["test/a.test.js", ["p1"]],
          ["test/b.test.js", ["p3"]],
        ]),
      ),
    ).toBe(false)
  })

  it("decodes what it encoded, and nothing from text it did not", () => {
    const record = { ...kill, prints: { "test/a.test.js": ["p1"] } }
    expect(decodeKill(JSON.stringify(record))).toEqual(record)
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

// The report `--top` prints, from what each session of a run read. `test/prints.test.ts` has
// the flow that reads it from real prints.

import type { Finished } from "@skore/core/session"
import { describe, expect, it } from "vitest"
import { mostDependedOn } from "./run.ts"

/** One session's end, holding a print of each test file named, on the files listed. */
const session = (files: Readonly<Record<string, readonly string[]>>): Finished => ({
  proved: [],
  missed: new Map(),
  unprinted: new Map(),
  dependencies: new Map(Object.entries(files).map(([unit, on]) => [unit, new Set(on)])),
})

describe("the files the most test files depend on", () => {
  it("ranks by test files, then by path, up to the number asked for", () => {
    const names = Array.from({ length: 11 }, (_, at) => `${String(at)}.test.js`)
    const finished = session(
      Object.fromEntries(
        names.map((name, at) => [
          name,
          ["setup.js", ...(at < 10 ? ["ten.js"] : []), ...(at < 2 ? ["b.js", "a.js", "B.js"] : [])],
        ]),
      ),
    )
    expect(mostDependedOn([finished], 3)).toBe(
      [
        "",
        "Files the most test files depend on, of 11 test files with a print:",
        "  1 file is behind all 11 test files",
        "  10  ten.js",
        "   2  B.js",
        "   2  a.js",
        "",
      ].join("\n"),
    )
  })

  it("counts a test file two sessions share once, and a test file only toward others", () => {
    const first = session({ "a.test.js": ["a.test.js", "a.js"], "b.test.js": ["b.test.js"] })
    const second = session({ "a.test.js": ["a.js"], "c.test.js": ["c.test.js", "b.test.js"] })
    expect(mostDependedOn([first, second], 10)).toBe(
      [
        "",
        "Files the most test files depend on, of 3 test files with a print:",
        "  0 files are behind all 3 test files",
        "  1  a.js",
        "  1  b.test.js",
        "",
      ].join("\n"),
    )
  })

  it("is one count where a single test file has a print", () => {
    expect(mostDependedOn([session({ "a.test.js": ["a.test.js", "a.js", "b.js"] })], 10)).toBe(
      [
        "",
        "Files the most test files depend on, of 1 test file with a print:",
        "  2 files are behind that test file",
        "",
      ].join("\n"),
    )
  })
})

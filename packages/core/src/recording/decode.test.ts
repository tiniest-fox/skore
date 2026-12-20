// The decoders the store reads recordings and prints back with: what fits comes back
// whole, and anything else — a field missing, a field of the wrong type, an unknown tag —
// comes back as nothing, which the store treats as unsure.

import { describe, expect, it } from "vitest"
import { decodePrint, decodeRecording, parsed } from "./decode.ts"
import type { Print, RunnerRecording, UnitRecording } from "./types.ts"

const UNIT: UnitRecording = {
  kind: "unit",
  test: "/repo/a.test.ts",
  runner: 7,
  after: "unit-7-0-abc-1.json",
  assumes: ["lockfile"],
  scripts: [
    { path: "/repo/a.ts", fresh: true, id: "12", generated: "abc", uncalled: [[1, 4]] },
    { path: "/repo/b.ts", fresh: false },
  ],
  facts: [{ path: "/repo/a.ts", facet: "content", value: "abc" }],
}

const RUNNER: RunnerRecording = { kind: "runner", pid: 7, facts: [] }

const PRINT: Print = {
  unit: "a.test.ts",
  inputs: [
    { _tag: "Exact", path: "data.json", facet: "content", value: "x" },
    { _tag: "Code", path: "a.ts", sha: "s", allowed: [[0, 2]], expressions: [[3, 5]] },
    { _tag: "Barrel", path: "index.ts", sha: "t", loaded: ["a.ts"] },
  ],
  assumes: ["tmpdir"],
}

describe("decoders", () => {
  it("reads back every recording and print the hook and the store write", () => {
    expect(parsed(JSON.stringify(UNIT), decodeRecording)).toEqual(UNIT)
    expect(parsed(JSON.stringify(RUNNER), decodeRecording)).toEqual(RUNNER)
    expect(parsed(JSON.stringify(PRINT), decodePrint)).toEqual(PRINT)
  })

  it("reads nothing from a file that does not fit", () => {
    const misfits = [
      "not json",
      JSON.stringify({ ...UNIT, runner: "7" }),
      JSON.stringify({ ...UNIT, after: 1 }),
      JSON.stringify({ ...UNIT, scripts: [{ path: "a", fresh: true, id: 12 }] }),
      JSON.stringify({ ...UNIT, assumes: ["clock"] }),
      JSON.stringify({ ...UNIT, scripts: [{ path: "a", fresh: true, uncalled: [[1]] }] }),
      JSON.stringify({ ...UNIT, facts: [{ path: "a", facet: "mtime", value: "1" }] }),
      JSON.stringify({ kind: "other" }),
    ]
    for (const text of misfits) expect(parsed(text, decodeRecording)).toBeUndefined()
    expect(
      parsed(JSON.stringify({ ...PRINT, inputs: [{ _tag: "Fuzzy", path: "a" }] }), decodePrint),
    ).toBeUndefined()
  })
})

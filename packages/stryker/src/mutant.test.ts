// A mutant's identity, and whether a file is still the one Stryker read as the run started.

import { mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { changedSince, identityOf } from "./mutant.ts"

const mutant = (line: number) => ({
  file: "src/a.js",
  mutatorName: "ArithmeticOperator",
  replacement: "a - b",
  location: { start: { line, column: 9 }, end: { line, column: 14 } },
})

const TEXT = "export function add(a, b) {\n  return a + b\n}\n"

describe("a mutant's identity", () => {
  it("is the same for the same mutant in the same text", () => {
    expect(identityOf(mutant(1), TEXT)).toBe(identityOf(mutant(1), TEXT))
  })

  it("changes with any edit to its file, however far from the mutant", () => {
    expect(identityOf(mutant(1), `${TEXT}// a comment\n`)).not.toBe(identityOf(mutant(1), TEXT))
    expect(identityOf(mutant(2), TEXT)).not.toBe(identityOf(mutant(1), TEXT))
  })
})

describe("a file changed since the run started", () => {
  const dir = mkdtempSync(join(tmpdir(), "skore-mutant-"))
  const file = join(dir, "a.js")
  writeFileSync(file, TEXT)
  const started = Date.now()

  it("is not changed while modified at or before the start", () => {
    utimesSync(file, new Date(started - 5000), new Date(started - 5000))
    expect(changedSince([file], started)).toBe(false)
  })

  it("is changed once modified after the start", () => {
    utimesSync(file, new Date(started + 5000), new Date(started + 5000))
    expect(changedSince([file], started)).toBe(true)
  })

  it("leaves out directories and paths that are gone", () => {
    utimesSync(dir, new Date(started + 5000), new Date(started + 5000))
    expect(changedSince([dir, join(dir, "gone.js")], started)).toBe(false)
  })
})

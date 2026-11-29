// What a failing stage printed, made fit to report.

import { describe, expect, it } from "vitest"
import { trimmedOutput } from "./output.ts"

describe("trimmedOutput", () => {
  it("drops pnpm's preamble and lifecycle lines, keeping a code frame's marked line", () => {
    const output = [
      "",
      "> @orkestra/client@ check /repo/client",
      "> tsc --noEmit",
      "",
      "lib/x.ts:1:7 - error TS2322: Type 'string' is not assignable to type 'number'.",
      "",
      '> 1 | const a: number = "x"',
      "",
      "",
      "/repo/client:",
      "\u001b[31m ELIFECYCLE \u001b[39m Command failed with exit code 2.",
      " ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @orkestra/client@ check: `tsc --noEmit`",
      "Exit status 2",
      "",
    ].join("\n")
    expect(trimmedOutput(output)).toStrictEqual([
      "lib/x.ts:1:7 - error TS2322: Type 'string' is not assignable to type 'number'.",
      "",
      '> 1 | const a: number = "x"',
    ])
  })

  it("keeps pnpm's other errors, which are the whole of what failed", () => {
    const refusal =
      " ERR_PNPM_VERIFY_DEPS_BEFORE_RUN  Cannot run because node_modules is out of date"
    expect(trimmedOutput(`${refusal}\n`)).toStrictEqual([refusal])
  })

  it("drops every duration and keeps the line it was on", () => {
    expect(
      trimmedOutput("lib/x.ts (0ms)\nFinished in 12ms on 3 files\nBuild failed in 1.2s\n"),
    ).toStrictEqual(["lib/x.ts", "Finished on 3 files", "Build failed"])
  })
})

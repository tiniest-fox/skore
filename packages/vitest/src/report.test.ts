// The failure report, on failures written by hand: the caps and the forms a real vitest run
// is slow to reach. `test/run.test.ts` has the report on a real run.

import { describe, expect, it } from "vitest"
import { CONSOLE_LINES, DETAILED, ERROR_LINES, failureReport } from "./report.ts"
import type { Failure } from "./report.ts"

const ROOT = "/repo"

const failing = (overrides: Partial<Failure> = {}): Failure => ({
  file: "/repo/packages/domain/test/dose.test.ts",
  name: "a dose > is due",
  errors: [
    {
      name: "AssertionError",
      message: "expected 1 to be 2 // Object.is equality",
      diff: "\u001b[32m- Expected\u001b[39m\n\u001b[31m+ Received\u001b[39m\n\n- 2\n+ 1",
      stacks: [
        { file: "/repo/node_modules/.pnpm/vitest/dist/index.js", line: 10, column: 3 },
        { file: "/repo/packages/domain/test/dose.test.ts", line: 12, column: 5 },
      ],
    },
  ],
  console: [],
  rerun: "pnpm test packages/domain/test/dose.test.ts -t 'is due'",
  ...overrides,
})

describe("failureReport", () => {
  it("names the file and test, the error and diff, the first frame in the checkout, and the rerun", () => {
    expect(failureReport(ROOT, [failing()])).toBe(
      [
        "FAIL packages/domain/test/dose.test.ts > a dose > is due",
        "    AssertionError: expected 1 to be 2 // Object.is equality",
        "",
        "    - Expected",
        "    + Received",
        "",
        "    - 2",
        "    + 1",
        "    at packages/domain/test/dose.test.ts:12:5",
        "  rerun: pnpm test packages/domain/test/dose.test.ts -t 'is due'",
        "",
      ].join("\n"),
    )
  })

  it("shows console output under its test, capped", () => {
    const output = Array.from({ length: CONSOLE_LINES + 5 }, (_, at) => `line ${at}\n`)
    const report = failureReport(ROOT, [failing({ console: output })]).split("\n")

    expect(report).toContain("  console:")
    expect(report).toContain(`    line ${CONSOLE_LINES - 1}`)
    expect(report).not.toContain(`    line ${CONSOLE_LINES}`)
    expect(report).toContain("    (5 more lines of console output)")
  })

  it("caps a long error", () => {
    const message = Array.from({ length: ERROR_LINES + 3 }, (_, at) => `part ${at}`).join("\n")
    const report = failureReport(ROOT, [failing({ errors: [{ message }] })]).split("\n")

    expect(report).not.toContain(`    part ${ERROR_LINES}`)
    expect(report).toContain("    (3 more lines of this error)")
  })

  it("names failures past the detailed few without their errors", () => {
    const failures = Array.from({ length: DETAILED + 2 }, (_, at) =>
      failing({ name: `test ${at}`, rerun: `pnpm test dose.test.ts -t 'test ${at}'` }),
    )
    const report = failureReport(ROOT, failures)

    expect(report.match(/AssertionError/g)).toHaveLength(DETAILED)
    expect(report).toContain(
      "2 more failing, without their errors:\nFAIL packages/domain/test/dose.test.ts > test 10\n  rerun: pnpm test dose.test.ts -t 'test 10'\n",
    )
  })

  it("says so for an error outside any test file, which has no rerun", () => {
    expect(
      failureReport(ROOT, [
        failing({ file: "", name: "", errors: [{ message: "boom" }], rerun: undefined }),
      ]),
    ).toBe("FAIL (outside any test file)\n    boom\n")
  })
})

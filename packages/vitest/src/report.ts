// The report on a vitest run's failures, from vitest's structured errors rather than its
// printed output: for each failing test, suite or file, the file, the test's name, the
// error and its diff, the first stack frame in the checkout outside \`node_modules\`, what it
// wrote to the console, and the one command that runs it again. Each part is capped, so a
// deep diff or a chatty test cannot fill a caller's output limit.
//
// **Nothing here differs between two runs of the same failure**: no durations, failing
// files in path order. A caller that compares one failure's text with the last — Orkestra
// does, to tell whether an agent is repeating itself — sees the same text.

import { relative } from "node:path"
import { stripVTControlCharacters } from "node:util"

/** The parts of vitest's serialized error the report reads. */
export interface FailedError {
  readonly name?: string
  readonly message: string
  readonly diff?: string
  readonly stacks?: ReadonlyArray<{
    readonly file: string
    readonly line: number
    readonly column: number
  }>
}

/** A failing test, or a file, suite or run that failed outside any one test. */
export interface Failure {
  /** Absolute, as vitest names it; empty for a run's own error. */
  readonly file: string
  /** The test's or suite's full name, empty for a file's or a run's own error. */
  readonly name: string
  readonly errors: ReadonlyArray<FailedError>
  /** What it wrote to stdout and stderr, in order. */
  readonly console: ReadonlyArray<string>
  /** The command that runs it again, or undefined for a run's own error. */
  readonly rerun: string | undefined
}

/** Lines of one error's message and diff kept. */
export const ERROR_LINES = 40
/** Lines of one failure's console output kept. */
export const CONSOLE_LINES = 30
/** Failures shown in full; past this only their names and commands are. */
export const DETAILED = 10

const linesOf = (text: string): readonly string[] =>
  stripVTControlCharacters(text).replace(/\s+$/, "").split("\n")

const capped = (lines: readonly string[], cap: number, what: string): readonly string[] =>
  lines.length <= cap
    ? lines
    : [...lines.slice(0, cap), `(${lines.length - cap} more lines of ${what})`]

const indented = (lines: readonly string[]): readonly string[] =>
  lines.map((line) => (line === "" ? "" : `    ${line}`))

/** The first frame in the checkout's own code, rather than a dependency's or Node's. */
const firstFrame = (root: string, error: FailedError): string | undefined => {
  const frame = error.stacks?.find(
    (stack) => stack.file.startsWith(`${root}/`) && !stack.file.includes("/node_modules/"),
  )
  return frame === undefined
    ? undefined
    : `at ${relative(root, frame.file)}:${frame.line}:${frame.column}`
}

const errorBlock = (root: string, error: FailedError): readonly string[] => {
  const head = error.name === undefined || error.name === "" ? "" : `${error.name}: `
  const body = linesOf(`${head}${error.message}`)
  const diff = error.diff === undefined ? [] : ["", ...linesOf(error.diff)]
  const frame = firstFrame(root, error)
  return [
    ...indented(capped([...body, ...diff], ERROR_LINES, "this error")),
    ...(frame === undefined ? [] : [`    ${frame}`]),
  ]
}

const consoleBlock = (output: readonly string[]): readonly string[] => {
  const lines = output.flatMap(linesOf)
  if (lines.length === 0) return []
  return ["  console:", ...indented(capped(lines, CONSOLE_LINES, "console output"))]
}

const title = (root: string, failure: Failure): string => {
  const file = failure.file === "" ? "(outside any test file)" : relative(root, failure.file)
  return `FAIL ${file}${failure.name === "" ? "" : ` > ${failure.name}`}`
}

const rerunLine = (failure: Failure): readonly string[] =>
  failure.rerun === undefined ? [] : [`  rerun: ${failure.rerun}`]

/** The report on a run's failures, paths from `root`; the empty string where there are none. */
export const failureReport = (root: string, failures: readonly Failure[]): string => {
  const shown = failures.slice(0, DETAILED).flatMap((failure) =>
    [title(root, failure)].concat(
      failure.errors.flatMap((error) => errorBlock(root, error)),
      consoleBlock(failure.console),
      rerunLine(failure),
      [""],
    ),
  )
  const named = failures
    .slice(DETAILED)
    .flatMap((failure) => [title(root, failure)].concat(rerunLine(failure)))
  const rest =
    named.length === 0
      ? []
      : [`${failures.length - DETAILED} more failing, without their errors:`, ...named, ""]
  return [...shown, ...rest].join("\n")
}

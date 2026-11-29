// What a stage printed, made fit to report: the same failure printed twice reads the same,
// and a long one keeps both ends.

import { stripVTControlCharacters } from "node:util"

/** Lines of a failing static stage's output kept from its start, and from its end. */
const HEAD_LINES = 50
const TAIL_LINES = 150

/** A duration in parentheses, or after `in` at a line's end: `(12ms)`, `in 1.2s`. */
const DURATION = /\s*\(\d+(?:\.\d+)?m?s\)|\s+in\s+\d+(?:\.\d+)?m?s\b/g

/**
 * What a failing static stage printed, less what would be there whatever happened: pnpm's
 * preamble and lifecycle lines, every duration, and the blank lines left behind.
 *
 * The preamble is matched on its header shape, `> NAME@VERSION SCRIPT /abs/dir`, and the
 * `> ` line under it, rather than on a bare `> `: that is also the marker a code frame puts
 * against the offending line. A workspace package has no version, so `VERSION` may be
 * empty. pnpm 12 prints its script as `$ SCRIPT` instead, which is dropped only as the
 * first line, before anything the script printed. Of pnpm's own errors only the one
 * repeating a failure is dropped — any other, such as a `node_modules` that does not match
 * the lockfile, is the whole of what failed.
 */
export const trimmedOutput = (output: string): readonly string[] => {
  const kept: string[] = []
  let preamble = false
  for (const raw of stripVTControlCharacters(output).split("\n")) {
    if (/^> [^ ]+@[^ ]* [^ ]+ \//.test(raw)) {
      preamble = true
      continue
    }
    const expansion =
      (preamble && raw.startsWith("> ")) || (kept.length === 0 && raw.startsWith("$ "))
    preamble = false
    if (expansion || /ELIFECYCLE|ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL|^Exit status /.test(raw)) {
      continue
    }
    // The bare directory pnpm names above a recursive run's failure.
    if (/^\/\S*:$/.test(raw)) continue
    kept.push(raw.replace(DURATION, "").trimEnd())
  }
  // Runs of blank lines as one, and none at either end.
  const collapsed = kept.filter((line, at) => line !== "" || (at > 0 && kept[at - 1] !== ""))
  while (collapsed.at(-1) === "") collapsed.pop()
  return collapsed
}

/** The lines past the cap cut from the middle, saying how many and how to see them. */
export const cutMiddle = (lines: readonly string[], command: string): readonly string[] =>
  lines.length <= HEAD_LINES + TAIL_LINES
    ? lines
    : [
        ...lines.slice(0, HEAD_LINES),
        "",
        `(${lines.length - HEAD_LINES - TAIL_LINES} lines cut here. Run \`${command}\` to see them.)`,
        "",
        ...lines.slice(lines.length - TAIL_LINES),
      ]

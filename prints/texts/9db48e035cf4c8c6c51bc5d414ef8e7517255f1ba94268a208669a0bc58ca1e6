// What a mutant is, for a kill record, and whether its file is still the one Stryker read.
//
// A mutant is its file, its mutator and replacement, its location, and a sha of its file's
// text. Stryker's own `id` is a count that an edit above the mutant renumbers, so it is no
// part of it. Any edit to the file makes every mutant in it a new one; the covering tests'
// prints would vouch for none of them anyway, since each test loaded the file.
//
// Stryker reads the files it mutates once, as the run starts, and every location it hands
// a runner is into that text. A file changed since then is not the text the mutant was made
// from, so no kill of it is kept or reused.

import { createHash } from "node:crypto"
import { statSync } from "node:fs"

/** A mutant as Stryker hands it to a test runner: the parts its identity is made of. */
export interface MutantAt {
  /** The file, from the project's root. */
  readonly file: string
  readonly mutatorName: string
  readonly replacement: string
  readonly location: {
    readonly start: { readonly line: number; readonly column: number }
    readonly end: { readonly line: number; readonly column: number }
  }
}

/** The identity of `mutant`, whose file holds `text`. */
export const identityOf = (mutant: MutantAt, text: string): string =>
  JSON.stringify([
    mutant.file,
    mutant.mutatorName,
    mutant.replacement,
    mutant.location.start,
    mutant.location.end,
    createHash("sha256").update(text).digest("hex"),
  ])

/**
 * Whether any file of `paths` was modified after `started`, in milliseconds since the
 * epoch. A directory is left out, since Stryker's own sandbox and reports change the
 * project's; a path that is gone is too, since what it now is goes into the snapshot.
 */
export const changedSince = (paths: readonly string[], started: number): boolean =>
  paths.some((path) => {
    try {
      const stat = statSync(path)
      return stat.isFile() && stat.mtimeMs > started
    } catch {
      return false
    }
  })

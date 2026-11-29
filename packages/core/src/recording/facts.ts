// logic: one fact about a path, computed the same way by the hook while a test runs and by
// the store when it checks a print in a later checkout. The two agreeing byte for byte is
// what "unchanged" means, so there is one function and each side hands it its own reads:
// the hook the `fs` functions it took before patching them, the store its own.

import type { Stats } from "node:fs"
import type { Facet } from "./types.ts"

export interface FactReads {
  readonly statSync: (path: string) => Stats
  readonly readdirSync: (path: string) => readonly string[]
  /** The sha-256 of a file's bytes; the hook shares large ones across the run. */
  readonly content: (path: string, stat: Stats) => string
  readonly sha: (text: string) => string
}

const codeOf = (cause: unknown): unknown =>
  typeof cause === "object" && cause !== null && "code" in cause ? cause.code : undefined

/**
 * One fact about a path. `undefined` where the path is something other than a file or a
 * directory — a device, a socket, a pipe — whose bytes do not stand still.
 */
export const factValueWith =
  (reads: FactReads) =>
  (path: string, facet: Facet): string | undefined => {
    try {
      const stat = reads.statSync(path)
      if (facet === "kind") return stat.isFile() ? "file" : stat.isDirectory() ? "dir" : "other"
      if (facet === "listing")
        return stat.isDirectory()
          ? reads.sha(reads.readdirSync(path).toSorted().join("\n"))
          : "notdir"
      if (stat.isDirectory()) return "dir"
      return stat.isFile() ? reads.content(path, stat) : undefined
    } catch (cause) {
      const code = codeOf(cause)
      return code === "ENOENT" || code === "ENOTDIR" ? "absent" : undefined
    }
  }

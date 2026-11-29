// What `--related` selects: the files that changed since a tree, and the project's two
// tables, as YAML in the file `--select` names, because they hold its paths:
//
// - `reads:` maps a pattern to the files that read a match off disk rather than import it,
//   so those count as changed too. A `run:<entry>` pattern is a `.ts` file a test starts as
//   a child process: its readers count when the entry or anything it imports changed, as
//   esbuild — the project's, as vitest is — follows the imports.
// - `held_back:` lists `when` patterns and `tests`: a selected test is left out unless a
//   changed file matches one of its entry's patterns or is that test itself.
//
// A pattern is a path from the root where `*` is any run of characters, `/` included.

import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { diffSince } from "@orkatest/core/tree"
import type * as EsbuildModule from "esbuild"
import type { Plugin } from "esbuild"
import { parse } from "yaml"

type Esbuild = typeof EsbuildModule

/** A stage this cannot run, said in one line. */
export class Refused extends Error {}

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined

const escaped = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** One `reads:` row: a pattern, or `run:<entry>`, and the files that read it. */
interface ReadRow {
  readonly pattern: string
  readonly readers: readonly string[]
}

/** One `held_back:` entry: the tests, and the files whose change lets them run. */
interface HeldRow {
  readonly when: readonly string[]
  readonly tests: readonly string[]
}

/** The project's two tables, from the file `--select` names. */
export interface Selection {
  readonly reads: readonly ReadRow[]
  readonly heldBack: readonly HeldRow[]
}

export const NO_SELECTION: Selection = { reads: [], heldBack: [] }

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The tables in `file`, from the root; refused, naming the file, where a row is malformed. */
export const selectionOf = (root: string, file: string): Selection => {
  const parsed: unknown = parse(readFileSync(join(root, file), "utf8"))
  const top = parsed ?? {}
  if (!isRecord(top)) throw new Refused(`${file}: not a mapping of reads: and held_back:`)
  const reads = top["reads"] ?? {}
  if (!isRecord(reads)) throw new Refused(`${file}: reads: is not a mapping`)
  const rows = Object.entries(reads).map(([pattern, readers]): ReadRow => {
    if (!isStrings(readers)) throw new Refused(`${file}: reads: ${pattern} is not a list of files`)
    return { pattern, readers }
  })
  const held = top["held_back"] ?? []
  if (!Array.isArray(held)) throw new Refused(`${file}: held_back: is not a list`)
  const heldBack = held.map((entry: unknown, at): HeldRow => {
    const when = fieldOf(entry, "when")
    const tests = fieldOf(entry, "tests")
    if (!isStrings(when) || !isStrings(tests)) {
      throw new Refused(
        `${file}: held_back: entry ${at + 1} needs a list of files under when: and tests:`,
      )
    }
    return { when, tests }
  })
  return { reads: rows, heldBack }
}

/** A pattern as a test of a path from the root: `*` is any run of characters, `/` included. */
const matcherOf = (pattern: string): RegExp =>
  new RegExp(`^${pattern.split("*").map(escaped).join(".*")}$`)

const matchesAny = (patterns: readonly string[], paths: readonly string[]): boolean =>
  patterns.some((pattern) => {
    const matcher = matcherOf(pattern)
    return paths.some((path) => matcher.test(path))
  })

const isEsbuild = (loaded: unknown): loaded is Esbuild =>
  typeof loaded === "object" &&
  loaded !== null &&
  typeof Reflect.get(loaded, "build") === "function"

/**
 * Follows a bare import only where it resolves outside `node_modules`: a workspace package
 * such as a shared one is a link into the checkout, and an edit to it reaches a child like
 * any other, while every third-party package resolves inside.
 */
const workspaceOnly: Plugin = {
  name: "workspace-only",
  setup: (build) => {
    build.onResolve({ filter: /^[^./]/ }, async (args) => {
      if (args.pluginData === "inner") return undefined
      const { path, external, errors } = await build.resolve(args.path, {
        kind: args.kind,
        importer: args.importer,
        resolveDir: args.resolveDir,
        pluginData: "inner",
      })
      if (errors.length > 0) return { errors }
      return external || path.includes("/node_modules/")
        ? { path: args.path, external: true }
        : { path }
    })
  },
}

/** Every file, from the root, a spawned entry imports, the entry among them. */
type Reach = ReadonlySet<string> | "everything"

/**
 * Each `run:` entry's static imports, by an esbuild bundle that writes nothing — esbuild
 * from the project's own install, as vitest is. An entry not on disk reaches nothing, since
 * nothing can start it. **An entry esbuild cannot follow reaches everything**, as does every
 * entry where the project has no esbuild: a failure to list imports must select more tests,
 * never fewer.
 */
const reachOf = async (
  root: string,
  entries: readonly string[],
): Promise<ReadonlyMap<string, Reach>> => {
  const reach = new Map<string, Reach>()
  if (entries.length === 0) return reach
  let esbuild: Esbuild | undefined
  try {
    const loaded: unknown = await import(
      pathToFileURL(createRequire(join(root, "package.json")).resolve("esbuild")).href
    )
    if (isEsbuild(loaded)) esbuild = loaded
  } catch {
    esbuild = undefined
  }
  for (const entry of entries) {
    if (esbuild === undefined) reach.set(entry, "everything")
    else if (!existsSync(join(root, entry))) reach.set(entry, new Set())
    else {
      // oxlint-disable-next-line no-await-in-loop -- one esbuild service, one bundle at a time
      reach.set(entry, await bundleInputs(esbuild, root, entry))
    }
  }
  await esbuild?.stop()
  return reach
}

const bundleInputs = async (esbuild: Esbuild, root: string, entry: string): Promise<Reach> => {
  try {
    const { metafile } = await esbuild.build({
      entryPoints: [entry],
      absWorkingDir: root,
      bundle: true,
      write: false,
      metafile: true,
      platform: "node",
      format: "esm",
      logLevel: "silent",
      plugins: [workspaceOnly],
    })
    return new Set(Object.keys(metafile.inputs))
  } catch {
    return "everything"
  }
}

/**
 * The readers `reads:` names for the files that changed: a row's readers when a changed file
 * matches its pattern, or for a `run:<entry>` row, when one is the entry or anything it
 * imports — what a child imports is outside vitest's graph too.
 */
const readersOf = async (
  root: string,
  selection: Selection,
  diffed: readonly string[],
): Promise<readonly string[]> => {
  if (diffed.length === 0) return []
  const entries = selection.reads
    .filter((row) => row.pattern.startsWith("run:"))
    .map((row) => row.pattern.slice("run:".length))
  const reach = await reachOf(root, entries)
  const paths = new Set(diffed)
  return selection.reads.flatMap((row) => {
    if (!row.pattern.startsWith("run:")) {
      return matchesAny([row.pattern], diffed) ? row.readers : []
    }
    const reached = reach.get(row.pattern.slice("run:".length)) ?? "everything"
    const hit = reached === "everything" || [...reached].some((file) => paths.has(file))
    return hit ? row.readers : []
  })
}

/** What `--related` selects from. */
export interface Changes {
  /** Every file that differs, from the root. */
  readonly diffed: readonly string[]
  /** `diffed`, then each reader `reads:` names for one of them. */
  readonly changed: readonly string[]
}

export const changesOf = async (
  root: string,
  selection: Selection,
  from: string,
): Promise<Changes | undefined> => {
  let diffed: readonly string[]
  try {
    diffed = diffSince(root, from)
  } catch {
    return undefined
  }
  const readers = await readersOf(root, selection, diffed)
  return { diffed, changed: [...new Set([...diffed, ...readers])] }
}

/**
 * The test files `held_back:` leaves out, from the root: every test of an entry none of
 * whose `when` patterns a changed file matches, less any of those tests that itself changed.
 */
export const heldBackFiles = (
  selection: Selection,
  diffed: readonly string[],
): ReadonlySet<string> => {
  const changed = new Set(diffed)
  return new Set(
    selection.heldBack
      .filter((row) => !matchesAny(row.when, diffed))
      .flatMap((row) => row.tests.filter((test) => !changed.has(test))),
  )
}

// What a Stryker run's kills, timeouts and dry-run parts were made under, beyond the prints
// of the tests that made them: the mutation config, and the environment `skore.env` names.
//
// The prints are the project's own skore run's, made under its own config, so they say
// nothing of the config Stryker runs vitest with. The mutation config is every file of it:
// the Stryker config file, the Vitest config file each vitest project was loaded from and
// every file that config imports, as Vite records them, each file its `setupFiles` and
// `globalSetup` name, and each file `skore.inputs` lists. Each is hashed by its bytes and
// named from the directory Stryker runs in; a worker, which runs in a sandbox copy of that
// directory, reads the original of each sandbox file it names.
//
// The sha of those files, the value of each variable `skore.env` names, and the print key
// together make the **record key**, under which kills, timeouts and dry-run parts are kept
// and read. Prints are still read under the print key alone. A config edit moves the record
// key, so every record is missed; reverting it finds the old records where they were.
//
// Where any of those files cannot be read, or one changed since the run started, there is
// no record key: the plugin reuses nothing and keeps nothing, and says why.

import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { type Configured, skoreOptionsOf } from "./kills.ts"
import { changedSince } from "./mutant.ts"

/** The record key of a run, or why it has none. */
export type RecordKey = { readonly records: string } | { readonly why: string }

const fieldOf = (value: unknown, name: string): unknown => {
  try {
    return typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined
  } catch {
    // A getter of the Vitest instance that throws, as before it is set up.
    return undefined
  }
}

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string")

/** A config option that names files: none, one path, or a list of them. */
const pathsIn = (value: unknown): readonly string[] | undefined =>
  value === undefined
    ? []
    : typeof value === "string"
      ? [value]
      : isStrings(value)
        ? value
        : undefined

/** The config file a Vite server was loaded from and every file it imports, or `undefined` where it says neither. */
const viteFilesOf = (vite: unknown): readonly string[] | undefined => {
  const config = fieldOf(vite, "config")
  if (typeof config !== "object" || config === null) return undefined
  const file = fieldOf(config, "configFile")
  const deps = fieldOf(config, "configFileDependencies")
  if ((file !== undefined && typeof file !== "string") || !isStrings(deps)) return undefined
  return file === undefined ? deps : [file, ...deps]
}

/**
 * Every file the Vitest instance `ctx` was configured from, by its absolute path: each
 * config file and its imports, and each file a project's `setupFiles` and `globalSetup`
 * name. `undefined` where `ctx` does not say them all.
 */
export const vitestFilesOf = (ctx: unknown): readonly string[] | undefined => {
  const root = viteFilesOf(fieldOf(ctx, "vite"))
  const projects = fieldOf(ctx, "projects")
  if (root === undefined || !Array.isArray(projects)) return undefined
  const files = new Set(root)
  for (const project of projects) {
    const config = fieldOf(project, "config")
    const vite = fieldOf(project, "vite")
    const own = vite === undefined ? [] : viteFilesOf(vite)
    const setup = pathsIn(fieldOf(config, "setupFiles"))
    const global = pathsIn(fieldOf(config, "globalSetup"))
    if (own === undefined || setup === undefined || global === undefined) return undefined
    for (const file of [...own, ...setup, ...global]) files.add(file)
  }
  return [...files]
}

/** The names Stryker looks for its config under, in its order, where none is given. */
const STRYKER_CONFIGS = ["", "."].flatMap((prefix) =>
  [".conf", ".config"].flatMap((suffix) =>
    ["json", "js", "mjs", "cjs"].map((ext) => `${prefix}stryker${suffix}.${ext}`),
  ),
)

/** The Stryker config file a run in `stryker` read: the one it was given, or the first it finds. */
export const strykerConfigOf = (options: Configured, stryker: string): string | undefined => {
  const given = options["configFile"]
  if (typeof given === "string") return resolve(stryker, given)
  return STRYKER_CONFIGS.map((name) => join(stryker, name)).find((path) => existsSync(path))
}

/** Where a worker's files are: Stryker's own directory, and the sandbox copy of it the worker runs in. */
export interface Directories {
  readonly stryker: string
  readonly sandbox: string
}

/** `path` named from `root`, with `/` between its parts. */
const nameFrom = (root: string, path: string): string => relative(root, path).split(sep).join("/")

/** The original in Stryker's directory of a file the sandbox holds; any other file is its own. */
const originalOf = (path: string, at: Directories): string => {
  const inside = relative(at.sandbox, path)
  return inside.startsWith(`..${sep}`) || isAbsolute(inside) ? path : join(at.stryker, inside)
}

/** The value of each variable of `names`, sorted by name: an unset one has none, an empty one has "". */
const envOf = (names: readonly string[], env: NodeJS.ProcessEnv): readonly string[][] =>
  [...new Set(names)].toSorted().map((name) => {
    const value = env[name]
    return value === undefined ? [name] : [name, value]
  })

/**
 * The record key of a run whose prints are under `printKey`, or why it has none: `vitest`
 * is every file its Vitest instance was configured from, `undefined` where it could not
 * say, `started` is when the run started, and `env` the environment the variables of
 * `skore.env` are read from.
 */
export const recordKeyOf = (o: {
  readonly options: Configured
  readonly printKey: string
  readonly vitest: readonly string[] | undefined
  readonly at: Directories
  readonly started: number
  readonly env: NodeJS.ProcessEnv
}): RecordKey => {
  if (o.vitest === undefined)
    return { why: "the skore runner cannot read the Vitest config's imports and named files" }
  const skore = skoreOptionsOf(o.options)
  const strykerConfig = strykerConfigOf(o.options, o.at.stryker)
  const paths = new Set([
    ...(strykerConfig === undefined ? [] : [strykerConfig]),
    ...o.vitest.map((path) => originalOf(path, o.at)),
    ...skore.inputs.map((path) => resolve(o.at.stryker, path)),
  ])
  const files: string[][] = []
  for (const path of paths) {
    const name = nameFrom(o.at.stryker, path)
    if (changedSince([path], o.started))
      return { why: `${name}, which the mutation config is made of, changed since the run started` }
    try {
      files.push([name, createHash("sha256").update(readFileSync(path)).digest("hex")])
    } catch {
      return { why: `cannot read ${name}, which the mutation config is made of` }
    }
  }
  const made = JSON.stringify([
    "records",
    o.printKey,
    files.toSorted(([a = ""], [b = ""]) => (a < b ? -1 : a > b ? 1 : 0)),
    envOf(skore.env, o.env),
  ])
  // Under the print key, so `skore --sync` carries the records in that key's print ref.
  return { records: `${o.printKey}/${createHash("sha256").update(made).digest("hex")}` }
}

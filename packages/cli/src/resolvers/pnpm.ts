// The resolver for pnpm: a command of the form `pnpm [--filter <pkg> | -r] <script>
// [words…]` is looked up in that package's `package.json` — each workspace package's, for
// `-r` — and resolved into stages:
//
// - a script joined by ` && ` resolves each part in order, each through every resolver
//   again, so a whole chain runs from its name and no copy of it can drift;
// - a script a runner plugin claims — one starting with `vitest` — is a stage of its own
//   text, which the plugin runs file by file;
// - anything else is a stage run through pnpm, so pnpm's own refusals — a `node_modules`
//   that does not match the lockfile — reach the report.
//
// Words after the script name pass through as `pnpm` passes them, onto the end of the
// script's text — so onto the last part of a chain — which is how `--shard=1/2` and a
// reporter reach vitest.

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, relative } from "node:path"
import type { Resolver, ResolveContext, Stage } from "@orkatest/core/plugin"
import { Refused } from "../refused.ts"

const manifestOf = (dir: string): unknown =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined

/** Each workspace package `pnpm ls` lists for `selector`, as its directory. */
const listed = (root: string, selector: readonly string[]): readonly string[] => {
  const packages: unknown = JSON.parse(
    execFileSync("pnpm", [...selector, "ls", "--depth", "-1", "--json"], {
      cwd: root,
      encoding: "utf8",
    }),
  )
  return (Array.isArray(packages) ? packages : [])
    .map((entry: unknown) => fieldOf(entry, "path"))
    .filter((path): path is string => typeof path === "string")
}

/** The directory of the workspace package `filter` names. */
const packageDir = (root: string, filter: string): string => {
  const [path] = listed(root, ["--filter", filter])
  if (path === undefined) throw new Refused(`pnpm --filter ${filter}: no such package`)
  return path
}

const scriptOf = (dir: string, script: string): string | undefined => {
  const text = fieldOf(fieldOf(manifestOf(dir), "scripts"), script)
  return typeof text === "string" ? text : undefined
}

/**
 * Every package but the root that has `script`, as `pnpm -r` runs it: the root is the
 * workspace, not one of its packages.
 */
const recursiveDirs = (root: string, script: string): readonly string[] => {
  const dirs = listed(root, ["-r"]).filter(
    (dir) => dir !== root && scriptOf(dir, script) !== undefined,
  )
  if (dirs.length === 0) throw new Refused(`pnpm -r ${script}: no package has the script`)
  return dirs
}

/** `pnpm [--filter <pkg> | -r] <script> [words…]`, read off its words. */
interface PnpmCall {
  readonly filter: string | undefined
  readonly recursive: boolean
  readonly script: string
  readonly words: readonly string[]
}

const wordsOf = (command: string): readonly string[] =>
  command.split(/\s+/).filter((word) => word !== "")

/** The call a command makes, or undefined where it is not a script a package names. */
const pnpmCall = (command: string): PnpmCall | undefined => {
  const words = wordsOf(command)
  if (words[0] !== "pnpm") return undefined
  const recursive = words[1] === "-r" || words[1] === "--recursive"
  const filter = words[1] === "--filter" || words[1] === "-F" ? words[2] : undefined
  let at = 1
  if (recursive) at = 2
  if (filter !== undefined) at = 3
  const script = words[at]
  if (script === undefined || script.startsWith("-")) return undefined
  return { filter, recursive, script, words: words.slice(at + 1) }
}

/** How a person runs `script` in `dir` from the root: by the package's name, or its path. */
const scriptCommand = (root: string, dir: string, script: string): string => {
  if (dir === root) return `pnpm ${script}`
  const name = fieldOf(manifestOf(dir), "name")
  const filter = typeof name === "string" ? name : `./${relative(root, dir)}`
  return `pnpm --filter ${filter} ${script}`
}

const withWords = (text: string, words: readonly string[]): string => [text, ...words].join(" ")

/** One package's script as stages: a chain part by part, the words onto the last. */
const resolveScript = (call: PnpmCall, dir: string, context: ResolveContext): readonly Stage[] => {
  const script = scriptCommand(context.root, dir, call.script)
  const command = withWords(script, call.words)
  const text = scriptOf(dir, call.script)
  const throughPnpm: Stage = { command, dir: context.root, text: command, script }
  // pnpm says it has no such script, as the stage's failure.
  if (text === undefined) return [throughPnpm]
  const parts = text.split(" && ")
  if (parts.length > 1) {
    const last = parts.length - 1
    return parts.flatMap((part, at) =>
      context.again(at === last ? withWords(part, call.words) : part, dir),
    )
  }
  if (pnpmCall(text) !== undefined) return context.again(withWords(text, call.words), dir)
  const own: Stage = { command, dir, text: withWords(text, call.words), script }
  return context.claimed(own) ? [own] : [throughPnpm]
}

export const pnpmResolver: Resolver = {
  name: "pnpm",
  resolve: (command, context) => {
    const call = pnpmCall(command)
    if (call === undefined) return undefined
    if (call.recursive)
      return recursiveDirs(context.root, call.script).flatMap((at) =>
        resolveScript(call, at, context),
      )
    const dir = call.filter === undefined ? context.dir : packageDir(context.root, call.filter)
    return resolveScript(call, dir, context)
  },
}

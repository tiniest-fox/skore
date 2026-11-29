// orkatest: wrap a test command, and skip every test file already proven.
//
//   orkatest [options] <command>…          each argument a command, run in order
//   orkatest [options] -- <word>…          the words after `--` one command
//   orkatest changed [--select <file>]     what `--related` counts as changed; runs nothing
//
// Run it from the root of the checkout: every unit is named from the directory it starts in.

import { existsSync } from "node:fs"
import { join } from "node:path"
import type { Related, Resolver, RunnerPlugin } from "@orkatest/core/plugin"
import { openStore } from "@orkatest/core/store"
import { branchBase, holdsTree, topLevel, workingTree } from "@orkatest/core/tree"
import { changesOf, NO_SELECTION, selectionOf } from "@orkatest/vitest/related"
import { vitestPlugin } from "@orkatest/vitest/plugin"
import { type Parsed, parse, storeDir, USAGE, VALUED } from "./options.ts"
import { proofs } from "./proofs.ts"
import { Refused } from "./refused.ts"
import { resolveAll } from "./resolve.ts"
import { pnpmResolver } from "./resolvers/pnpm.ts"
import { run } from "./run.ts"

/**
 * Node's warning that `stripTypeScriptTypes` is experimental, which a confined edit's
 * check calls: said to a person on every run that judged one, about nothing they can act on.
 */
const emitWarning = process.emitWarning.bind(process)
process.emitWarning = (warning: string | Error, ...rest: unknown[]): void => {
  const text = typeof warning === "string" ? warning : warning.message
  if (text.includes("stripTypeScriptTypes")) return
  Reflect.apply(emitWarning, process, [warning, ...rest])
}

const RESOLVERS: readonly Resolver[] = [pnpmResolver]
const PLUGINS: readonly RunnerPlugin[] = [vitestPlugin]

const variable = (name: string): string | undefined => {
  const value = process.env[name]
  return value === undefined || value === "" ? undefined : value
}

/** What a pass of the whole run is kept by, for `--related` to measure from next time. */
const runName = (commands: readonly string[]): string => `run\n${commands.join("\n")}`

const changed = async (root: string, parsed: Parsed): Promise<number> => {
  const selection = parsed.select === undefined ? NO_SELECTION : selectionOf(root, parsed.select)
  const since = parsed.sinceTree ?? variable("ORKESTRA_PASSED_TREE")
  const base = parsed.base ?? variable("ORKESTRA_BASE_COMMIT")
  const from = since !== undefined && holdsTree(root, since) ? since : branchBase(root, base)
  const changes = await changesOf(root, selection, from)
  if (changes === undefined) {
    console.error("orkatest: git could not say what changed")
    return 1
  }
  process.stdout.write(changes.changed.map((file) => `${file}\n`).join(""))
  return 0
}

/**
 * The subcommand, where the first argument that is not an option or an option's value names
 * one, and the arguments without it.
 */
const verbOf = (
  args: readonly string[],
): { readonly verb: "proofs" | "changed" | undefined; readonly rest: readonly string[] } => {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? ""
    if (VALUED.has(arg)) at += 1
    else if (arg === "--" || !arg.startsWith("--")) {
      const verb = arg === "proofs" || arg === "changed" ? arg : undefined
      return verb === undefined
        ? { verb, rest: args }
        : { verb, rest: args.filter((_, i) => i !== at) }
    }
  }
  return { verb: undefined, rest: args }
}

const main = async (args: readonly string[]): Promise<number> => {
  const root = process.cwd()
  const { verb, rest } = verbOf(args)
  if (verb === "proofs") return proofs(root, rest)
  if (verb === "changed") {
    const parsed = parse(["--related", ...rest])
    if (parsed.commands.length > 0) throw new Refused("changed takes no command")
    return changed(root, parsed)
  }
  const parsed = parse(args)
  if (parsed.commands.length === 0) {
    console.error(USAGE)
    return 2
  }
  const store = openStore(storeDir(root, parsed.store))
  const inGit = topLevel(root) !== undefined
  const tree = inGit ? workingTree(root, parsed.ignoreGenerated) : undefined
  const name = runName(parsed.commands)
  const since =
    parsed.sinceTree ?? variable("ORKESTRA_PASSED_TREE") ?? (await store.lastPassed(name, root))
  const related: Related | undefined = parsed.related
    ? {
        since,
        base: parsed.base ?? variable("ORKESTRA_BASE_COMMIT"),
        select: parsed.select,
      }
    : undefined
  if (parsed.select !== undefined && !existsSync(join(root, parsed.select)))
    throw new Refused(`--select ${parsed.select}: no such file`)
  const stages = resolveAll(root, parsed.commands, RESOLVERS, PLUGINS)
  const code = await run(stages, {
    root,
    store,
    tree,
    plugins: PLUGINS,
    label: parsed.label,
    sealed: parsed.sealed,
    across: parsed.across,
    units: parsed.units,
    prints: parsed.prints,
    passCache: parsed.passCache,
    parallel: parsed.parallel,
    keepGoing: parsed.keepGoing,
    related,
  })
  if (code === 0 && tree !== undefined) await store.passedOn(name, root, tree)
  return code
}

/** Run only where Node started this file, so a test can import `parse` without running anything. */
if (/[\\/](main\.ts|orkatest\.(js|mjs))$/.test(process.argv[1] ?? "")) {
  const code = await main(process.argv.slice(2)).catch((error: unknown) => {
    if (!(error instanceof Refused)) throw error
    console.error(`orkatest: ${error.message}`)
    return 2
  })
  process.exitCode = code
}

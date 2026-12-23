// skore: wrap a test command, and skip every test file already proven.
//
//   skore [options] <command>…          each argument a command, run in order
//   skore [options] -- <word>…          the words after `--` one command
//   skore changed [--select <file>]     what `--related` counts as changed; runs nothing
//
// With `--sync <remote>`, the run fetches the records it reads from that git remote before
// it starts, publishes the test files and commands that passed to it as it goes, and publishes
// everything it keeps after it ends, whatever its exit code (see `sync.ts`). A sync that cannot
// happen says so in one line, and the run goes on.
//
// Run it from the root of the checkout: every unit is named from the directory it starts in.

import { existsSync } from "node:fs"
import { join } from "node:path"
import { printKey, unitKey } from "@skore/core/keys"
import type { Related, Stage } from "@skore/core/plugin"
import { openStore, type Store, storeDir } from "@skore/core/store"
import {
  fetchShared,
  notSynced,
  PUBLISH_EVERY_MS,
  publishDuring,
  publishShared,
  type Shared,
} from "@skore/core/sync"
import { branchBase, holdsTree, topLevel, workingTree } from "@skore/core/tree"
import { labelOf } from "./label.ts"
import { changesOf, NO_SELECTION, selectionOf } from "@skore/vitest/related"
import { type Parsed, parse, USAGE, VALUED } from "./options.ts"
import { PLUGINS, RESOLVERS } from "./plugins.ts"
import { Refused } from "./refused.ts"
import { resolveAll } from "./resolve.ts"
import { run, type RunOptions, stagePassKey } from "./run.ts"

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

const variable = (name: string): string | undefined => {
  const value = process.env[name]
  return value === undefined || value === "" ? undefined : value
}

/**
 * How long a `--sync` run waits between publishes. The variable is for skore's own tests,
 * which cannot wait that long, and is not an option.
 */
const publishEveryMs = (): number =>
  Number(variable("SKORE_TEST_PUBLISH_EVERY_MS")) || PUBLISH_EVERY_MS

/** What a pass of the whole run is kept by, for `--related` to measure from next time. */
const runName = (commands: readonly string[]): string => `run\n${commands.join("\n")}`

const changed = async (root: string, parsed: Parsed): Promise<number> => {
  const selection = parsed.select === undefined ? NO_SELECTION : selectionOf(root, parsed.select)
  const since = parsed.sinceTree ?? variable("ORKESTRA_PASSED_TREE")
  const base = parsed.base ?? variable("ORKESTRA_BASE_COMMIT")
  const from = since !== undefined && holdsTree(root, since) ? since : branchBase(root, base)
  const changes = await changesOf(root, selection, from)
  if (changes === undefined) {
    console.error("skore: git could not say what changed")
    return 1
  }
  process.stdout.write(changes.changed.map((file) => `${file}\n`).join(""))
  return 0
}

/** The keys of every record a run of `stages` reads and keeps, for `--sync`. */
const keysOf = (
  root: string,
  stages: readonly Stage[],
  parsed: Parsed,
  store: Store,
  tree: string | undefined,
): {
  readonly prints: readonly string[]
  readonly units: readonly string[]
  readonly passes: readonly string[]
} => {
  const { machine } = store
  const labels = new Set(
    stages.flatMap((stage) => {
      const plugin = PLUGINS.find((p) => p.claims(stage))
      return plugin === undefined ? [] : [labelOf(root, plugin, stage, parsed.label)]
    }),
  )
  const unclaimed = stages.filter((stage) => !PLUGINS.some((p) => p.claims(stage)))
  const across = parsed.across
  return {
    prints: parsed.prints
      ? [...labels].map((label) => printKey({ label, machine, sealed: parsed.sealed }))
      : [],
    units:
      parsed.units && tree !== undefined
        ? [...labels].map((label) => unitKey({ tree, label, machine, across }))
        : [],
    passes:
      parsed.passCache && tree !== undefined
        ? unclaimed.map((stage) => stagePassKey(root, stage, tree, machine, across))
        : [],
  }
}

/**
 * The subcommand, where the first argument that is not an option or an option's value names
 * one, and the arguments without it.
 */
const verbOf = (
  args: readonly string[],
): { readonly verb: "changed" | undefined; readonly rest: readonly string[] } => {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? ""
    if (VALUED.has(arg)) at += 1
    else if (arg === "--" || !arg.startsWith("--")) {
      const verb = arg === "changed" ? arg : undefined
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
  const keys = keysOf(root, stages, parsed, store, tree)
  let shared: Shared | undefined
  if (parsed.sync !== undefined && !inGit)
    process.stderr.write(notSynced(parsed.sync, "not in a git repository"))
  else if (parsed.sync !== undefined) {
    const at = { cwd: root, remote: parsed.sync, store }
    const why = await fetchShared(at, { prints: keys.prints, tree })
    // A remote that could not be fetched from is not published to either: one line, one wait.
    if (why === undefined) shared = at
    else process.stderr.write(notSynced(parsed.sync, why))
  }
  const options: RunOptions = {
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
    explain: parsed.explain,
    top: parsed.top,
  }
  const running = (): Promise<number> => run(stages, options)
  const code = await (shared === undefined
    ? running()
    : publishDuring(shared, { ...keys, tree }, publishEveryMs(), running))
  if (code === 0 && tree !== undefined) await store.passedOn(name, root, tree)
  if (shared !== undefined) {
    const why = await publishShared(shared, { ...keys, tree })
    if (why !== undefined) process.stderr.write(notSynced(shared.remote, why))
  }
  return code
}

// The CLI's entry, from `bin/skore.js` or as the bundle npm links, often through a
// symlink; nothing else imports it.
process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
  if (!(error instanceof Refused)) throw error
  console.error(`skore: ${error.message}`)
  return 2
})

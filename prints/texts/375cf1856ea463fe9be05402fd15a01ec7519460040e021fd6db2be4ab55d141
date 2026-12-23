// One run: the stages in order, each claimed stage through its runner plugin with the
// session its label keeps, each other stage as written and skipped whole on a tree it
// passed on.
//
// **The run stops at the first stage that fails.** `--parallel` starts consecutive
// unclaimed stages together and reports them in chain order, so a failure reads the same
// however they happened to finish: the first failing one in that order, and nothing after
// it. `--keep-going` runs every claimed stage after a failure, no unclaimed one, and names
// every failing stage at the end.
//
// **Everything printed is part of a failure a caller may store**, and compare with the
// last. So nothing this adds differs between two runs of the same failure: no durations,
// stages in chain order, failing files in path order.

import { relative } from "node:path"
import { passKey } from "@skore/core/keys"
import type { Across, Machine } from "@skore/core/machine"
import type { Outcome, Related, RunnerPlugin, Stage } from "@skore/core/plugin"
import { type Finished, type Session, startSession } from "@skore/core/session"
import type { Store } from "@skore/core/store"
import { labelOf } from "./label.ts"
import { runStatic } from "./static.ts"

export interface RunOptions {
  readonly root: string
  readonly store: Store
  /** The checkout's tree, taken before anything ran; `undefined` outside git. */
  readonly tree: string | undefined
  readonly plugins: readonly RunnerPlugin[]
  /** What claimed stages are kept under; each plugin's name where not given. */
  readonly label: string | undefined
  readonly sealed: readonly string[]
  readonly across: Across
  readonly units: boolean
  readonly prints: boolean
  readonly passCache: boolean
  readonly parallel: boolean
  readonly keepGoing: boolean
  readonly related: Related | undefined
  /** Whether to say, after the run, why each test file that ran had to. */
  readonly explain: boolean
  /** How many of the files the most test files depend on to list after the run, where asked. */
  readonly top: number | undefined
}

/** The key an unclaimed stage's pass on `tree` is kept under. */
export const stagePassKey = (
  root: string,
  stage: Stage,
  tree: string,
  machine: Machine,
  across: Across,
): string =>
  passKey({ tree, command: `${relative(root, stage.dir)}\n${stage.text}`, machine, across })

/** A stage with the plugin that claims it, if one does. */
interface Planned {
  readonly stage: Stage
  readonly plugin: RunnerPlugin | undefined
}

/** What one run of the stages has come to: the commands that failed so far. */
interface Tally {
  readonly failed: string[]
}

const say = (text: string): void => {
  process.stdout.write(text)
}

/**
 * The stages in the batches they start in: with `--parallel`, each run of consecutive
 * unclaimed stages together; every claimed stage alone, since a suite already takes every core.
 */
const batchesOf = (planned: readonly Planned[], parallel: boolean): readonly Planned[][] => {
  const batches: Planned[][] = []
  for (const each of planned) {
    const last = batches.at(-1)
    const joins =
      parallel &&
      each.plugin === undefined &&
      last !== undefined &&
      last.every((p) => p.plugin === undefined)
    if (joins) last.push(each)
    else batches.push([each])
  }
  return batches
}

/** Prints how a stage ended. Whether the run carries on past it. */
const reported = (stage: Stage, outcome: Outcome, keepGoing: boolean, tally: Tally): boolean => {
  if (outcome.passed) {
    say(outcome.text)
    return true
  }
  tally.failed.push(stage.command)
  const after = keepGoing ? "." : ", and nothing after it ran."
  say(`\`${stage.command}\` failed${after}\n\n${outcome.text}`)
  return keepGoing
}

const notRun = (stage: Stage): void => {
  say(`– ${stage.command}, not run: a stage before it failed\n`)
}

/**
 * Why each test file that ran and passed had to run, and whether it now has a print: the
 * input that stopped its print holding, or what the hook could not account for.
 */
export const explained = (finished: readonly Finished[]): string => {
  const rows = finished.flatMap(({ proved, missed, unprinted }) =>
    proved.map((unit) => {
      const before = missed.get(unit)
      const after = unprinted.get(unit)
      const why = before === undefined ? "it had no print" : `its print no longer held: ${before}`
      const now = after === undefined ? "a print is kept" : `no print kept: ${after}`
      return `  ${unit} — ${why}; ${now}\n`
    }),
  )
  return rows.length === 0 ? "" : `\nWhy each test file ran:\n${rows.toSorted().join("")}`
}

const counted = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`

/**
 * The `top` files the most test files depend on, of every test file whose print holds, ran or
 * skipped. The files behind all of them would fill the list, so one line counts those. A
 * test file does not count toward itself.
 */
export const mostDependedOn = (finished: readonly Finished[], top: number): string => {
  // By test file, so one that two labels share counts once.
  const byUnit = new Map<string, Set<string>>()
  for (const [unit, files] of finished.flatMap(({ dependencies }) => [...dependencies]))
    byUnit.set(unit, new Set([...(byUnit.get(unit) ?? []), ...files]))
  if (byUnit.size === 0) return "\n--top: no test file has a print to count\n"
  const counts = new Map<string, number>()
  for (const [unit, files] of byUnit)
    for (const file of files) if (file !== unit) counts.set(file, (counts.get(file) ?? 0) + 1)
  const ranked = [...counts]
    .filter(([, count]) => count < byUnit.size)
    .toSorted(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .slice(0, top)
  const shared = [...counts.values()].filter((count) => count === byUnit.size).length
  const all = byUnit.size === 1 ? "that test file" : `all ${String(byUnit.size)} test files`
  const width = String(ranked[0]?.[1] ?? "").length
  return [
    `\nFiles the most test files depend on, of ${counted(byUnit.size, "test file")} with a print:\n`,
    `  ${counted(shared, "file")} ${shared === 1 ? "is" : "are"} behind ${all}\n`,
    ...ranked.map(([file, count]) => `  ${String(count).padStart(width)}  ${file}\n`),
  ].join("")
}

export const run = async (stages: readonly Stage[], options: RunOptions): Promise<number> => {
  const sessions = new Map<string, Session>()
  const sessionFor = async (plugin: RunnerPlugin, stage: Stage): Promise<Session> => {
    const label = labelOf(options.root, plugin, stage, options.label)
    const held = sessions.get(label)
    if (held !== undefined) return held
    const made = await startSession(options.store, {
      root: options.root,
      label,
      tree: options.tree,
      across: options.across,
      units: options.units,
      prints: options.prints,
      sealed: options.sealed,
      profiles: options.plugins.flatMap((p) => p.profile ?? []),
      explain: options.explain,
      dependencies: options.top !== undefined,
    })
    sessions.set(label, made)
    return made
  }

  /** An unclaimed stage, or its pass on this tree. */
  const runUnclaimed = async (stage: Stage): Promise<Outcome> => {
    const key =
      options.passCache && options.tree !== undefined
        ? stagePassKey(options.root, stage, options.tree, options.store.machine, options.across)
        : undefined
    if (key !== undefined && (await options.store.passed(key)))
      return { passed: true, text: `✓ ${stage.command} — passed on this tree before\n` }
    const outcome = await runStatic(options.root, stage)
    if (outcome.passed && key !== undefined) await options.store.recordPass(key)
    return outcome
  }

  const runClaimed = async (stage: Stage, plugin: RunnerPlugin): Promise<Outcome> => {
    const session = await sessionFor(plugin, stage)
    return plugin.run(stage, { root: options.root, env: session.env, related: options.related })
  }

  /**
   * One batch of unclaimed stages, read in chain order. Past the first failure the rest are
   * waited for, so none outlives the run, and none is reported.
   */
  const runUnclaimedBatch = async (batch: readonly Planned[], tally: Tally): Promise<boolean> => {
    const running = batch.map(({ stage }) => ({ stage, outcome: runUnclaimed(stage) }))
    let going = true
    for (const { stage, outcome } of running) {
      // oxlint-disable-next-line no-await-in-loop -- read in chain order, all already started
      const ended = await outcome
      if (tally.failed.length > 0) notRun(stage)
      else going = reported(stage, ended, options.keepGoing, tally)
      if (!going) break
    }
    await Promise.all(running.map(({ outcome }) => outcome))
    return going
  }

  const runBatch = async (batch: readonly Planned[], tally: Tally): Promise<boolean> => {
    const [first] = batch
    if (first?.plugin !== undefined) {
      const outcome = await runClaimed(first.stage, first.plugin)
      return reported(first.stage, outcome, options.keepGoing, tally)
    }
    if (tally.failed.length === 0) return runUnclaimedBatch(batch, tally)
    for (const { stage } of batch) notRun(stage)
    return true
  }

  const planned = stages.map((stage) => ({
    stage,
    plugin: options.plugins.find((p) => p.claims(stage)),
  }))
  const tally: Tally = { failed: [] }
  try {
    for (const batch of batchesOf(planned, options.parallel)) {
      // oxlint-disable-next-line no-await-in-loop -- batches run in order
      if (!(await runBatch(batch, tally))) return 1
    }
  } finally {
    const finished = await Promise.all([...sessions.values()].map((s) => s.finish()))
    if (options.explain && options.prints) say(explained(finished))
    if (options.top !== undefined) say(mostDependedOn(finished, options.top))
  }
  if (tally.failed.length === 0) return 0
  say(`\nFailed: ${tally.failed.map((command) => `\`${command}\``).join(", ")}\n`)
  return 1
}

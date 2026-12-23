// One run's worth of skipping, for the stages one label covers.
//
// A session reads what is already proven — the units proven on this tree under the label,
// and every unit whose print still holds — and hands the stages two files and, where it
// keeps prints, the recording hook:
//
// | Variable | What a stage does with it |
// |---|---|
// | `SKORE_UNITS_PROVEN` | reads it: the units already proven, one per line. Skip them |
// | `SKORE_UNITS_OUT` | appends to each file it names, one path a line: each unit as it passes, one per line, the whole line and its newline in one write |
// | `SKORE_UNITS_PRINTED` | may read it: the units of `SKORE_UNITS_PROVEN` only a print vouches for, to say how many |
// | `SKORE_RECORDING_*`, `NODE_OPTIONS` | the hook, loaded into every Node process the stage starts |
//
// **A unit is kept the moment it passes.** `SKORE_UNITS_OUT` names a file of units the store
// made for this session alone, under the tree's unit key, so a run that fails, times out or
// is killed keeps every unit it proved, and the next run on the same tree starts where it
// stopped. `finish` keeps the prints, which need the whole recording, and says what the
// stages proved.
//
// Orkestra's engine hands a check `ORKESTRA_UNITS_PROVEN` and `ORKESTRA_UNITS_OUT` for the
// same purpose. Where they are set, the units they name are proven too, and
// `SKORE_UNITS_OUT` names Orkestra's file as well, so a check that runs skore keeps
// Orkestra's records as each unit passes, as Orkestra's own runner does.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { type HookProfile, profilesEnv } from "./hook/profile.ts"
import { printKey, unitKey } from "./keys.ts"
import type { Across } from "./machine.ts"
import { HOOK } from "./paths.ts"
import type { Store } from "./store.ts"

export interface SessionOptions {
  /** The directory units are named from: the checkout's root. */
  readonly root: string
  /** What the units and prints are kept under; two runs with one label share them. */
  readonly label: string
  /** The checkout's tree, taken before anything runs; `undefined` outside git, which keeps no unit proofs. */
  readonly tree: string | undefined
  readonly across: Across
  /** Whether to read and keep unit proofs. */
  readonly units: boolean
  /** Whether to record, and read and keep prints. */
  readonly prints: boolean
  /** The tools a test may run, in a directory it made, and still be printed. */
  readonly sealed: readonly string[]
  readonly profiles: readonly HookProfile[]
  /** Whether to work out why each unit that runs had to, for `Finished`. */
  readonly explain?: boolean
  /** Whether to read, once the stages end, which files each printed unit depends on, for `Finished`. */
  readonly dependencies?: boolean
  /** The environment the run started in. */
  readonly env?: Readonly<Record<string, string | undefined>>
}

export interface Session {
  /** The units already proven: proven on this tree, or printed and still holding. */
  readonly proven: ReadonlySet<string>
  /** How many of `proven` only a print vouches for. */
  readonly printed: number
  /** The variables every stage of the session runs with, laid over the run's environment. */
  readonly env: Readonly<Record<string, string>>
  /** Keep a print of each unit the stages proved and recorded surely, and say what they proved. */
  readonly finish: () => Promise<Finished>
}

/** What a session's stages proved, and what `explain` and `dependencies` asked for. */
export interface Finished {
  readonly proved: readonly string[]
  /** Why each unit with prints held none as the run started: the input that changed. */
  readonly missed: ReadonlyMap<string, string>
  /** Why each unit proved got no print: what the hook could not account for. */
  readonly unprinted: ReadonlyMap<string, string>
  /**
   * Under `dependencies`, the checkout's files each unit with a print that holds now depends
   * on, whether the unit ran or was skipped; empty otherwise.
   */
  readonly dependencies: ReadonlyMap<string, ReadonlySet<string>>
}

const variable = (
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined => {
  const value = env[name]
  return value === undefined || value === "" ? undefined : value
}

const linesIn = (path: string | undefined): readonly string[] => {
  if (path === undefined) return []
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line !== "")
  } catch {
    return []
  }
}

/** Every line ended by its newline: the last one, unterminated, may be a write cut short. */
const completeLines = (text: string): readonly string[] =>
  text
    .split("\n")
    .slice(0, -1)
    .filter((line) => line !== "")

export const startSession = async (store: Store, options: SessionOptions): Promise<Session> => {
  const env = options.env ?? process.env
  const machine = store.machine
  const units =
    options.units && options.tree !== undefined
      ? unitKey({ tree: options.tree, label: options.label, machine, across: options.across })
      : undefined
  const prints = options.prints
    ? printKey({ label: options.label, machine, sealed: options.sealed })
    : undefined
  const onTree = units === undefined ? [] : await store.proven(units)
  const holding = prints === undefined ? [] : await store.printed(prints, options.root)
  const outer = linesIn(variable(env, "ORKESTRA_UNITS_PROVEN"))
  const proven = new Set([...onTree, ...outer, ...holding])
  const byPrint = holding.filter((u) => !onTree.includes(u) && !outer.includes(u))
  const missed =
    options.explain === true && prints !== undefined
      ? await store.misses(prints, options.root)
      : new Map<string, string>()

  const dir = mkdtempSync(join(tmpdir(), "skore-session-"))
  const provenFile = join(dir, "proven")
  const out = join(dir, "out")
  const printedFile = join(dir, "printed")
  const recording = join(dir, "recording")
  writeFileSync(provenFile, [...proven].map((u) => `${u}\n`).join(""))
  writeFileSync(out, "")
  writeFileSync(printedFile, byPrint.map((u) => `${u}\n`).join(""))
  const outs = [
    out,
    ...(units === undefined ? [] : [await store.unitsFile(units)]),
    ...[variable(env, "ORKESTRA_UNITS_OUT")].filter((path) => path !== undefined),
  ]
  const before = variable(env, "NODE_OPTIONS")
  const hook = `--import=${pathToFileURL(HOOK).href}`
  const recordingEnv: Record<string, string> =
    prints === undefined
      ? {}
      : {
          SKORE_RECORDING_DIR: recording,
          SKORE_RECORDING_SEALED: options.sealed.join(","),
          SKORE_RECORDING_PROFILES: profilesEnv(options.profiles),
          // After the project's own options, so its loaders load first.
          NODE_OPTIONS: before === undefined ? hook : `${before} ${hook}`,
        }

  const finish = async (): Promise<Finished> => {
    try {
      const proved = completeLines(readFileSync(out, "utf8"))
      const unprinted =
        prints === undefined
          ? new Map<string, string>()
          : await store.print(prints, options.root, recording, proved)
      // After `print`, so the prints this run made count.
      const dependencies =
        options.dependencies === true && prints !== undefined
          ? await store.dependencies(prints, options.root)
          : new Map<string, ReadonlySet<string>>()
      return { proved, missed, unprinted, dependencies }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  return {
    proven,
    printed: byPrint.length,
    env: {
      SKORE_UNITS_PROVEN: provenFile,
      SKORE_UNITS_OUT: outs.join("\n"),
      SKORE_UNITS_PRINTED: printedFile,
      ...recordingEnv,
    },
    finish,
  }
}

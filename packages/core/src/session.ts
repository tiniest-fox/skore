// One run's worth of skipping, for the stages one label covers.
//
// A session reads what is already proven — the units proven on this tree under the label,
// and every unit whose print still holds — and hands the stages two files and, where it
// keeps prints, the recording hook:
//
// | Variable | What a stage does with it |
// |---|---|
// | `ORKATEST_UNITS_PROVEN` | reads it: the units already proven, one per line. Skip them |
// | `ORKATEST_UNITS_OUT` | appends to it: each unit as it passes, one per line, the whole line and its newline in one write |
// | `ORKATEST_UNITS_PRINTED` | may read it: the units of `ORKATEST_UNITS_PROVEN` only a print vouches for, to say how many |
// | `ORKATEST_RECORDING_*`, `NODE_OPTIONS` | the hook, loaded into every Node process the stage starts |
//
// `finish` keeps what the stages proved however they ended: a run that fails or is killed
// keeps every unit it wrote, so the next run on the same tree starts where it stopped.
//
// Orkestra's engine hands a check `ORKESTRA_UNITS_PROVEN` and `ORKESTRA_UNITS_OUT` for the
// same purpose. Where they are set, the units they name are proven too, and every unit the
// stages prove is also written there, so a check that runs orkatest keeps Orkestra's records.

import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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
  /** Keep what the stages proved: unit proofs, and a print of each unit recorded surely. */
  readonly finish: () => Promise<Finished>
}

/** What a session's stages proved, and under `explain`, why each unit that ran had to. */
export interface Finished {
  readonly proved: readonly string[]
  /** Why each unit with prints held none as the run started: the input that changed. */
  readonly missed: ReadonlyMap<string, string>
  /** Why each unit proved got no print: what the hook could not account for. */
  readonly unprinted: ReadonlyMap<string, string>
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

  const dir = mkdtempSync(join(tmpdir(), "orkatest-session-"))
  const provenFile = join(dir, "proven")
  const out = join(dir, "out")
  const printedFile = join(dir, "printed")
  const recording = join(dir, "recording")
  writeFileSync(provenFile, [...proven].map((u) => `${u}\n`).join(""))
  writeFileSync(out, "")
  writeFileSync(printedFile, byPrint.map((u) => `${u}\n`).join(""))
  const before = variable(env, "NODE_OPTIONS")
  const hook = `--import=${pathToFileURL(HOOK).href}`
  const recordingEnv: Record<string, string> =
    prints === undefined
      ? {}
      : {
          ORKATEST_RECORDING_DIR: recording,
          ORKATEST_RECORDING_SEALED: options.sealed.join(","),
          ORKATEST_RECORDING_PROFILES: profilesEnv(options.profiles),
          // After the project's own options, so its loaders load first.
          NODE_OPTIONS: before === undefined ? hook : `${before} ${hook}`,
        }

  const finish = async (): Promise<Finished> => {
    try {
      const proved = completeLines(readFileSync(out, "utf8"))
      if (units !== undefined) await store.prove(units, proved)
      const unprinted =
        prints === undefined
          ? new Map<string, string>()
          : await store.print(prints, options.root, recording, proved)
      const outerOut = variable(env, "ORKESTRA_UNITS_OUT")
      if (outerOut !== undefined) for (const unit of proved) appendFileSync(outerOut, `${unit}\n`)
      return { proved, missed, unprinted }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  return {
    proven,
    printed: byPrint.length,
    env: {
      ORKATEST_UNITS_PROVEN: provenFile,
      ORKATEST_UNITS_OUT: out,
      ORKATEST_UNITS_PRINTED: printedFile,
      ...recordingEnv,
    },
    finish,
  }
}

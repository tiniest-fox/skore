// The two kinds of plugin a run is made of.
//
// - A **resolver** expands one command into stages: `pnpm test` into the parts of the
//   script it names, in the package it names. The first resolver that knows a command
//   resolves it; a command none knows is one stage, as written.
// - A **runner plugin** claims a stage it can run test file by test file — `vitest run` —
//   and runs it leaving out the files already proven, recording each file that passes.
//   A stage no plugin claims runs as written, and is skipped whole on a tree it passed on.

import type { HookProfile } from "./hook/profile.ts"

export type { HookProfile } from "./hook/profile.ts"

/** One thing a run does, in the order the command names it. */
export interface Stage {
  /** What the stage is called in the report: how a person runs it from the root. */
  readonly command: string
  /** The directory it runs in. */
  readonly dir: string
  /** The shell text it runs: a tool's own command line, once every script is resolved. */
  readonly text: string
  /** How a person reruns part of it: the command up to its script, for a test plugin to add a file to. */
  readonly script: string
}

/** What a resolver is handed with each command. */
export interface ResolveContext {
  /** The directory the run started in. */
  readonly root: string
  /** The directory this command runs from. */
  readonly dir: string
  /** Whether a runner plugin claims a stage, so a script resolves to its own text for it. */
  readonly claimed: (stage: Stage) => boolean
  /** A command through every resolver again: a part of a script this one resolved. */
  readonly again: (command: string, dir: string) => readonly Stage[]
}

export interface Resolver {
  readonly name: string
  /** The stages `command` resolves to; `undefined` where it is not one this knows. */
  readonly resolve: (command: string, context: ResolveContext) => readonly Stage[] | undefined
}

/** How a stage ended: whether it passed, and what is printed for it. */
export interface Outcome {
  readonly passed: boolean
  /** The pass line, or the failure's body. */
  readonly text: string
}

/** What `--related` hands a runner plugin: where to measure change from. */
export interface Related {
  /** The tree the run last passed on in this checkout, where git still holds it. */
  readonly since: string | undefined
  /** The commit the branch was cut from, where it is known. */
  readonly base: string | undefined
  /** A file of the project's selection tables, from the root. */
  readonly select: string | undefined
}

export interface RunContext {
  /** The directory the run started in, which every unit is named from. */
  readonly root: string
  /** The session's variables, laid over the run's environment. */
  readonly env: Readonly<Record<string, string>>
  readonly related: Related | undefined
}

export interface RunnerPlugin {
  readonly name: string
  /**
   * What the recording hook needs to know about this plugin's runner. A plugin whose runner
   * is not Node names none: the hook cannot load into it, so it keeps unit proofs only.
   */
  readonly profile?: HookProfile
  readonly claims: (stage: Stage) => boolean
  /**
   * What decides which test files a stage runs and how, as text: the default label its
   * units and prints are kept under. Two stages with one identity share their records, so
   * it leaves out only what cannot change a file's result — a reporter, a shard.
   */
  readonly identity: (stage: Stage) => string
  readonly run: (stage: Stage, context: RunContext) => Promise<Outcome>
}

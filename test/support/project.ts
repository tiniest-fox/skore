// A project of its own for a flow: a fresh directory whose `node_modules` links to this
// checkout's, so its vitest and happy-dom are the ones this repository runs, and the
// skore CLI run in it with a store of its own.

import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const REPO = fileURLToPath(new URL("../..", import.meta.url))
/**
 * The CLI the flows run: the source, or the published package's where
 * `SKORE_TEST_CLI` names it (`pnpm test:packed`).
 */
export const CLI = process.env["SKORE_TEST_CLI"] ?? join(REPO, "packages", "cli", "bin", "skore.js")

/**
 * `dir`'s `node_modules` as a real directory holding a link to each entry of this
 * checkout's. pnpm refuses a project whose `node_modules`, or its task state inside, is a
 * symlink, and refuses to write through a link to its own state.
 */
export const linkModules = (dir: string): void => {
  const from = join(REPO, "node_modules")
  const to = join(dir, "node_modules")
  mkdirSync(to)
  for (const entry of readdirSync(from).filter((e) => !e.startsWith(".pnpm-")))
    symlinkSync(join(from, entry), join(to, entry))
}

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null

/** `value` where `is` finds it the shape a file of ours writes, or a throw. */
export const known = <T>(value: unknown, is: (value: unknown) => value is T): T => {
  if (!is(value)) throw new Error(`${JSON.stringify(value)} is not what ${is.name} looks for`)
  return value
}

const git = (dir: string, ...args: readonly string[]): void => {
  const ran = spawnSync("git", args, { cwd: dir, encoding: "utf8" })
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`)
}

/** A project holding `files`, in a repository of its own with them committed where `repo` is set. */
export const project = (files: Readonly<Record<string, string>>, repo = false): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "skore-flow-")))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  linkModules(dir)
  if (repo) {
    writeFileSync(join(dir, ".gitignore"), "node_modules\n.store\nran\n")
    git(dir, "init", "-q")
    git(dir, "add", "-A")
    git(dir, "commit", "-qm", "fixture")
  }
  return dir
}

/**
 * This process's environment less every run's own variables. Under an outer run, this
 * suite is handed its own unit files and the hook; a fixture run that inherited them would
 * skip what the outer list names, and record into the outer run.
 */
export const ownEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        !name.startsWith("ORKESTRA_") && !name.startsWith("SKORE_") && name !== "NODE_OPTIONS",
    ),
  )

export interface Ran {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

/** The CLI run in `dir` with its store in `dir/.store`. */
export const skore = (
  dir: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): Ran => {
  const ran = spawnSync(process.execPath, [CLI, "--store", join(dir, ".store"), ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...ownEnv(), ...env },
  })
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr }
}

/** The lines of `file`, sorted, the empty ones left out. */
export const lines = (file: string): readonly string[] =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .toSorted()

/**
 * The CLI started in `dir` as `skore` runs it, in a process group of its own, so a case can
 * kill the run and every process it started at once, as a timeout does.
 */
export const startSkore = (
  dir: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): ChildProcess =>
  spawn(process.execPath, [CLI, "--store", join(dir, ".store"), ...args], {
    cwd: dir,
    env: { ...ownEnv(), ...env },
    stdio: "ignore",
    detached: true,
  })

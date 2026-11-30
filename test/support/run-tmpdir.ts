// One temp directory per vitest run: `TMPDIR` points into it before any worker starts, so
// every folder a test or a helper makes through `os.tmpdir()` goes with it when the run
// ends. No test removes its own, so a run stopped part way leaves nothing either.
//
// The run's folder is removed in three places, because no one of them always runs:
//
// - `teardown`, at the end of a run that finished;
// - an `exit` handler, on a signal or a crash, where vitest skips teardown;
// - the sweep at the start of every run, for a run that was killed outright.
//
// **The owner's process id is in the folder's name, never in a file.** When this suite runs
// under orkatest, the recording hook records every file the runner reads as an input of
// every test file, and a marker read back from a folder gone by the next run would fail
// every print. It records no listing, removal or `kill` in the runner, which is all the
// sweep does.

import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** A run's folder: `okt` and the owner's pid in base 36, beside a marker. */
const NAMED = /^okt([0-9a-z]+)$/
const MARKER = ".orkatest-run"

/**
 * The run's folder, for the processes it starts. A vitest a flow test starts inherits it
 * and works inside it rather than making one of its own there.
 */
const OWNED = "ORKATEST_RUN_TMPDIR"

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists and is not ours.
    return error instanceof Error && Reflect.get(error, "code") === "EPERM"
  }
}

/** Removes every run folder whose owner is gone; a live run's, in another checkout too, stays. */
const sweep = (root: string): void => {
  for (const name of readdirSync(root)) {
    const pid = NAMED.exec(name)?.[1]
    if (pid === undefined) continue
    const dir = join(root, name)
    if (!existsSync(join(dir, MARKER))) continue
    const owner = Number.parseInt(pid, 36)
    if (owner !== process.pid && alive(owner)) continue
    rmSync(dir, { recursive: true, force: true })
  }
}

const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

/** The run's folder, made, and `TMPDIR` pointed at it; returns what undoes both. */
export const setup = (): (() => void) => {
  const root = realpathSync(tmpdir())
  if (process.env[OWNED] === root) return () => undefined
  const before = { tmp: process.env["TMPDIR"], owned: process.env[OWNED] }
  sweep(root)
  const dir = join(root, `okt${process.pid.toString(36)}`)
  mkdirSync(dir)
  writeFileSync(join(dir, MARKER), "")
  const remove = (): void => rmSync(dir, { recursive: true, force: true })
  process.on("exit", remove)
  process.env["TMPDIR"] = dir
  process.env[OWNED] = dir
  return () => {
    restore("TMPDIR", before.tmp)
    restore(OWNED, before.owned)
    process.off("exit", remove)
    remove()
  }
}

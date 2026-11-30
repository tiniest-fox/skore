// The vitest runner plugin: it claims a stage whose text is vitest's own command, and runs
// it in a process of its own, `vitest-stage.ts`, with the session's environment — the unit
// files, and where the run records, the hook.

import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { HookProfile, Outcome, RunnerPlugin, Stage } from "@orkatest/core/plugin"

const STAGE = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".mjs") ? "./vitest-stage.mjs" : "./vitest-stage.ts",
    import.meta.url,
  ),
)

/** Whether a stage's text is vitest's own command. */
export const isVitest = (text: string): boolean => /^vitest(\s|$)/.test(text)

/**
 * vitest's runner as the hook knows it: its command line or this plugin's stage process,
 * which runs vitest through its Node API; a process its pool runs test files in; and the
 * source its runner reads only to compile and hand a worker.
 */
export const profile: HookProfile = {
  runner: String.raw`[\\/](vitest\.mjs|vitest-stage\.(ts|mjs))$`,
  worker: String.raw`[\\/]vitest[\\/]dist[\\/]workers[\\/]`,
  compiled: String.raw`\.(?:[cm]?[jt]sx?|vue|svelte|css|scss|sass|less)$`,
  inlineSourceMaps: true,
}

const outcomeOf = (text: string, code: number | null): Outcome => {
  try {
    const value: unknown = JSON.parse(text)
    const passed: unknown =
      typeof value === "object" && value !== null ? Reflect.get(value, "passed") : undefined
    const said: unknown =
      typeof value === "object" && value !== null ? Reflect.get(value, "text") : undefined
    if (typeof passed === "boolean" && typeof said === "string") return { passed, text: said }
  } catch {
    // It ended before it could say how: below.
  }
  return {
    passed: false,
    text: `The vitest stage exited ${code === null ? "on a signal" : String(code)} without a result.\n`,
  }
}

const run = (stage: Stage, context: Parameters<RunnerPlugin["run"]>[1]): Promise<Outcome> =>
  new Promise((done) => {
    const dir = mkdtempSync(join(tmpdir(), "orkatest-stage-"))
    const result = join(dir, "result.json")
    const child = spawn(process.execPath, [STAGE], {
      cwd: context.root,
      env: {
        ...process.env,
        ...context.env,
        ORKATEST_STAGE: JSON.stringify({ stage, related: context.related }),
        ORKATEST_STAGE_RESULT: result,
      },
      stdio: ["ignore", "inherit", "inherit"],
    })
    const finish = (outcome: Outcome): void => {
      rmSync(dir, { recursive: true, force: true })
      done(outcome)
    }
    child.on("error", (error) => finish({ passed: false, text: `${error.message}\n` }))
    child.on("close", (code) => {
      let text = ""
      try {
        text = readFileSync(result, "utf8")
      } catch {
        // No result: `outcomeOf` says so.
      }
      finish(outcomeOf(text, code))
    })
  })

/** Options that change how a run reports or splits its files, never a file's result. */
const NOT_IDENTITY =
  /^--(?:reporter|outputFile|shard|silent|color|no-color|hideSkippedTests)(?:[.=]|$)/

/** Of those, the ones whose value is the next word when written without `=`. */
const VALUED = /^--(?:reporter|outputFile|shard)$/

/**
 * The stage's vitest command less its reporters and its shard, so a run that only reports
 * differently or runs another shard keeps its records with the rest. Everything else stays
 * — a config, a project, an environment, a test-name filter, a file filter — so a file is
 * proven only by a run that ran it the same way.
 */
export const identityOf = (text: string): string => {
  const words = text.split(/\s+/).filter((w) => w !== "")
  const kept: string[] = []
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? ""
    if (!NOT_IDENTITY.test(word)) kept.push(word)
    else if (VALUED.test(word)) at += 1
  }
  return kept.join(" ")
}

export const vitestPlugin: RunnerPlugin = {
  name: "vitest",
  profile,
  claims: (stage) => isVitest(stage.text),
  identity: (stage) => identityOf(stage.text),
  run,
}

// The rspec runner plugin: it claims a stage whose text is `rspec` or `bundle exec rspec`,
// and runs it as written, in `sh`, with `rspec-units.rb` added to `SPEC_OPTS` as
// `--require`. That file, inside the project's RSpec, leaves out the files already proven
// and records each file as it passes.
//
// It keeps **unit proofs only**. The recording hook is a Node module, and RSpec runs in
// Ruby, so the plugin names no hook profile, and it hands the stage only the session's unit
// files: none of the hook's variables, and the run's own `NODE_OPTIONS`.
//
// What reaches stdout and stderr is held back: a pass is one line,
// `✓ <command> — spec files: N ran, M already proven`, and a failure is what RSpec printed,
// trimmed and cut in the middle.

import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { cutMiddle, trimmedOutput } from "@skore/core/output"
import type { Outcome, RunContext, RunnerPlugin, Stage } from "@skore/core/plugin"

/** The file RSpec requires: beside this module from source, and beside the bundle in `dist/`. */
const REQUIRE = fileURLToPath(new URL("./rspec-units.rb", import.meta.url))

/** Whether a stage's text is RSpec's own command, run directly or through Bundler. */
export const isRSpec = (text: string): boolean => /^(?:bundle\s+exec\s+)?rspec(?:\s|$)/.test(text)

/**
 * Whether the stage bisects: `--bisect` reruns subsets of the suite in processes of its
 * own, and a file whose subset passed is not a file that passed.
 */
const bisects = (text: string): boolean => /\s--bisect(?:[=\s]|$)/.test(text)

/**
 * Options that change only how RSpec reports, never a file's result, written as one word:
 * `--format=d`, `-fd`, `-o=out.txt`, `--color`.
 */
const NOT_IDENTITY = /^(?:--(?:format|out)=|-[fo].|--(?:no-)?colou?r$|--force-colou?r$)/

/** Of those, the ones whose value is the next word. */
const VALUED = /^(?:--format|--out|-f|-o)$/

/**
 * The stage's command less its formatters, their outputs and its color, so a run that only
 * reports differently keeps its records with the rest. Everything else stays — a seed, an
 * order, a tag, a file or a line — so a file is proven only by a run that ran it the same way.
 */
export const identityOf = (text: string): string => {
  const words = text.split(/\s+/).filter((w) => w !== "")
  const kept: string[] = []
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? ""
    if (VALUED.test(word)) at += 1
    else if (!NOT_IDENTITY.test(word)) kept.push(word)
  }
  return kept.join(" ")
}

const quoted = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`

/** The session's unit files, and nothing of the hook's. */
const UNIT_VARIABLES = ["SKORE_UNITS_PROVEN", "SKORE_UNITS_OUT"] as const

/** The environment the stage runs in: the run's own, the unit files, and the Ruby side's. */
export const stageEnv = (
  base: Readonly<Record<string, string | undefined>>,
  context: RunContext,
  counts: string,
): Record<string, string | undefined> => {
  const units = Object.fromEntries(UNIT_VARIABLES.map((name) => [name, context.env[name]]))
  const before = base["SPEC_OPTS"]
  const require = `--require ${quoted(REQUIRE)}`
  return {
    ...base,
    ...units,
    SKORE_RSPEC_ROOT: context.root,
    SKORE_RSPEC_COUNTS: counts,
    // After the project's own options, so its requires load first.
    SPEC_OPTS: before === undefined || before === "" ? require : `${before} ${require}`,
  }
}

/** How many files ran, and how many were already proven, as the Ruby side wrote them. */
const countsIn = (path: string): string | undefined => {
  try {
    const [ran, proven] = readFileSync(path, "utf8").trim().split(" ")
    return ran === undefined || proven === undefined
      ? undefined
      : `spec files: ${ran} ran, ${proven} already proven`
  } catch {
    return undefined
  }
}

/** RSpec's timing line, which would make two reports of one failure differ. */
const TIMING = /^Finished in .* seconds/

const failure = (stage: Stage, output: string, code: number | null): string => {
  const lines = trimmedOutput(output).filter((line) => !TIMING.test(line))
  return lines.length === 0
    ? `It exited ${code ?? "on a signal"} and printed nothing skore could show you.\n`
    : `${cutMiddle(lines, stage.command).join("\n")}\n`
}

const run = (stage: Stage, context: RunContext): Promise<Outcome> =>
  new Promise((done) => {
    process.stdout.write(`→ ${stage.command}\n`)
    const dir = mkdtempSync(join(tmpdir(), "skore-rspec-"))
    const counts = join(dir, "counts")
    const chunks: Buffer[] = []
    const child = spawn("sh", ["-c", stage.text], {
      cwd: stage.dir,
      env: stageEnv(process.env, context, counts),
      stdio: ["ignore", "pipe", "pipe"],
    })
    const keep = (chunk: Buffer): void => {
      chunks.push(chunk)
    }
    child.stdout.on("data", keep)
    child.stderr.on("data", keep)
    const finish = (outcome: Outcome): void => {
      rmSync(dir, { recursive: true, force: true })
      done(outcome)
    }
    child.on("error", (error) => finish({ passed: false, text: `${error.message}\n` }))
    child.on("close", (code) => {
      const said = countsIn(counts)
      if (code === 0) {
        finish({
          passed: true,
          text: `✓ ${stage.command}${said === undefined ? "" : ` — ${said}`}\n`,
        })
        return
      }
      const body = failure(stage, Buffer.concat(chunks).toString("utf8"), code)
      finish({ passed: false, text: said === undefined ? body : `${said}\n\n${body}` })
    })
  })

export const rspecPlugin: RunnerPlugin = {
  name: "rspec",
  claims: (stage) => isRSpec(stage.text) && !bisects(stage.text),
  identity: (stage) => identityOf(stage.text),
  run,
}

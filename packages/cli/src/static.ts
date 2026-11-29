// A stage no runner plugin claims: run as written in its directory, with the package's and
// the root's `node_modules/.bin` on `PATH`. It prints `✓ <command>` when it passes, and
// nothing else of what it said. A failing one prints its own output, less pnpm's preamble
// and lifecycle lines and every duration, with the middle cut past a cap: tools disagree on
// where the verdict is — tsc names the first error first, a build its cause last — so both
// ends are kept.

import { spawn } from "node:child_process"
import { delimiter, join } from "node:path"
import { cutMiddle, trimmedOutput } from "@orkatest/core/output"
import type { Outcome, Stage } from "@orkatest/core/plugin"

const PATH_NAME = "PATH"

/** One static stage, its output kept only to report a failure. */
export const runStatic = (root: string, stage: Stage): Promise<Outcome> =>
  new Promise((done) => {
    const chunks: Buffer[] = []
    const path = [
      join(stage.dir, "node_modules", ".bin"),
      join(root, "node_modules", ".bin"),
      process.env[PATH_NAME] ?? "",
    ].join(delimiter)
    const child = spawn("sh", ["-c", stage.text], {
      cwd: stage.dir,
      env: { ...process.env, [PATH_NAME]: path },
      stdio: ["ignore", "pipe", "pipe"],
    })
    const keep = (chunk: Buffer): void => {
      chunks.push(chunk)
    }
    child.stdout.on("data", keep)
    child.stderr.on("data", keep)
    child.on("error", (error) => done({ passed: false, text: `${error.message}\n` }))
    child.on("close", (code) => {
      if (code === 0) {
        done({ passed: true, text: `✓ ${stage.command}\n` })
        return
      }
      const lines = trimmedOutput(Buffer.concat(chunks).toString("utf8"))
      done({
        passed: false,
        text:
          lines.length === 0
            ? `It exited ${code ?? "on a signal"} and printed nothing orkatest could show you.\n`
            : `${cutMiddle(lines, stage.command).join("\n")}\n`,
      })
    })
  })

// Runs the flow tests against the package as npm would install it: `dist/` packed, the
// tarball installed into a project of its own, and the `skore` command npm linked for it
// handed to the flows through `SKORE_TEST_CLI`, and its Stryker plugin through
// `SKORE_TEST_STRYKER`. Run `pnpm build` first. Before the flows, the project imports the
// plugin as a Stryker config names it, `@tiniestfox/skore/stryker.mjs`.
//
// Of the Stryker flows it runs two, which load the packed plugin into Stryker, reuse, and rerun
// after an edit: `pnpm verify` has just run them all from source. `--full` runs them all here.
//
// Installed under `node_modules` is where Node refuses to strip types, so a bundle that
// still reached for a `.ts` file fails here and nowhere else.

import { spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..")

const must = (command: string, args: readonly string[], cwd: string): string => {
  const ran = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  })
  if (ran.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${String(ran.status)}`)
  return ran.stdout
}

const dir = realpathSync(mkdtempSync(join(tmpdir(), "skore-packed-")))
try {
  const packed: unknown = JSON.parse(
    must("npm", ["pack", "--json", "--pack-destination", dir], join(HERE, "dist")),
  )
  const file: unknown = Array.isArray(packed) ? Reflect.get(packed[0] ?? {}, "filename") : undefined
  if (typeof file !== "string") throw new Error("npm pack named no tarball")
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ private: true })}\n`)
  must("npm", ["install", "--no-audit", "--no-fund", "--omit=peer", join(dir, file)], dir)
  const names = must(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      'const m = await import("@tiniestfox/skore/stryker.mjs"); console.log(m.strykerPlugins.map((p) => `${p.kind} ${p.name}`).join(", "))',
    ],
    dir,
  )
  if (names.trim() !== "TestRunner skore, Reporter skore")
    throw new Error(`@tiniestfox/skore/stryker.mjs declares ${names.trim() || "no plugins"}`)
  const flows = ["--project", "flows", "--project", "stryker"]
  const ran = spawnSync("pnpm", ["exec", "vitest", "run", ...flows], {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      SKORE_TEST_CLI: join(dir, "node_modules", ".bin", "skore"),
      SKORE_TEST_STRYKER: join(dir, "node_modules", "@tiniestfox", "skore", "stryker.mjs"),
      SKORE_TEST_STRYKER_FEW: process.argv.includes("--full") ? "" : "1",
    },
  })
  process.exitCode = ran.status ?? 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}

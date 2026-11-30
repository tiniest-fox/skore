// Builds the published package into `dist/`: the package as npm receives it, published
// from that directory alone, so neither the source nor the workspace's own dependencies
// reach it.
//
// Four bundles, one per file a run starts or loads into another process, each with every
// module of ours and `yaml` inside it:
//
// - `orkatest.mjs`, the CLI;
// - `recording-hook.mjs`, which `NODE_OPTIONS=--import` loads into the project's processes;
// - `vitest-stage.mjs`, the process that runs the project's vitest through its Node API;
// - `setup.mjs`, the setup file vitest loads into each worker.
//
// vitest and esbuild stay out: both are the project's own, found from its root at run time.

import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..")
const OUT = join(HERE, "dist")

const ENTRIES = {
  orkatest: join(HERE, "src", "main.ts"),
  "recording-hook": join(ROOT, "packages", "core", "src", "hook", "recording-hook.ts"),
  "vitest-stage": join(ROOT, "packages", "vitest", "src", "vitest-stage.ts"),
  setup: join(ROOT, "packages", "vitest", "src", "setup.ts"),
}

const source: unknown = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8"))
const field = (name: string): unknown =>
  typeof source === "object" && source !== null ? Reflect.get(source, name) : undefined

const MANIFEST = {
  name: "orkatest",
  version: field("version"),
  description: field("description"),
  license: "MIT",
  repository: { type: "git", url: "git+https://github.com/tiniest-fox/orkatest.git" },
  homepage: "https://github.com/tiniest-fox/orkatest#readme",
  keywords: ["vitest", "test", "cache", "skip", "ci"],
  type: "module",
  bin: { orkatest: "orkatest.mjs" },
  files: ["*.mjs"],
  engines: field("engines"),
  // The vitest plugin runs the project's own vitest; a project without one still runs
  // its other stages.
  peerDependencies: { vitest: "^4.0.0 || ^5.0.0" },
  peerDependenciesMeta: { vitest: { optional: true } },
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

await build({
  entryPoints: ENTRIES,
  outdir: OUT,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: ["vitest", "vitest/*", "esbuild"],
  // `yaml` is bundled from its CommonJS build, which `require`s Node's built-ins.
  banner: {
    js: 'import { createRequire as __orkatestRequire } from "node:module"; const require = __orkatestRequire(import.meta.url);',
  },
  logLevel: "warning",
})

const cli = join(OUT, "orkatest.mjs")
writeFileSync(cli, `#!/usr/bin/env node\n${readFileSync(cli, "utf8")}`)
chmodSync(cli, 0o755)
writeFileSync(join(OUT, "package.json"), `${JSON.stringify(MANIFEST, undefined, 2)}\n`)
copyFileSync(join(ROOT, "README.md"), join(OUT, "README.md"))
copyFileSync(join(ROOT, "LICENSE"), join(OUT, "LICENSE"))

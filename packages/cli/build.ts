// Builds the published package into `dist/`: the package as npm receives it, published
// from that directory alone, so neither the source nor the workspace's own dependencies
// reach it.
//
// Five bundles, one per file a run starts or loads into another process, each with every
// module of ours and `yaml` inside it:
//
// - `skore.mjs`, the CLI;
// - `recording-hook.mjs`, which `NODE_OPTIONS=--import` loads into the project's processes;
// - `vitest-stage.mjs`, the process that runs the project's vitest through its Node API;
// - `setup.mjs`, the setup file vitest loads into each worker;
// - `stryker.mjs`, the Stryker plugins, which the project's Stryker loads by that path.
//   `@stryker-mutator/api` is inside it, since the plugin is loaded from wherever the
//   package is installed, where Stryker's own packages may not be found; it holds only
//   names and constants, which Stryker compares by value.
//
// And one file copied as it is: `rspec-units.rb`, which the rspec plugin has the project's
// RSpec require. The plugin finds it beside the bundle, by the same name as in its source.
// `README.md`, `CHANGELOG.md` and `LICENSE` are copied from the repository's root.
//
// vitest, esbuild and `@stryker-mutator/vitest-runner` stay out: each is the project's own,
// found from its root at run time.

import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..")
const OUT = join(HERE, "dist")

const ENTRIES = {
  skore: join(HERE, "src", "main.ts"),
  "recording-hook": join(ROOT, "packages", "core", "src", "hook", "recording-hook.ts"),
  "vitest-stage": join(ROOT, "packages", "vitest", "src", "vitest-stage.ts"),
  setup: join(ROOT, "packages", "vitest", "src", "setup.ts"),
  stryker: join(ROOT, "packages", "stryker", "src", "plugin.ts"),
}

const source: unknown = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8"))
const field = (name: string): unknown =>
  typeof source === "object" && source !== null ? Reflect.get(source, name) : undefined

const MANIFEST = {
  // Scoped: npm refuses `skore` alone as too close to `store`. The command is still `skore`.
  name: "@tiniestfox/skore",
  version: field("version"),
  description: field("description"),
  license: "MIT",
  repository: { type: "git", url: "git+https://github.com/tiniest-fox/skore.git" },
  homepage: "https://skore.tiniestfox.com",
  keywords: ["vitest", "rspec", "stryker", "test", "cache", "skip", "ci"],
  type: "module",
  bin: { skore: "skore.mjs" },
  // npm adds README.md and LICENSE by itself, but not the changelog.
  files: ["*.mjs", "*.rb", "CHANGELOG.md"],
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
    js: 'import { createRequire as __skoreRequire } from "node:module"; const require = __skoreRequire(import.meta.url);',
  },
  logLevel: "warning",
})

const cli = join(OUT, "skore.mjs")
writeFileSync(cli, `#!/usr/bin/env node\n${readFileSync(cli, "utf8")}`)
chmodSync(cli, 0o755)
writeFileSync(join(OUT, "package.json"), `${JSON.stringify(MANIFEST, undefined, 2)}\n`)
copyFileSync(join(ROOT, "packages", "rspec", "src", "rspec-units.rb"), join(OUT, "rspec-units.rb"))
copyFileSync(join(ROOT, "README.md"), join(OUT, "README.md"))
copyFileSync(join(ROOT, "CHANGELOG.md"), join(OUT, "CHANGELOG.md"))
copyFileSync(join(ROOT, "LICENSE"), join(OUT, "LICENSE"))

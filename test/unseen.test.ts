// A test whose child process runs code where the recording hook cannot see what it reads: a
// test runner, a `--require` or `--loader` file, `module.register` hooks, a worker thread.
// The project's own keeps no print, and an installed package's keeps one on the lockfile.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { project, skore } from "./support/project.ts"

/** Reads `data.txt`, named by `DATA`, and ends its process where the file does not say `good`. */
const READ = `if (readFileSync(process.env.DATA, "utf8") !== "good\\n") process.kill(process.pid)\n`

/** What the children below run: each reads `data.txt` where the recording hook does not see it. */
const CHILDREN: Record<string, string> = {
  "package.json": `{ "type": "module" }\n`,
  "package-lock.json": "{}\n",
  "README.md": "# fixture\n",
  "data.txt": "good\n",
  "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
  "main.js": "",
  "read.cjs": `const { readFileSync } = require("node:fs")\n${READ}`,
  "read.js": `import { readFileSync } from "node:fs"\n${READ}`,
  "register.js": `import { register } from "node:module"\nregister("./read.js", import.meta.url)\n`,
  "hooks.js": "export const load = (url, context, next) => next(url, context)\n",
  "worker.js": `import { Worker } from "node:worker_threads"\nnew Worker(new URL("./read.js", import.meta.url))\n`,
  "inner.js": `import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
test("inner", () => expect(readFileSync(process.env.DATA, "utf8")).toBe("good\\n"))
`,
  "inner.config.js": `export default { test: { include: ["inner.js"] } }\n`,
  "start.js": `import { startVitest } from "vitest/node"
const options = { config: false, include: ["inner.js"], pool: process.argv[2], watch: false }
await (await startVitest("test", [], options)).close()
`,
}

/** A test file that passes where `node` with `args`, and `options` before the hook's own, does. */
const starting = (
  args: readonly string[],
  options = "",
): string => `import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { expect, test } from "vitest"
test("starts a child", () => {
  const env = { ...process.env, DATA: resolve("data.txt") }
  env.NODE_OPTIONS = \`${options} \${env.NODE_OPTIONS}\`
  const ran = spawnSync(process.execPath, ${JSON.stringify(args)}, { env, encoding: "utf8" })
  expect(ran.status, ran.stderr).toBe(0)
}, 30_000)
`

const childProject = (tests: Readonly<Record<string, string>>): string =>
  project(
    {
      ...CHILDREN,
      ...Object.fromEntries(
        Object.entries(tests).map(([name, text]) => [`${name}.test.js`, text] as const),
      ),
    },
    true,
  )

const explained = (dir: string) =>
  skore(dir, ["--no-units", "--explain", "--keep-going", "--", "vitest", "run"])

/** Each test file the `--explain` report names, by name, with what it says of its print. */
const reasons = (out: string): Record<string, string> =>
  Object.fromEntries(
    [...out.matchAll(/^ {2}(\S+)\.test\.js — it had no print; (.*)$/gm)].map(
      ([, name = "", why = ""]) => [name, why.replace(/runner \S+\/vitest\/\S+(?=,)/, "runner …")],
    ),
  )

const blind = (what: string): string => `no print kept: ${what}, whose reads the hook cannot see`

describe("skore, a test whose child reads where the hook cannot see", () => {
  it("keeps no print, says why, and runs the test again when what the child read changes", () => {
    const vitest = ["node_modules/vitest/vitest.mjs", "run", "-c", "inner.config.js"]
    const dir = childProject({
      "vitest-forks": starting(["start.js", "forks"]),
      "vitest-threads": starting(["start.js", "threads"]),
      "vitest-run-forks": starting([...vitest, "--pool=forks"]),
      "vitest-run-threads": starting([...vitest, "--pool=threads"]),
      require: starting(["--require", "./read.cjs", "main.js"]),
      "require-options": starting(["main.js"], "-r ./read.cjs"),
      import: starting(["main.js"], "--import=./read.js"),
      loader: starting(["--experimental-loader", "./read.js", "main.js"]),
      register: starting(["register.js"]),
      worker: starting(["worker.js"]),
      own: `import { register } from "node:module"
import { test } from "vitest"
test("registers", () => register("./hooks.js", import.meta.url))
`,
    })
    const first = explained(dir)
    expect(first.status).toBe(0)
    const why = reasons(first.stdout)
    expect(why).toEqual({
      "vitest-forks": blind("a child ran the test runner …"),
      "vitest-threads": "no print kept: a child started a worker thread",
      "vitest-run-forks": blind("a child ran the test runner …"),
      "vitest-run-threads": blind("a child ran the test runner …"),
      require: blind("a child loaded `./read.cjs` with `--require`"),
      "require-options": blind("a child loaded `./read.cjs` with `--require`"),
      import: blind("a child loaded `./read.js` with `--import`"),
      loader: blind("a child loaded `./read.js` with `--experimental-loader`"),
      register: blind("a child called `module.register` with `./read.js`"),
      worker: "no print kept: a child started a worker thread",
      own: blind("called `module.register` with `./hooks.js`"),
    })

    writeFileSync(join(dir, "data.txt"), "bad\n")
    const second = explained(dir)
    expect(second.status).toBe(1)
    expect(second.stdout).toContain("test files: 11 ran, 0 already proven")
    const failed = new Set(
      [...second.stdout.matchAll(/^FAIL (\S+)\.test\.js/gm)].map(([, name]) => name),
    )
    // Its hooks read nothing.
    expect(Object.keys(why).filter((name) => !failed.has(name))).toEqual(["own"])
  })

  it("keeps a print, on the lockfile, where an installed package is what the hook cannot see", () => {
    const installed = {
      require: starting(["--require", "dep/preload", "main.js"]),
      import: starting(["main.js"], "--import dep"),
      loader: starting(["--loader", "dep/hooks", "main.js"]),
      register: starting(["register-dep.js"]),
      // On the command line, an `--import` runs after the hook, which sees what it reads.
      late: starting(["--import", "./read.js", "main.js"]),
    }
    const dir = childProject(installed)
    writeFileSync(
      join(dir, "register-dep.js"),
      `import { register } from "node:module"\nregister("dep/hooks", import.meta.url)\n`,
    )
    const dep = join(dir, "node_modules", "dep")
    mkdirSync(dep)
    const exports = {
      ".": { import: "./index.js" },
      "./hooks": "./hooks.js",
      "./preload": "./p.cjs",
    }
    writeFileSync(
      join(dep, "package.json"),
      JSON.stringify({ name: "dep", type: "module", exports }),
    )
    // As `tsx` does, it registers hooks of its own.
    writeFileSync(
      join(dep, "index.js"),
      `import { register } from "node:module"\nregister("./hooks.js?own", import.meta.url)\n`,
    )
    writeFileSync(
      join(dep, "hooks.js"),
      "export const load = (url, context, next) => next(url, context)\n",
    )
    writeFileSync(join(dep, "p.cjs"), "")

    const first = explained(dir)
    expect(reasons(first.stdout)).toEqual(
      Object.fromEntries(Object.keys(installed).map((name) => [name, "a print is kept"])),
    )
    writeFileSync(join(dir, "README.md"), "# fixture\none unrelated line\n")
    expect(explained(dir).stdout).toContain("test files: 0 ran, 5 already proven (5 by print)")
    writeFileSync(join(dir, "package-lock.json"), "{ }\n")
    expect(explained(dir).stdout).toContain("test files: 4 ran, 1 already proven (1 by print)")
  })
})

// What a run skips, on a project in a repository of its own: a test file proven on this
// tree, a test file whose print still holds on another tree, and an unclaimed stage that
// passed on this tree. Each case edits the project between runs and reads the counts the
// pass line gives.

import { spawnSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { skore, project } from "./support/project.ts"

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify({
    type: "module",
    scripts: { test: "vitest run", lint: "echo linted", verify: "pnpm lint && pnpm test" },
  })}\n`,
  "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
  "a.js":
    "export const a = () => 1\n\nexport function unused() {\n  return 2\n}\n\nexport const twice = (x) => x * 2\n",
  "b.js": "export const b = () => 2\n",
  "data.json": `{ "c": 3 }\n`,
  "a.test.js": `import { expect, test } from "vitest"
import { a } from "./a.js"
test("a", () => expect(a()).toBe(1))
`,
  "b.test.js": `import { expect, test } from "vitest"
import { b } from "./b.js"
test("b", () => expect(b()).toBe(2))
`,
  "c.test.js": `import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
test("c", () => expect(JSON.parse(readFileSync("data.json", "utf8")).c).toBe(3))
`,
}

/** The pass line's counts, or the whole output where there is none. */
const counts = (out: string): string =>
  /^✓ .* — test files: (\d+ ran, \d+ already proven(?: \(\d+ by print\))?)$/m.exec(out)?.[1] ?? out

const edit = (dir: string, file: string, from: string, to: string): void => {
  const path = join(dir, file)
  writeFileSync(path, readFileSync(path, "utf8").replace(from, to))
}

describe("skore, skipping test files", () => {
  it("skips every file on the tree it passed on, then each file whose print holds", () => {
    const dir = project(FILES, true)
    const run = (...args: readonly string[]) => skore(dir, [...args, "--", "vitest", "run"])

    expect(counts(run().stdout)).toBe("3 ran, 0 already proven")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven")

    // A file only `b.test.js` imports: the others skip on their prints.
    edit(dir, "b.js", "() => 2", "() => 1 + 1")
    expect(counts(run().stdout)).toBe("1 ran, 2 already proven (2 by print)")

    // An edit inside a function no test called leaves every print holding.
    edit(dir, "a.js", "return 2", "return 3")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven (3 by print)")

    // So does an edit to the last token of an arrow's expression body no test called.
    edit(dir, "a.js", "x * 2", "x * 4")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven (3 by print)")

    // A file a test reads off disk is an input whole.
    edit(dir, "data.json", "3", "3 ")
    expect(counts(run().stdout)).toBe("1 ran, 2 already proven (2 by print)")
  })

  it("holds a print whatever Vitest's own token file says, and reads any other file of that name", () => {
    const token = ".vitest-secret-token"
    const dir = project(
      {
        ...FILES,
        "vitest.config.js": `import { readFileSync } from "node:fs"
readFileSync("vitest/${token}", "utf8")
export default { test: { include: ["*.test.js"] } }
`,
        [`vitest/${token}`]: "the project's own\n",
      },
      true,
    )
    // Where vitest keeps the token on Linux: one random value for each machine.
    const data = realpathSync(mkdtempSync(join(tmpdir(), "skore-data-")))
    const kept = join(data, "vitest", token)
    const run = () =>
      counts(skore(dir, ["--no-units", "--", "vitest", "run"], { XDG_DATA_HOME: data }).stdout)
    mkdirSync(join(data, "vitest"))
    writeFileSync(kept, "one machine\n")
    expect(run()).toBe("3 ran, 0 already proven")

    writeFileSync(kept, "another machine\n")
    expect(run()).toBe("0 ran, 3 already proven (3 by print)")
    rmSync(kept)
    expect(run()).toBe("0 ran, 3 already proven (3 by print)")

    edit(dir, "data.json", "3", "3 ")
    expect(run()).toBe("1 ran, 2 already proven (2 by print)")
    edit(dir, `vitest/${token}`, "own", "own, edited")
    expect(run()).toBe("3 ran, 0 already proven")
  })

  it("uses no print that leans on an assumption where CI is set", () => {
    const dir = project(FILES, true)
    const run = (env: Record<string, string> = {}) =>
      skore(dir, ["--no-units", "--", "vitest", "run"], env)
    expect(counts(run().stdout)).toBe("3 ran, 0 already proven")
    // vitest is installed by pnpm, so every print stands its files on the lockfile.
    const key = readdirSync(join(dir, ".store", "prints")).find((n) => n !== "texts") ?? ""
    const prints = readdirSync(join(dir, ".store", "prints", key)).map((name) =>
      readFileSync(join(dir, ".store", "prints", key, name), "utf8"),
    )
    expect(prints.every((p) => p.includes('"assumes":["lockfile"]'))).toBe(true)
    expect(counts(run({ CI: "true" }).stdout)).toBe("3 ran, 0 already proven")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven (3 by print)")
  })
})

describe("skore, keeping each configuration's records apart", () => {
  it("proves a file only for the configuration it ran under, unless a label joins them", () => {
    const dir = project(
      { ...FILES, "other.config.js": `export default { test: { include: ["a.test.js"] } }\n` },
      true,
    )
    const run = (...words: readonly string[]) =>
      counts(skore(dir, ["--no-prints", "--", "vitest", "run", ...words]).stdout)
    expect(run()).toBe("3 ran, 0 already proven")
    expect(run("-c", "other.config.js")).toBe("1 ran, 0 already proven")
    // A reporter changes how a run reports, never what a file does.
    expect(run("--reporter", "dot")).toBe("0 ran, 3 already proven")
    const labelled = (...words: readonly string[]) =>
      counts(skore(dir, ["--no-prints", "--label", "all", "--", "vitest", "run", ...words]).stdout)
    expect(labelled()).toBe("3 ran, 0 already proven")
    expect(labelled("-c", "other.config.js")).toBe("0 ran, 1 already proven")
  })
})

describe("skore --explain", () => {
  it("says why each test file ran, and why one keeps no print", () => {
    const dir = project(
      {
        ...FILES,
        "d.test.js": `import { writeFileSync } from "node:fs"
import { test } from "vitest"
test("d", () => writeFileSync("out.txt", "x"))
`,
      },
      true,
    )
    const run = () => skore(dir, ["--no-units", "--explain", "--", "vitest", "run"]).stdout
    expect(run()).toContain(
      [
        "Why each test file ran:",
        "  a.test.js — it had no print; a print is kept",
        "  b.test.js — it had no print; a print is kept",
        "  c.test.js — it had no print; a print is kept",
        `  d.test.js — it had no print; no print kept: called \`writeFileSync\` on ${join(dir, "out.txt")}`,
        "",
      ].join("\n"),
    )
    edit(dir, "b.js", "() => 2", "() => 1 + 1")
    expect(run()).toContain(
      [
        "Why each test file ran:",
        "  b.test.js — its print no longer held: b.js changed; a print is kept",
        `  d.test.js — it had no print; no print kept: called \`writeFileSync\` on ${join(dir, "out.txt")}`,
        "",
      ].join("\n"),
    )
  })
})

/** `FILES` with a setup file every test file runs, and `b.js` behind two of them. */
const COUNTED: Record<string, string> = {
  ...FILES,
  "vitest.config.js": `export default { test: { include: ["*.test.js"], setupFiles: ["./setup.js"] } }\n`,
  "setup.js": "globalThis.ready = true\n",
  "a.test.js": `import { expect, test } from "vitest"
import { dep } from "dep"
import { a } from "./a.js"
import { b } from "./b.js"
test("a", () => expect(a() + b() + dep).toBe(4))
`,
  "c.test.js": `import { existsSync, readFileSync } from "node:fs"
import { expect, test } from "vitest"
test("c", () => {
  expect(existsSync("missing.json")).toBe(false)
  expect(() => readFileSync("missing.txt")).toThrow()
  expect(readFileSync(process.env.OUTSIDE, "utf8")).toBe("outside")
  expect(JSON.parse(readFileSync("data.json", "utf8")).c).toBe(3)
})
`,
}

const HEADER = "\nFiles the most test files depend on,"

describe("skore --top", () => {
  it("lists the files the most test files depend on, the same whether they ran or were skipped", () => {
    const dir = project(COUNTED, true)
    mkdirSync(join(dir, "node_modules", "dep"))
    writeFileSync(
      join(dir, "node_modules", "dep", "package.json"),
      `{ "name": "dep", "type": "module", "exports": "./index.js" }\n`,
    )
    writeFileSync(join(dir, "node_modules", "dep", "index.js"), "export const dep = 1\n")
    const outside = join(project({}), "outside.txt")
    writeFileSync(outside, "outside")
    const run = (...args: readonly string[]) =>
      skore(dir, [...args, "--", "vitest", "run"], { OUTSIDE: outside }).stdout

    const first = run("--top", "10")
    expect(counts(first)).toBe("3 ran, 0 already proven")
    const list = first.slice(first.indexOf(HEADER))
    // Behind all three: the config, the setup file and `package.json`.
    expect(list).toBe(
      [
        `${HEADER} of 3 test files with a print:`,
        "  3 files are behind all 3 test files",
        "  2  b.js",
        "  1  a.js",
        "  1  data.json",
        "",
      ].join("\n"),
    )

    const plain = run()
    expect(counts(plain)).toBe("0 ran, 3 already proven")
    expect(plain).not.toContain(HEADER)
    expect(run("--top", "10")).toBe(plain + list)
    expect(run("--top", "1")).toBe(plain + list.replace(/ {2}1 {2}.*\n/g, ""))
  })

  it("comes after the --explain report and before the failing stages", () => {
    const dir = project({ ...FILES, "a.js": "export const a = () => 2\n" }, true)
    const ran = skore(dir, ["--keep-going", "--explain", "--top", "1", "--", "vitest", "run"])
    expect(ran.status).toBe(1)
    const at = ["\nWhy each test file ran:", `${HEADER} of 2 test files`, "\nFailed: "].map((t) =>
      ran.stdout.indexOf(t),
    )
    expect(at).not.toContain(-1)
    expect(at).toEqual(at.toSorted((x, y) => x - y))
  })

  it("says in one line that there is no print to count", () => {
    const { stdout } = skore(project(FILES, true), ["--no-prints", "--top", "10", "pnpm test"])
    expect(stdout).toMatch(/3 ran, 0 already proven\n\n--top: no test file has a print to count\n$/)
  })

  it("refuses a value that is not a whole number of 1 or more, before anything runs", () => {
    const dir = project(FILES, true)
    const refused = (...args: readonly string[]) => {
      const { status, stdout, stderr } = skore(dir, args)
      return { status, stdout, stderr }
    }
    for (const value of ["0", "ten", "1.5", "-1"])
      expect(refused("--top", value, "pnpm lint")).toEqual({
        status: 2,
        stdout: "",
        stderr: `skore: --top ${value}: a whole number of 1 or more\n`,
      })
    const missing = { status: 2, stdout: "", stderr: "skore: --top needs a value\n" }
    expect(refused("pnpm lint", "--top")).toEqual(missing)
    expect(refused("--top", "--", "pnpm", "lint")).toEqual(missing)
  })
})

/**
 * Two test files one worker runs in turn, `a.test.js` first, with nothing between them torn
 * down: each keeps a print, and the second depends on everything the first did.
 */
const SHARED: Record<string, string> = {
  "package.json": `{ "type": "module" }\n`,
  "vitest.config.js": `class ByName {
  async shard(files) { return files }
  async sort(files) { return [...files].sort((x, y) => x.moduleId.localeCompare(y.moduleId)) }
}
export default {
  test: { include: ["*.test.js"], isolate: false, fileParallelism: false, sequence: { sequencer: ByName } },
}
`,
  "lib.js": `export function run(first) {
  function inner() {
    return 1
  }
  return first ? inner() : 2
}

export function b() {
  return 2
}

export function unused() {
  return 3
}
`,
  "a.json": `{ "a": 1 }\n`,
  "a.test.js": `import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { run } from "./lib.js"
test("a", () => expect(run(true) + JSON.parse(readFileSync("a.json", "utf8")).a).toBe(2))
`,
  "b.test.js": `import { expect, test } from "vitest"
import { b, run } from "./lib.js"
test("b", () => expect(run(false) + b()).toBe(4))
`,
}

describe("skore, test files that share a process", () => {
  it("keeps a print of each, the later one holding what the earlier one did", () => {
    const dir = project(SHARED, true)
    const run = () => skore(dir, ["--explain", "--", "vitest", "run"]).stdout
    expect(run()).toContain(
      [
        "Why each test file ran:",
        "  a.test.js — it had no print; a print is kept",
        "  b.test.js — it had no print; a print is kept",
        "",
      ].join("\n"),
    )

    // An edit inside a function neither file called leaves both prints holding, though V8
    // reported `unused` only to `a.test.js`.
    edit(dir, "lib.js", "return 3", "return 4")
    expect(counts(run())).toBe("0 ran, 2 already proven (2 by print)")

    // `b.test.js` ran after `a.test.js` read `a.json`, in the same process.
    edit(dir, "a.json", "1", "1 ")
    expect(counts(run())).toBe("2 ran, 0 already proven")

    // And after `a.test.js` called `inner`, which V8 reports as run only once, to `a.test.js`.
    edit(dir, "lib.js", "return 1", "return 0 + 1")
    expect(counts(run())).toBe("2 ran, 0 already proven")

    // `a.test.js` ran before `b.test.js` called `b`, so its print still holds.
    edit(dir, "lib.js", "  return 2\n}", "  return 1 + 1\n}")
    expect(counts(run())).toBe("1 ran, 1 already proven (1 by print)")
  })
})

describe("skore, skipping an unclaimed stage", () => {
  it("skips a stage on the tree it passed on, and runs it once the tree moves", () => {
    const dir = project(FILES, true)
    const run = () => skore(dir, ["--no-prints", "pnpm lint"]).stdout
    expect(run()).toBe("✓ pnpm lint\n")
    expect(run()).toBe("✓ pnpm lint — passed on this tree before\n")
    edit(dir, "b.js", "2", "3")
    expect(run()).toBe("✓ pnpm lint\n")
  })
})

describe("skore --related", () => {
  it("runs only the test files related to what changed since the last pass here", () => {
    const dir = project(FILES, true)
    const run = () => skore(dir, ["--no-prints", "--no-units", "--related", "pnpm test"])
    // No pass here yet, and the branch began at its only commit: nothing changed.
    expect(run().stdout).toBe("✓ pnpm test — no test file selected\n")
    edit(dir, "b.js", "2", "3")
    edit(dir, "b.test.js", "toBe(2)", "toBe(3)")
    expect(counts(run().stdout)).toBe("1 ran, 0 already proven")
    // It passed on this tree, so nothing changed since.
    expect(run().stdout).toBe("✓ pnpm test — no test file selected\n")
  })

  it("lists what changed and runs nothing, under `changed`", () => {
    const dir = project(FILES, true)
    edit(dir, "a.js", "1", "2")
    writeFileSync(join(dir, "new.js"), "\n")
    const ran = skore(dir, ["changed"])
    expect({ status: ran.status, stdout: ran.stdout }).toEqual({
      status: 0,
      stdout: "a.js\nnew.js\n",
    })
    expect(spawnSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8" }).stdout).toBe(
      " M a.js\n?? new.js\n",
    )
  })
})

/**
 * What a page test imports, one file of each kind Vite makes a module of, and an edit to
 * each that the test still passes on. Vite reads a `?raw`, `?inline` or `?url` file, a JSON
 * file and an asset in the runner and hands the worker a module of data, so each is an input
 * the print has to cover beside the code.
 */
const INPUTS: Record<string, { readonly text: string; readonly edit: string }> = {
  "helper.tsx": { text: `export const helper = (): string => "page"\n`, edit: "// edited\n" },
  "plain.css": { text: "p { color: red; }\n", edit: "a { color: blue; }\n" },
  "raw.css": { text: "/* raw */\n", edit: "a { color: blue; }\n" },
  "inline.css": { text: "/* inline */\n", edit: "a { color: blue; }\n" },
  "url.svg": { text: "<svg></svg>\n", edit: "<!-- edited -->\n" },
  "data.json": { text: `{ "v": 1 }`, edit: " " },
  "asset.png": { text: "not really a png\n", edit: "edited\n" },
}

const PAGE: Record<string, string> = {
  "package.json": `{ "type": "module", "scripts": { "test": "vitest run" } }\n`,
  "README.md": "# fixture\n",
  "vitest.config.js": `export default { test: { environment: "happy-dom", css: true, include: ["src/*.test.js"] } }\n`,
  "src/page.test.js": `import { expect, test } from "vitest"
import data from "./data.json"
import asset from "./asset.png"
import { helper } from "./helper.tsx"
import inline from "./inline.css?inline"
import "./plain.css"
import raw from "./raw.css?raw"
import url from "./url.svg?url"
test("it", () => {
  document.body.innerHTML = \`<p>\${helper()}</p>\`
  expect(document.body.textContent).toBe("page")
  expect([data.v, raw.includes("raw"), inline.includes("inline")]).toEqual([1, true, true])
  expect([typeof url, typeof asset]).toEqual(["string", "string"])
})
`,
  ...Object.fromEntries(Object.entries(INPUTS).map(([name, input]) => [`src/${name}`, input.text])),
}

describe("skore, a page test's print", () => {
  it("holds on a tree that differs by one README line, and on none where an import changed", () => {
    const dir = project(PAGE, true)
    const run = () => counts(skore(dir, ["--no-units", "pnpm test"]).stdout)
    expect(run()).toBe("1 ran, 0 already proven")
    writeFileSync(join(dir, "README.md"), "# fixture\none unrelated line\n")
    expect(run()).toBe("0 ran, 1 already proven (1 by print)")
    // One edit at a time, each against the print the run before it left.
    const edited = Object.fromEntries(
      Object.entries(INPUTS).map(([name, input]) => {
        const path = join(dir, "src", name)
        writeFileSync(path, readFileSync(path, "utf8") + input.edit)
        return [name, run()]
      }),
    )
    expect(edited).toEqual(
      Object.fromEntries(Object.keys(INPUTS).map((name) => [name, "1 ran, 0 already proven"])),
    )
  })
})

/** A test file that hands `call` a directory it made under the temp directory, as `tmp`. */
const spawning = (
  call: string,
  under = "tmpdir()",
): string => `import { execSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "vitest"
test("spawns", () => {
  const tmp = mkdtempSync(join(${under}, "t-"))
  ${call}
})
`

describe("skore, a test that runs a shell", () => {
  it("judges each command of the script as the spawn it is, under the sealed tools", () => {
    const dir = project(
      {
        "package.json": `{ "type": "module" }\n`,
        "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
        "git.test.js": spawning(`execSync("git init -q", { cwd: tmp })`),
        "expands.test.js": spawning(`execSync("git init $X", { cwd: tmp })`),
        "node.test.js": spawning(`execSync("node -e 1 && true", { cwd: tmp })`),
        "masked.test.js": spawning(
          `const bin = join(tmp, "node_modules", ".bin")
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, "fake"), "#!/bin/sh\\ncat " + join(process.cwd(), "input.txt") + "\\n", { mode: 0o755 })
  execSync("node -e 1 && ./node_modules/.bin/fake", { cwd: tmp })`,
        ),
        "input.txt": "read by a shim\n",
        "skipped.test.js": spawning(`execSync("true || node -e 1", { cwd: tmp })`),
        "rspec.test.js": spawning(`spawnSync("sh", ["-c", "rspec"], { cwd: tmp })`),
        "outside.test.js": spawning(
          `execSync("echo x >> ../outside", { cwd: tmp })`,
          "process.cwd()",
        ),
      },
      true,
    )
    const out = skore(dir, ["--no-units", "--explain", "--seal", "git", "--", "vitest", "run"])
    expect(out.stdout).toContain(
      [
        "Why each test file ran:",
        "  expands.test.js — it had no print; no print kept: ran `sh`, which is not sealed",
        "  git.test.js — it had no print; a print is kept",
        "  masked.test.js — it had no print; no print kept: ran `sh`, which is not sealed",
        "  node.test.js — it had no print; a print is kept",
        `  outside.test.js — it had no print; no print kept: called \`>\` on ${join(dir, "outside")}`,
        "  rspec.test.js — it had no print; no print kept: ran `rspec`, which is not sealed",
        "  skipped.test.js — it had no print; no print kept: ran `node`, which never said it loaded the hook and was not killed",
        "",
      ].join("\n"),
    )
  })
})

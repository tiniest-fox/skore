// What a run skips, on a project in a repository of its own: a test file proven on this
// tree, a test file whose print still holds on another tree, and an unclaimed stage that
// passed on this tree. Each case edits the project between runs and reads the counts the
// pass line gives.

import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { orkatest, project } from "./support/project.ts"

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify({
    type: "module",
    scripts: { test: "vitest run", lint: "echo linted", verify: "pnpm lint && pnpm test" },
  })}\n`,
  "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
  "a.js": "export const a = () => 1\n\nexport function unused() {\n  return 2\n}\n",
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
  /^✓ .* — test files: (\d+ ran, \d+ already proven)$/m.exec(out)?.[1] ?? out

const edit = (dir: string, file: string, from: string, to: string): void => {
  const path = join(dir, file)
  writeFileSync(path, readFileSync(path, "utf8").replace(from, to))
}

describe("orkatest, skipping test files", () => {
  it("skips every file on the tree it passed on, then each file whose print holds", () => {
    const dir = project(FILES, true)
    const run = (...args: readonly string[]) => orkatest(dir, [...args, "--", "vitest", "run"])

    expect(counts(run().stdout)).toBe("3 ran, 0 already proven")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven")

    // A file only `b.test.js` imports: the others skip on their prints.
    edit(dir, "b.js", "() => 2", "() => 1 + 1")
    expect(counts(run().stdout)).toBe("1 ran, 2 already proven")

    // An edit inside a function no test called leaves every print holding.
    edit(dir, "a.js", "return 2", "return 3")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven")

    // A file a test reads off disk is an input whole.
    edit(dir, "data.json", "3", "3 ")
    expect(counts(run().stdout)).toBe("1 ran, 2 already proven")
  })

  it("uses no print that leans on an assumption where CI is set", () => {
    const dir = project(FILES, true)
    const run = (env: Record<string, string> = {}) =>
      orkatest(dir, ["--no-units", "--", "vitest", "run"], env)
    expect(counts(run().stdout)).toBe("3 ran, 0 already proven")
    // vitest is installed by pnpm, so every print stands its files on the lockfile.
    const key = readdirSync(join(dir, ".store", "prints")).find((n) => n !== "texts") ?? ""
    const prints = readdirSync(join(dir, ".store", "prints", key)).map((name) =>
      readFileSync(join(dir, ".store", "prints", key, name), "utf8"),
    )
    expect(prints.every((p) => p.includes('"assumes":["lockfile"]'))).toBe(true)
    expect(counts(run({ CI: "true" }).stdout)).toBe("3 ran, 0 already proven")
    expect(counts(run().stdout)).toBe("0 ran, 3 already proven")
  })
})

describe("orkatest, skipping an unclaimed stage", () => {
  it("skips a stage on the tree it passed on, and runs it once the tree moves", () => {
    const dir = project(FILES, true)
    const run = () => orkatest(dir, ["--no-prints", "pnpm lint"]).stdout
    expect(run()).toBe("✓ pnpm lint\n")
    expect(run()).toBe("✓ pnpm lint — passed on this tree before\n")
    edit(dir, "b.js", "2", "3")
    expect(run()).toBe("✓ pnpm lint\n")
  })
})

describe("orkatest --related", () => {
  it("runs only the test files related to what changed since the last pass here", () => {
    const dir = project(FILES, true)
    const run = () => orkatest(dir, ["--no-prints", "--no-units", "--related", "pnpm test"])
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
    const ran = orkatest(dir, ["changed"])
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

describe("orkatest, a page test's print", () => {
  it("holds on a tree that differs by one README line, and on none where an import changed", () => {
    const dir = project(PAGE, true)
    const run = () => counts(orkatest(dir, ["--no-units", "pnpm test"]).stdout)
    expect(run()).toBe("1 ran, 0 already proven")
    writeFileSync(join(dir, "README.md"), "# fixture\none unrelated line\n")
    expect(run()).toBe("0 ran, 1 already proven")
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

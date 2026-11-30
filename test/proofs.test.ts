// Records carried to another checkout through `origin`: a run in one clone, published with
// the commit, fetched in a second clone — CI, in effect — whose run then skips them.

import { spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { linkModules, skore, project } from "./support/project.ts"

const FILES: Record<string, string> = {
  "package.json": `{ "type": "module", "scripts": { "test": "vitest run" } }\n`,
  "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
  "a.js": "export const a = () => 1\n",
  "a.test.js": `import { expect, test } from "vitest"
import { a } from "./a.js"
test("a", () => expect(a()).toBe(1))
`,
  "b.test.js": `import { expect, test } from "vitest"
test("b", () => expect(2).toBe(2))
`,
}

const git = (cwd: string, ...args: readonly string[]): string => {
  const ran = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`)
  return ran.stdout.trim()
}

const counts = (out: string): string =>
  /^✓ .* — test files: (\d+ ran, \d+ already proven)/m.exec(out)?.[1] ?? out

describe("skore proofs", () => {
  it("publishes a checkout's records, and a clone that fetches them skips what they prove", () => {
    const host = project(FILES, true)
    const origin = realpathSync(mkdtempSync(join(tmpdir(), "skore-origin-")))
    git(origin, "init", "-q", "--bare")
    git(host, "remote", "add", "origin", origin)
    git(host, "push", "-q", "origin", "HEAD:refs/heads/main")
    expect(counts(skore(host, ["pnpm test"]).stdout)).toBe("2 ran, 0 already proven")

    const published = skore(host, ["proofs", "publish", "pnpm test"])
    expect({ status: published.status, stderr: published.stderr }).toEqual({
      status: 0,
      stderr: `published 2 unit(s) and 2 print(s) for ${git(host, "rev-parse", "HEAD^{tree}")}.\n`,
    })
    expect(skore(host, ["proofs", "read", "pnpm test"]).stdout).toBe("a.test.js\nb.test.js\n")

    const ci = realpathSync(mkdtempSync(join(tmpdir(), "skore-ci-")))
    git(ci, "clone", "-q", "-b", "main", origin, ".")
    linkModules(ci)
    const fetched = skore(ci, ["proofs", "fetch", "pnpm test"])
    expect(fetched.stderr).toContain("fetched 2 unit(s)")
    expect(counts(skore(ci, ["pnpm test"]).stdout)).toBe("0 ran, 2 already proven")
  })

  it("refuses to publish with anything uncommitted", () => {
    const host = project({ ...FILES, "extra.js": "\n" }, true)
    spawnSync("sh", ["-c", "echo edit >> a.js"], { cwd: host })
    const ran = skore(host, ["proofs", "publish", "pnpm test"])
    expect(ran.status).toBe(2)
    expect(ran.stderr).toContain("commit first")
  })
})

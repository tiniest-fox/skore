// The shared store, through `--sync`: clones of one project, each with a store of its own,
// sharing records through a bare repository as their remote. Each case reads the counts the
// pass line gives, the refs the remote holds, and what a run said on stderr.

import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { describe, expect, it } from "vitest"
import { SYNC_TIME_LIMIT_MS } from "../packages/core/src/sync.ts"
import { CLI, lines, linkModules, project, skore, startSkore } from "./support/project.ts"

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify({
    type: "module",
    scripts: { test: "vitest run", lint: "echo linted" },
  })}\n`,
  "vitest.config.js": `export default { test: { include: ["*.test.js"] } }\n`,
  "a.js": "export const a = () => 1\n",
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

const git = (cwd: string, ...args: readonly string[]): string => {
  const ran = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`)
  return ran.stdout.trim()
}

/** The pass line's counts for the vitest stage, or the whole output where there is none. */
const counts = (out: string): string =>
  /^✓ .* — test files: (\d+ ran, \d+ already proven(?: \(\d+ by print\))?)$/m.exec(out)?.[1] ?? out

/** A project committed on `main` and pushed to a bare repository of its own, its `origin`. */
const published = (
  files: Readonly<Record<string, string>> = FILES,
): { readonly host: string; readonly origin: string } => {
  const host = project(files, true)
  const origin = realpathSync(mkdtempSync(join(tmpdir(), "skore-origin-")))
  git(origin, "init", "-q", "--bare")
  git(host, "branch", "-M", "main")
  git(host, "remote", "add", "origin", origin)
  git(host, "push", "-q", "origin", "main")
  return { host, origin }
}

/** A clone of `origin` on a branch of its own, with this checkout's modules linked in. */
const cloneOf = (origin: string, branch: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "skore-clone-")))
  git(dir, "clone", "-q", "-b", "main", origin, ".")
  git(dir, "checkout", "-q", "-b", branch)
  linkModules(dir)
  return dir
}

/** The refs under `refs/skore/` the bare repository `origin` holds, each less its key. */
const kindsOf = (origin: string): readonly string[] =>
  git(origin, "for-each-ref", "--format=%(refname)", "refs/skore/")
    .split("\n")
    .filter((r) => r !== "")
    .map((r) => r.replace(/[0-9a-f]{40,64}/g, "<key>"))
    .toSorted()

const edit = (dir: string, file: string, from: string, to: string): void => {
  const path = join(dir, file)
  writeFileSync(path, readFileSync(path, "utf8").replace(from, to))
}

/** The lines of `stderr` that say a sync did not happen. */
const unsynced = (stderr: string): readonly string[] =>
  stderr.split("\n").filter((l) => l.startsWith("skore: did not sync"))

/** Every print the store in `dir` keeps, as its text. */
const printsIn = (dir: string): readonly string[] => {
  const prints = join(dir, ".store", "prints")
  return readdirSync(prints)
    .filter((key) => key !== "texts")
    .flatMap((key) =>
      readdirSync(join(prints, key)).map((n) => readFileSync(join(prints, key, n), "utf8")),
    )
}

/** The file name of every print the store in `dir` keeps. */
const namesIn = (dir: string): readonly string[] => {
  const prints = join(dir, ".store", "prints")
  return readdirSync(prints)
    .filter((key) => key !== "texts")
    .flatMap((key) => readdirSync(join(prints, key)))
}

describe("skore --sync", () => {
  it("lets a clone on another branch skip what a first clone proved and published", () => {
    const { host, origin } = published()
    const first = skore(host, ["--sync", "origin", "pnpm lint", "pnpm test"])
    expect(counts(first.stdout)).toBe("3 ran, 0 already proven")
    expect(unsynced(first.stderr)).toEqual([])
    expect(kindsOf(origin)).toEqual(["refs/skore/prints/<key>/trusting", "refs/skore/trees/<key>"])

    // The same tree: every unit is proven on it, and the unclaimed stage passed on it.
    const second = cloneOf(origin, "feature")
    const same = skore(second, ["--sync", "origin", "--no-prints", "pnpm lint", "pnpm test"])
    expect(counts(same.stdout)).toBe("0 ran, 3 already proven")
    expect(same.stdout).toContain("✓ pnpm lint — passed on this tree before")

    // A file only `b.test.js` imports, changed: the others skip on the first clone's prints.
    const third = cloneOf(origin, "other")
    edit(third, "b.js", "() => 2", "() => 1 + 1")
    const changed = skore(third, ["--sync", "origin", "pnpm test"])
    expect(counts(changed.stdout)).toBe("1 ran, 2 already proven (2 by print)")
    expect(unsynced(changed.stderr)).toEqual([])
  })

  it("has a machine with CI set read only what such machines made, and others read both", () => {
    const { origin } = published()
    const ci = cloneOf(origin, "ci")
    const made = skore(ci, ["--sync", "origin", "--no-units", "pnpm test"], { CI: "true" })
    expect(counts(made.stdout)).toBe("3 ran, 0 already proven")
    expect(kindsOf(origin)).toEqual(["refs/skore/prints/<key>/skeptical"])

    // A laptop skips on prints CI made.
    const laptop = cloneOf(origin, "laptop")
    expect(counts(skore(laptop, ["--sync", "origin", "--no-units", "pnpm test"]).stdout)).toBe(
      "0 ran, 3 already proven (3 by print)",
    )

    // A laptop's print of a changed `b.js`, published under its own mark.
    edit(laptop, "b.js", "() => 2", "() => 1 + 1")
    const own = skore(laptop, ["--sync", "origin", "--no-units", "pnpm test"])
    expect(counts(own.stdout)).toBe("1 ran, 2 already proven (2 by print)")
    expect(kindsOf(origin)).toEqual([
      "refs/skore/prints/<key>/skeptical",
      "refs/skore/prints/<key>/trusting",
    ])

    // CI on the same change fetches no print the laptop made, and runs `b.test.js`.
    const again = cloneOf(origin, "ci-again")
    edit(again, "b.js", "() => 2", "() => 1 + 1")
    const ran = skore(again, ["--sync", "origin", "--no-units", "pnpm test"], { CI: "true" })
    expect(counts(ran.stdout)).toBe("3 ran, 0 already proven")
    expect(printsIn(again).every((p) => p.includes('"made":"skeptical"'))).toBe(true)
  })

  it("ends with the command's own exit code, saying once that it did not sync, where the remote is missing", () => {
    const dir = project(FILES, true)
    const passed = skore(dir, ["--sync", "nowhere", "--", "vitest", "run"])
    expect(passed.status).toBe(0)
    expect(unsynced(passed.stderr)).toEqual([
      expect.stringMatching(/^skore: did not sync with nowhere: /),
    ])
    edit(dir, "a.js", "() => 1", "() => 2")
    const failed = skore(dir, ["--sync", "nowhere", "--", "vitest", "run"])
    expect(failed.status).toBe(1)
    expect(unsynced(failed.stderr)).toHaveLength(1)
  })

  it(
    "gives up on a remote that never answers within the time limit",
    { timeout: 4 * SYNC_TIME_LIMIT_MS },
    () => {
      const dir = project(FILES, true)
      const bare = realpathSync(mkdtempSync(join(tmpdir(), "skore-silent-")))
      git(bare, "init", "-q", "--bare")
      git(dir, "remote", "add", "silent", bare)
      // git runs this in place of the remote's end, with the remote's path after it.
      git(dir, "config", "remote.silent.uploadpack", "sleep 600; :")
      const started = Date.now()
      const ran = skore(dir, ["--sync", "silent", "--", "vitest", "run"])
      const took = Date.now() - started
      expect(ran.status).toBe(0)
      expect(unsynced(ran.stderr)).toEqual([
        `skore: did not sync with silent: git ls-remote took longer than ${String(SYNC_TIME_LIMIT_MS / 1000)}s`,
      ])
      expect(took).toBeLessThan(2 * SYNC_TIME_LIMIT_MS)
    },
  )

  it("keeps both machines' prints where another publish lands between a run's fetch and its push", () => {
    const { origin } = published()
    const racing = cloneOf(origin, "racing")
    edit(racing, "a.js", "() => 1", "() => 0 + 1")
    const first = cloneOf(origin, "first")
    // An unclaimed stage after the tests, so it runs after this run fetched and before it publishes.
    const race = `cd ${racing} && ${process.execPath} ${CLI} --store .store --sync origin --no-units "pnpm test"`
    const ran = skore(first, ["--sync", "origin", "--no-units", "pnpm test", race])
    expect(counts(ran.stdout)).toBe("3 ran, 0 already proven")
    expect(unsynced(ran.stderr)).toEqual([])
    const ref = git(origin, "for-each-ref", "--format=%(refname)", "refs/skore/prints/")
    const tree = git(origin, "ls-tree", "-r", "--name-only", ref)
    const inRef = tree
      .split("\n")
      .filter((p) => p.startsWith("prints/") && p.endsWith(".json"))
      .map((p) => p.slice(p.lastIndexOf("/") + 1))
    // Every print either clone made itself is in the merged ref.
    const made = [...namesIn(first), ...namesIn(racing)]
    expect(new Set(inRef)).toEqual(new Set(made))
    expect(new Set(made).size).toBeGreaterThan(3)
    // The racing publish is the merged commit's parent: nothing was forced over it.
    expect(git(origin, "rev-list", "--count", ref)).toBe("2")
  })
})

/** Publishes this often during a run, in place of every 30 seconds. */
const OFTEN = { SKORE_TEST_PUBLISH_EVERY_MS: "50" }

/** `FILES`, and a test file that ends only once the file `WAIT_FOR` names exists. */
const WAITING: Record<string, string> = {
  ...FILES,
  "vitest.config.js": `export default { test: { include: ["*.test.js"], testTimeout: 600_000, maxWorkers: 2 } }\n`,
  "waits.test.js": `import { existsSync } from "node:fs"
import { test } from "vitest"
test("waits", async () => {
  const path = process.env.WAIT_FOR
  while (path && !existsSync(path)) await new Promise((done) => setTimeout(done, 20))
})
`,
}

/** What the tree ref of the bare repository `origin` holds: its passes, and its proven units. */
const sharedOn = (
  origin: string,
): { readonly passes: number; readonly units: readonly string[] } => {
  const ref = git(origin, "for-each-ref", "--format=%(refname)", "refs/skore/trees/")
  if (ref === "") return { passes: 0, units: [] }
  const paths = git(origin, "ls-tree", "-r", "--name-only", ref).split("\n")
  return {
    passes: paths.filter((p) => p.startsWith("passes/")).length,
    units: paths
      .filter((p) => p.startsWith("units/"))
      .flatMap((p) => git(origin, "show", `${ref}:${p}`).split("\n")),
  }
}

/** Has `origin` refuse its first `times` pushes from now on; the file that gets a line for each push. */
const refusing = (origin: string, times: number): string => {
  const log = join(mkdtempSync(join(tmpdir(), "skore-pushes-")), "log")
  const hook = `#!/bin/sh\necho push >> "${log}"\n[ "$(wc -l < "${log}")" -gt ${String(times)} ]\n`
  // No git template here, so the repository was made with no `hooks`.
  mkdirSync(join(origin, "hooks"))
  writeFileSync(join(origin, "hooks", "pre-receive"), hook, { mode: 0o755 })
  return log
}

describe("skore --sync, while it runs", () => {
  it("publishes what has passed, so another clone skips it once the run is killed", async () => {
    const { host, origin } = published(WAITING)
    const killed = startSkore(host, ["--sync", "origin", "pnpm lint", "pnpm test"], {
      ...OFTEN,
      WAIT_FOR: join(origin, "never"),
    })
    const ended = new Promise((done) => killed.on("exit", done))
    while (sharedOn(origin).units.length < 3) {
      // oxlint-disable-next-line no-await-in-loop -- polls until the finished files are shared
      await sleep(50)
    }
    // The whole run at once, with no time to publish, as a check's timeout ends one.
    process.kill(-(killed.pid ?? 0), "SIGKILL")
    await ended
    const shared = sharedOn(origin)
    expect(shared.passes).toBe(1)
    expect(shared.units.toSorted()).toEqual(["a.test.js", "b.test.js", "c.test.js"])
    // Prints wait for the end, which this run never reached.
    expect(kindsOf(origin)).toEqual(["refs/skore/trees/<key>"])

    const second = cloneOf(origin, "second")
    const resumed = skore(second, ["--sync", "origin", "pnpm lint", "pnpm test"])
    expect(resumed.status).toBe(0)
    expect(resumed.stdout).toContain("✓ pnpm lint — passed on this tree before")
    expect(counts(resumed.stdout)).toBe("1 ran, 3 already proven")
  })

  it("stops at the first refused push, and says once that it did not sync, with the run's own exit code", () => {
    const { host, origin } = published(WAITING)
    const pushes = refusing(origin, 100)
    // `waits.test.js` ends after the first push, and more passes come due after it.
    const args = ["--sync", "origin", "pnpm lint", "pnpm test", "sleep 0.5"]
    const env = { ...OFTEN, WAIT_FOR: pushes }
    const passed = skore(host, args, env)
    expect(passed.status).toBe(0)
    expect(unsynced(passed.stderr)).toEqual([expect.stringMatching(/^skore: did not sync with/)])
    // One during the run, and one after it.
    expect(lines(pushes)).toHaveLength(2)

    const failed = skore(host, [...args, "sleep 0.5 && exit 3"], env)
    expect(failed.status).toBe(1)
    expect(unsynced(failed.stderr)).toHaveLength(1)
  })

  it("says nothing of a publish that failed during the run where the last one lands", () => {
    const { host, origin } = published(WAITING)
    const pushes = refusing(origin, 1)
    const ran = skore(host, ["--sync", "origin", "pnpm lint", "pnpm test"], {
      ...OFTEN,
      WAIT_FOR: pushes,
    })
    expect(ran.status).toBe(0)
    expect(existsSync(pushes)).toBe(true)
    expect(unsynced(ran.stderr)).toEqual([])
    expect(sharedOn(origin)).toMatchObject({ passes: 1, units: { length: 4 } })
  })
})

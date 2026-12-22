// The file store: passes, the tree a run last passed on, unit proofs, and prints. A unit
// keeps a print per content it passed on, at most `PRINTS_PER_UNIT`, the least recently
// used going first, and a source text goes once no print names it. Recordings are written
// here rather than by the hook.

import { createHash } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { printKey, unitKey } from "./keys.ts"
import type { Machine } from "./machine.ts"
import { decodePrint, parsed } from "./recording/decode.ts"
import { openStore, type Store } from "./store.ts"

const scratch = mkdtempSync(join(tmpdir(), "skore-store-"))
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

const project = (): string => mkdtempSync(join(scratch, "project-"))

const storeIn = (dir: string, machine?: Machine): Store => openStore(join(dir, "store"), machine)

describe("the store's passes", () => {
  it("keeps a pass for the next store over the same directory", async () => {
    const dir = project()
    expect(await storeIn(dir).passed("k1")).toBe(false)
    await storeIn(dir).recordPass("k1")
    expect(await storeIn(dir).passed("k1")).toBe(true)
  })

  it("keeps the tree a run last passed on per checkout", async () => {
    const store = storeIn(project())
    const before = await store.lastPassed("run", "/a")
    await store.passedOn("run", "/a", "tree-a")
    await store.passedOn("run", "/a", "tree-b")
    expect({
      before,
      kept: await store.lastPassed("run", "/a"),
      elsewhere: await store.lastPassed("run", "/b"),
      other: await store.lastPassed("other", "/a"),
    }).toEqual({ before: undefined, kept: "tree-b", elsewhere: undefined, other: undefined })
  })

  it("keeps units once each, for the next store over the same directory", async () => {
    const dir = project()
    await storeIn(dir).prove("u1", ["a.test.ts", "b.test.ts"])
    await storeIn(dir).prove("u1", ["a.test.ts"])
    expect((await storeIn(dir).proven("u1")).toSorted()).toEqual(["a.test.ts", "b.test.ts"])
    expect(await storeIn(dir).proven("u2")).toEqual([])
  })

  it("never joins a line a killed writer cut short onto a later writer's", async () => {
    const dir = project()
    const killed = await storeIn(dir).unitsFile("u1")
    appendFileSync(killed, "a.test.ts\n")
    appendFileSync(killed, "src/")
    const next = await storeIn(dir).unitsFile("u1")
    appendFileSync(next, "b.test.ts\n")
    await storeIn(dir).prove("u1", ["c.test.ts"])
    const proven = await storeIn(dir).proven("u1")
    expect(proven).not.toContain("src/b.test.ts")
    expect(proven.toSorted()).toEqual(["a.test.ts", "b.test.ts", "c.test.ts"])
  })
})

const arm = { platform: "linux", arch: "arm64", trusts: true }
const x64 = { platform: "linux", arch: "x64", trusts: true }
const mac = { platform: "darwin", arch: "arm64", trusts: true }
const units = (machine: Machine, across: "os" | "platform") =>
  unitKey({ tree: "tree-a", label: "vitest", machine, across })
const prints = (machine: Machine, sealed: readonly string[]) =>
  printKey({ label: "vitest", machine, sealed })

describe("keys, across machines", () => {
  it("finds a proof made on another architecture under `--across os`", () => {
    expect(units(arm, "os")).toBe(units(x64, "os"))
    expect(units(arm, "os")).not.toBe(units(mac, "os"))
  })

  it("keeps the architectures apart by default", () => {
    expect(units(arm, "platform")).not.toBe(units(x64, "platform"))
  })

  it("keeps prints apart by architecture whatever, and by the tools sealed", () => {
    expect(prints(arm, [])).not.toBe(prints(x64, []))
    expect(prints(arm, ["git"])).not.toBe(prints(arm, []))
    expect(prints(arm, ["git", "ps"])).toBe(prints(arm, ["ps", "git"]))
  })
})

// The file store's prints, from recordings written here rather than by the hook: a unit
// keeps a print per content it passed on, at most `PRINTS_PER_UNIT`, the least recently
// used going first, and a source text goes once no print names it.
const KEY = "prints-key"
const hash = (text: string): string => createHash("sha256").update(text).digest("hex")
const lib = (n: number) => `export function unused(x) {\n  return x * ${n}\n}\n`
const printsDir = (dir: string) => join(dir, "store", "prints")
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)

/**
 * Keep a print of `unit` run on `lib.js` holding `lib(n)`. With `code`, the recording says
 * V8 ran `unused` uncalled, so the input is `Code` and its text is kept; without, `Exact`.
 */
const printOn = (dir: string, unit: string, n: number, code = false, machine?: Machine) => {
  const text = lib(n)
  writeFileSync(join(dir, "lib.js"), text)
  const recording = mkdtempSync(join(scratch, "recording-"))
  mkdirSync(join(recording, "scripts"))
  writeFileSync(join(recording, "scripts", hash(text)), text)
  const scripts = code
    ? [
        {
          path: join(dir, "lib.js"),
          fresh: true,
          generated: hash(text),
          uncalled: [[text.indexOf("function"), text.length - 1]],
        },
      ]
    : []
  writeFileSync(
    join(recording, "runner.json"),
    JSON.stringify({ kind: "runner", pid: 1, facts: [] }),
  )
  writeFileSync(
    join(recording, "unit.json"),
    JSON.stringify({
      kind: "unit",
      test: join(dir, unit),
      runner: 1,
      scripts,
      facts: [{ path: join(dir, "lib.js"), facet: "content", value: hash(text) }],
    }),
  )
  return storeIn(dir, machine).print(KEY, dir, recording, [unit])
}

/** This machine, skeptical: as if `CI` were set. */
const SKEPTIC: Machine = { platform: process.platform, arch: process.arch, trusts: false }

/** The units skipped with `lib.js` holding `lib(n)`, marking the prints that hold used. */
const printedOn = (dir: string, n: number) => {
  writeFileSync(join(dir, "lib.js"), lib(n))
  return storeIn(dir).printed(KEY, dir)
}

/** `unit`'s print files, by the `lib(n)` each was recorded on. */
const printsOf = (dir: string, unit: string): Map<number, string> => {
  const at = join(printsDir(dir), KEY)
  const byN = new Map<number, string>()
  for (const name of readdirSync(at)) {
    const print = parsed(readFileSync(join(at, name), "utf8"), decodePrint)
    const input = print?.inputs[0]
    if (print?.unit !== unit || input === undefined) continue
    const value = input._tag === "Exact" ? input.value : input.sha
    for (let n = 0; n < 20; n++) if (hash(lib(n)) === value) byN.set(n, join(at, name))
  }
  return byN
}

/** Make `unit`'s prints last used in the order of `ns`, the first longest ago, all in the past. */
const age = (dir: string, unit: string, ns: readonly number[]) => {
  const files = printsOf(dir, unit)
  const start = Date.now() / 1000 - 10_000
  for (const [i, n] of ns.entries()) {
    const file = files.get(n)
    if (file === undefined) throw new Error(`no print of ${unit} on ${n}`)
    utimesSync(file, start + i, start + i)
  }
}

/** One print of `unit` per `ns`, in order: each run rewrites `lib.js`. */
const printEach = async (dir: string, unit: string, ns: readonly number[], code = false) => {
  // oxlint-disable-next-line no-await-in-loop -- each run rewrites `lib.js`, so they take turns
  for (const n of ns) await printOn(dir, unit, n, code)
}

describe("the store's prints", () => {
  it("says why a unit got no print, and which input stopped its print holding", async () => {
    const dir = project()
    expect(await printOn(dir, "a.test.ts", 1)).toEqual(new Map())
    const recording = mkdtempSync(join(scratch, "recording-"))
    writeFileSync(
      join(recording, "runner.json"),
      JSON.stringify({ kind: "runner", pid: 1, facts: [] }),
    )
    writeFileSync(
      join(recording, "unit.json"),
      JSON.stringify({
        kind: "unit",
        test: join(dir, "b.test.ts"),
        runner: 1,
        unsure: "called `writeFileSync` on /repo/ran",
        scripts: [],
        facts: [],
      }),
    )
    expect(await storeIn(dir).print(KEY, dir, recording, ["b.test.ts", "c.test.ts"])).toEqual(
      new Map([
        ["b.test.ts", "called `writeFileSync` on /repo/ran"],
        ["c.test.ts", "the hook left no recording of it"],
      ]),
    )
    expect(await storeIn(dir).misses(KEY, dir)).toEqual(new Map())
    writeFileSync(join(dir, "lib.js"), lib(2))
    expect(await storeIn(dir).misses(KEY, dir)).toEqual(new Map([["a.test.ts", "lib.js changed"]]))
    expect(await storeIn(dir, SKEPTIC).misses(KEY, dir)).toEqual(
      new Map([
        [
          "a.test.ts",
          "it was made on a machine without CI set, which a machine with CI set does not accept",
        ],
      ]),
    )
  })

  it("says a source file changed outside the functions its process left uncalled", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1, true)
    writeFileSync(join(dir, "lib.js"), `// edited\n${lib(1)}`)
    expect(await storeIn(dir).misses(KEY, dir)).toEqual(
      new Map([
        [
          "a.test.ts",
          "lib.js changed outside a function that neither the test nor a test file before it in its process called",
        ],
      ]),
    )
  })

  it("skips a unit that passed on two contents on either, whichever ran last", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1)
    await printOn(dir, "a.test.ts", 2)
    expect(await printedOn(dir, 1)).toEqual(["a.test.ts"])
    expect(await printedOn(dir, 2)).toEqual(["a.test.ts"])
    expect(await printedOn(dir, 3)).toEqual([])
  })

  it("names which print of a unit holds, so a later lookup can ask for the same one", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1)
    await printOn(dir, "a.test.ts", 2)
    const on1 = printsOf(dir, "a.test.ts").get(1) ?? ""
    writeFileSync(join(dir, "lib.js"), lib(1))
    expect(await storeIn(dir).holding(KEY, dir)).toEqual(
      new Map([["a.test.ts", [on1.slice(on1.lastIndexOf("/") + 1)]]]),
    )
    writeFileSync(join(dir, "lib.js"), lib(3))
    expect(await storeIn(dir).holding(KEY, dir)).toEqual(new Map())
  })

  it("snapshots a print's inputs byte for byte, where the print itself allows an uncalled edit", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1, true)
    const file = printsOf(dir, "a.test.ts").get(1) ?? ""
    const name = file.slice(file.lastIndexOf("/") + 1)
    const before = await storeIn(dir).snapshot(KEY, name, dir)
    expect(before?.paths).toEqual([join(dir, "lib.js")])
    expect((await storeIn(dir).snapshot(KEY, name, dir))?.sha).toBe(before?.sha)
    // Inside `unused`, which the recording says ran uncalled: the print holds, the snapshot moves.
    writeFileSync(join(dir, "lib.js"), lib(1).replace("x * 1", "x * 1 "))
    expect(await storeIn(dir).holding(KEY, dir)).toEqual(new Map([["a.test.ts", [name]]]))
    expect((await storeIn(dir).snapshot(KEY, name, dir))?.sha).not.toBe(before?.sha)
    writeFileSync(join(dir, "lib.js"), lib(1))
    expect((await storeIn(dir).snapshot(KEY, name, dir))?.sha).toBe(before?.sha)
    expect(await storeIn(dir).snapshot(KEY, "gone.json", dir)).toBeUndefined()
  })

  it("keeps one kill record per mutant under a print key, the last one kept", async () => {
    const dir = project()
    expect(await storeIn(dir).kill(KEY, "mutant")).toBeUndefined()
    await storeIn(dir).keepKill(KEY, "mutant", "first")
    await storeIn(dir).keepKill(KEY, "mutant", "second")
    expect({
      kept: await storeIn(dir).kill(KEY, "mutant"),
      other: await storeIn(dir).kill(KEY, "other"),
      elsewhere: await storeIn(dir).kill("other-key", "mutant"),
      files: readdirSync(join(dir, "store", "kills", KEY)).length,
    }).toEqual({ kept: "second", other: undefined, elsewhere: undefined, files: 1 })
  })

  it("keeps one dry-run record per test file under a print key, apart from kill records", async () => {
    const dir = project()
    expect(await storeIn(dir).dryRun(KEY, "a.test.ts")).toBeUndefined()
    await storeIn(dir).keepDryRun(KEY, "a.test.ts", "first")
    await storeIn(dir).keepDryRun(KEY, "a.test.ts", "second")
    expect({
      kept: await storeIn(dir).dryRun(KEY, "a.test.ts"),
      other: await storeIn(dir).dryRun(KEY, "b.test.ts"),
      kill: await storeIn(dir).kill(KEY, "a.test.ts"),
      files: readdirSync(join(dir, "store", "dry-runs", KEY)).length,
    }).toEqual({ kept: "second", other: undefined, kill: undefined, files: 1 })
  })

  it("drops the least recently used print past ten, and a print skipped on counts as used", async () => {
    const dir = project()
    await printEach(dir, "a.test.ts", upTo(10))
    age(dir, "a.test.ts", upTo(10))
    // The oldest print is skipped on, so the second oldest is now the least recently used.
    expect(await printedOn(dir, 0)).toEqual(["a.test.ts"])
    await printOn(dir, "a.test.ts", 10)
    expect([...printsOf(dir, "a.test.ts").keys()].sort((x, y) => x - y)).toEqual([
      0, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(await printedOn(dir, 1)).toEqual([])
    expect(await printedOn(dir, 0)).toEqual(["a.test.ts"])
  })

  it("keeps another unit's prints whatever one unit evicts", async () => {
    const dir = project()
    await printOn(dir, "b.test.ts", 0)
    await printEach(
      dir,
      "a.test.ts",
      upTo(11).map((n) => n + 1),
    )
    expect(printsOf(dir, "b.test.ts").size).toBe(1)
    expect(printsOf(dir, "a.test.ts").size).toBe(10)
  })

  it("removes a text once no print names it, and keeps one another print still names", async () => {
    const dir = project()
    const texts = join(printsDir(dir), "texts")
    await printOn(dir, "b.test.ts", 0, true)
    await printEach(dir, "a.test.ts", upTo(10), true)
    expect(existsSync(join(texts, hash(lib(0))))).toBe(true)
    age(dir, "a.test.ts", upTo(10))

    // `a`'s print on 0 goes, but `b`'s still names that text.
    await printOn(dir, "a.test.ts", 10, true)
    expect(printsOf(dir, "a.test.ts").has(0)).toBe(false)
    expect(existsSync(join(texts, hash(lib(0))))).toBe(true)

    // `a`'s print on 1 goes, and nothing else names that text.
    await printOn(dir, "a.test.ts", 11, true)
    expect(printsOf(dir, "a.test.ts").has(1)).toBe(false)
    expect(existsSync(join(texts, hash(lib(1))))).toBe(false)
    expect(existsSync(join(texts, hash(lib(2))))).toBe(true)
  })

  it("answers the other prints when one is evicted between the listing and the read", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1)
    // Listed and gone: what a print another run evicts mid-read looks like to `readFile`.
    symlinkSync(join(dir, "evicted"), join(printsDir(dir), KEY, `${hash("b.test.ts")}.gone.json`))
    expect(await printedOn(dir, 1)).toEqual(["a.test.ts"])
    const packed = await storeIn(dir).packed(KEY)
    expect(packed.map((f) => f.name)).toEqual([expect.stringMatching(/^prints\/prints-key\//)])
  })
})

describe("the store's marks, and its records carried to another store", () => {
  it("skips on a skeptical machine only on a print a skeptical machine made", async () => {
    const dir = project()
    await printOn(dir, "a.test.ts", 1)
    expect(await storeIn(dir).printed(KEY, dir)).toEqual(["a.test.ts"])
    expect(await storeIn(dir, SKEPTIC).printed(KEY, dir)).toEqual([])
    // The same print, made again on a skeptical machine: both kinds of machine skip on it.
    await printOn(dir, "a.test.ts", 1, false, SKEPTIC)
    expect(await storeIn(dir, SKEPTIC).printed(KEY, dir)).toEqual(["a.test.ts"])
    expect(await storeIn(dir).printed(KEY, dir)).toEqual(["a.test.ts"])
    expect(await storeIn(dir, SKEPTIC).misses(KEY, dir)).toEqual(new Map())
  })

  it("packs and adopts the prints of one mark where asked, with every kill and dry-run record", async () => {
    const from = project()
    await printOn(from, "a.test.ts", 1)
    await printOn(from, "b.test.ts", 2, false, SKEPTIC)
    await storeIn(from).keepKill(KEY, "mutant", "killed")
    await storeIn(from).keepDryRun(KEY, "a.test.ts", "dry")
    const names = (await storeIn(from).packed(KEY, "skeptical")).map((f) => f.name)
    const marked = names.filter((n) => n.startsWith("prints/"))
    expect(marked).toHaveLength(1)
    expect(marked[0]?.startsWith(`prints/${KEY}/${hash("b.test.ts")}.`)).toBe(true)
    expect(names.filter((n) => !n.startsWith("prints/")).toSorted()).toEqual([
      `dry-runs/${KEY}/${hash("a.test.ts")}.json`,
      `kills/${KEY}/${hash("mutant")}.json`,
    ])

    const to = project()
    expect(await storeIn(to).adopt(KEY, join(from, "store"), "skeptical")).toEqual(["b.test.ts"])
    expect(await storeIn(to).kill(KEY, "mutant")).toBe("killed")
    expect(await storeIn(to).dryRun(KEY, "a.test.ts")).toBe("dry")
    writeFileSync(join(to, "lib.js"), lib(2))
    expect(await storeIn(to, SKEPTIC).printed(KEY, to)).toEqual(["b.test.ts"])
  })

  it("keeps an adopted print's last use, and trims each unit to its ten most recently used", async () => {
    const from = project()
    await printEach(from, "a.test.ts", upTo(10))
    age(from, "a.test.ts", upTo(10))
    const to = project()
    await printEach(
      to,
      "a.test.ts",
      upTo(10).map((n) => n + 10),
    )
    await storeIn(to).adopt(KEY, join(from, "store"))
    expect(printsOf(to, "a.test.ts").size).toBe(20)
    await storeIn(to).trim(KEY)
    // The adopted prints were last used long ago, and go first.
    expect([...printsOf(to, "a.test.ts").keys()].sort((x, y) => x - y)).toEqual(
      upTo(10).map((n) => n + 10),
    )
  })
})

describe("a process's recordings, joined in the order it wrote them", () => {
  it("prints a later test file with what the earlier ones read, and none where one is lost", async () => {
    const dir = project()
    writeFileSync(join(dir, "a.json"), "a")
    writeFileSync(join(dir, "b.json"), "b")
    const recording = mkdtempSync(join(scratch, "recording-"))
    const write = (name: string, body: object) =>
      writeFileSync(join(recording, name), JSON.stringify({ kind: "unit", runner: 1, ...body }))
    writeFileSync(
      join(recording, "runner.json"),
      JSON.stringify({ kind: "runner", pid: 1, facts: [] }),
    )
    const read = (file: string) => ({
      path: join(dir, file),
      facet: "content",
      value: hash(readFileSync(join(dir, file), "utf8")),
    })
    write("unit-1-0-x-1.json", {
      test: join(dir, "a.test.ts"),
      scripts: [],
      facts: [read("a.json")],
    })
    write("unit-1-0-x-2.json", {
      test: join(dir, "b.test.ts"),
      after: "unit-1-0-x-1.json",
      scripts: [],
      facts: [read("b.json")],
    })
    write("unit-2-0-y-2.json", {
      test: join(dir, "c.test.ts"),
      after: "unit-2-0-y-1.json",
      scripts: [],
      facts: [],
    })
    write("unit-3-0-z-1.json", { test: join(dir, "d.test.ts"), runner: "1" })
    write("unit-3-0-z-2.json", {
      test: join(dir, "e.test.ts"),
      after: "unit-3-0-z-1.json",
      scripts: [],
      facts: [],
    })
    const tests = ["a", "b", "c", "d", "e"].map((u) => `${u}.test.ts`)
    expect(await storeIn(dir).print(KEY, dir, recording, tests)).toEqual(
      new Map([
        ["c.test.ts", "the recordings before it in its process are not all there"],
        ["d.test.ts", "its recording did not decode"],
        ["e.test.ts", "a recording before it in its process did not decode"],
      ]),
    )
    writeFileSync(join(dir, "a.json"), "a2")
    expect(await storeIn(dir).misses(KEY, dir)).toEqual(
      new Map([
        ["a.test.ts", "a.json changed"],
        ["b.test.ts", "a.json changed"],
      ]),
    )
  })
})

const BARREL = 'export { a } from "./a.js"\n'

/**
 * Keep a print of `a.test.ts` that ran the barrel `index.ts` and `a.ts`, under a
 * `package.json` reading `manifest`.
 */
const barrelPrinted = (dir: string, manifest: string) => {
  writeFileSync(join(dir, "package.json"), manifest)
  writeFileSync(join(dir, "index.ts"), BARREL)
  writeFileSync(join(dir, "a.ts"), "export const a = 1\n")
  const recording = mkdtempSync(join(scratch, "recording-"))
  writeFileSync(
    join(recording, "runner.json"),
    JSON.stringify({ kind: "runner", pid: 1, facts: [] }),
  )
  const ran = ["index.ts", "a.ts"]
  writeFileSync(
    join(recording, "unit.json"),
    JSON.stringify({
      kind: "unit",
      test: join(dir, "a.test.ts"),
      runner: 1,
      scripts: ran.map((f) => ({ path: join(dir, f), fresh: false })),
      facts: ran.map((f) => ({
        path: join(dir, f),
        facet: "content",
        value: hash(readFileSync(join(dir, f), "utf8")),
      })),
    }),
  )
  return storeIn(dir).print(KEY, dir, recording, ["a.test.ts"])
}

/** The units skipped once `index.ts` reads `text`. */
const printedWithBarrel = (dir: string, text: string) => {
  writeFileSync(join(dir, "index.ts"), text)
  return storeIn(dir).printed(KEY, dir)
}

describe("a barrel's print", () => {
  it("holds when the barrel grows a name, and a new block only under sideEffects: false", async () => {
    const grown = 'export { a, b } from "./a.js"\n'
    const added = `${BARREL}export { n } from "./new.js"\n`
    const impure = project()
    await barrelPrinted(impure, '{ "name": "x" }\n')
    expect(await printedWithBarrel(impure, grown)).toEqual(["a.test.ts"])
    expect(await printedWithBarrel(impure, added)).toEqual([])
    const pure = project()
    await barrelPrinted(pure, '{ "name": "x", "sideEffects": false }\n')
    expect(await printedWithBarrel(pure, added)).toEqual(["a.test.ts"])
    expect(await printedWithBarrel(pure, `export * from "./new.js"\n${BARREL}`)).toEqual([])
  })
})

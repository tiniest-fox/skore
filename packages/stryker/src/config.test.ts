import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { type RecordKey, recordKeyOf, strykerConfigOf, vitestFilesOf } from "./config.ts"

/** A Vitest instance as the plugin reads it: one project, loaded from `config` in `dir`. */
const vitestIn = (dir: string, more: object = {}) => {
  const vite = {
    config: {
      configFile: join(dir, "vitest.config.js"),
      configFileDependencies: [join(dir, "shared.js"), join(dir, "vitest.config.js")],
    },
  }
  return {
    vite,
    projects: [
      {
        vite,
        config: { setupFiles: [join(dir, "setup.js")], globalSetup: [], ...more },
      },
    ],
  }
}

/** A Stryker directory holding a Stryker config and a Vitest config with an import and a setup file. */
const project = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "skore-config-"))
  for (const file of ["stryker.config.json", "vitest.config.js", "shared.js", "setup.js"])
    writeFileSync(join(dir, file), `${file}\n`)
  return dir
}

const keyIn = (
  dir: string,
  o: { readonly skore?: object; readonly env?: NodeJS.ProcessEnv; readonly ctx?: unknown } = {},
): RecordKey =>
  recordKeyOf({
    options: { coverageAnalysis: "perTest", skore: { label: "unit", ...o.skore } },
    printKey: "prints",
    vitest: vitestFilesOf(o.ctx ?? vitestIn(dir)),
    at: { stryker: dir, sandbox: dir },
    started: Date.now() + 60_000,
    env: o.env ?? {},
  })

describe("the record key", () => {
  it("names every file the Vitest instance was configured from, each once", () => {
    const dir = project()
    expect(vitestFilesOf(vitestIn(dir, { globalSetup: join(dir, "global.js") }))).toEqual([
      join(dir, "vitest.config.js"),
      join(dir, "shared.js"),
      join(dir, "setup.js"),
      join(dir, "global.js"),
    ])
  })

  it("is none, with the reason, where the Vitest instance cannot be read", () => {
    const dir = project()
    expect(keyIn(dir, { ctx: { projects: [] } })).toEqual({
      why: "the skore runner cannot read the Vitest config's imports and named files",
    })
    expect(vitestFilesOf(undefined)).toBeUndefined()
    expect(vitestFilesOf(vitestIn(dir, { setupFiles: [3] }))).toBeUndefined()
  })

  it("moves with an edit to any file of the mutation config, and comes back when it is reverted", () => {
    const dir = project()
    writeFileSync(join(dir, "extra.json"), "{}\n")
    const before = keyIn(dir, { skore: { inputs: ["extra.json"] } })
    const files = ["stryker.config.json", "vitest.config.js", "shared.js", "setup.js", "extra.json"]
    // For each file: whether the key moved once it was edited, and once the edit was reverted.
    const moved = files.map((file) => {
      const text = file === "extra.json" ? "{}\n" : `${file}\n`
      writeFileSync(join(dir, file), "edited\n")
      const edited = keyIn(dir, { skore: { inputs: ["extra.json"] } })
      writeFileSync(join(dir, file), text)
      const reverted = keyIn(dir, { skore: { inputs: ["extra.json"] } })
      const same = (key: RecordKey): boolean => JSON.stringify(key) === JSON.stringify(before)
      return [file, !same(edited), !same(reverted)]
    })
    expect(moved).toEqual(files.map((file) => [file, true, false]))
  })

  it("is none where a file of the mutation config cannot be read", () => {
    const dir = project()
    expect(keyIn(dir, { skore: { inputs: ["gone.json"] } })).toEqual({
      why: "cannot read gone.json, which the mutation config is made of",
    })
    mkdirSync(join(dir, "fixtures"))
    expect(keyIn(dir, { skore: { inputs: ["fixtures"] } })).toEqual({
      why: "cannot read fixtures, which the mutation config is made of",
    })
  })

  it("is none where a file of the mutation config changed since the run started", () => {
    const dir = project()
    expect(
      recordKeyOf({
        options: { coverageAnalysis: "perTest" },
        printKey: "prints",
        vitest: vitestFilesOf(vitestIn(dir)),
        at: { stryker: dir, sandbox: dir },
        started: 0,
        env: {},
      }),
    ).toEqual({
      why: "stryker.config.json, which the mutation config is made of, changed since the run started",
    })
  })

  it("reads the original of each sandbox file in Stryker's directory", () => {
    const dir = project()
    const sandbox = join(dir, ".stryker-tmp", "sandbox-1")
    mkdirSync(sandbox, { recursive: true })
    for (const file of ["vitest.config.js", "shared.js", "setup.js"])
      writeFileSync(join(sandbox, file), "an instrumented copy\n")
    const fromSandbox = recordKeyOf({
      options: { coverageAnalysis: "perTest" },
      printKey: "prints",
      vitest: vitestFilesOf(vitestIn(sandbox)),
      at: { stryker: dir, sandbox },
      started: Date.now() + 60_000,
      env: {},
    })
    expect(fromSandbox).toEqual(keyIn(dir, { skore: { label: "unit" } }))
  })

  it("separates the values of each variable skore.env names, an unset one from an empty one", () => {
    const dir = project()
    const at = (env: NodeJS.ProcessEnv): RecordKey => keyIn(dir, { skore: { env: ["LEVEL"] }, env })
    expect(at({ LEVEL: "quick" })).toEqual(at({ LEVEL: "quick", OTHER: "x" }))
    expect(at({ LEVEL: "quick" })).not.toEqual(at({ LEVEL: "standard" }))
    expect(at({})).not.toEqual(at({ LEVEL: "" }))
    expect(keyIn(dir, { env: { LEVEL: "quick" } })).toEqual(
      keyIn(dir, { env: { LEVEL: "standard" } }),
    )
  })

  it("finds the Stryker config Stryker reads: the one given, or the first of its names", () => {
    const dir = mkdtempSync(join(tmpdir(), "skore-config-"))
    expect(strykerConfigOf({ coverageAnalysis: "perTest" }, dir)).toBeUndefined()
    writeFileSync(join(dir, "stryker.config.mjs"), "export default {}\n")
    writeFileSync(join(dir, "stryker.conf.js"), "export default {}\n")
    expect(strykerConfigOf({ coverageAnalysis: "perTest" }, dir)).toBe(join(dir, "stryker.conf.js"))
    expect(strykerConfigOf({ coverageAnalysis: "perTest", configFile: "own.json" }, dir)).toBe(
      join(dir, "own.json"),
    )
  })
})

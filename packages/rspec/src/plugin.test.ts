// What the rspec plugin claims, the identity its records are kept under, and the
// environment it hands RSpec.

import { describe, expect, it } from "vitest"
import { identityOf, rspecPlugin, stageEnv } from "./plugin.ts"

const stage = (text: string) => ({ command: text, dir: "/repo", text, script: text })

describe("rspecPlugin.claims", () => {
  it("claims rspec, run directly or through Bundler, and nothing else", () => {
    const claimed = (text: string): boolean => rspecPlugin.claims(stage(text))
    expect(claimed("rspec")).toBe(true)
    expect(claimed("rspec spec/models --seed 1")).toBe(true)
    expect(claimed("bundle exec rspec")).toBe(true)
    expect(claimed("bundle  exec  rspec spec")).toBe(true)
    expect(claimed("bin/rspec")).toBe(false)
    expect(claimed("rake spec")).toBe(false)
    expect(claimed("rspecs")).toBe(false)
    expect(claimed("bundle exec rubocop")).toBe(false)
  })

  it("leaves a bisecting run unclaimed", () => {
    expect(rspecPlugin.claims(stage("rspec --bisect"))).toBe(false)
    expect(rspecPlugin.claims(stage("bundle exec rspec --bisect=verbose spec"))).toBe(false)
  })
})

describe("identityOf", () => {
  it("keeps what can change a file's result", () => {
    expect(identityOf("rspec spec/a_spec.rb:10 --seed 1 --order rand --tag ~slow")).toBe(
      "rspec spec/a_spec.rb:10 --seed 1 --order rand --tag ~slow",
    )
    expect(identityOf("bundle exec rspec -t focus")).toBe("bundle exec rspec -t focus")
  })

  it("leaves out formatters, their outputs and color, however they are written", () => {
    expect(
      identityOf("rspec --format documentation -f p --format=json -fd --out x.txt -o y -oz"),
    ).toBe("rspec")
    expect(identityOf("rspec  --out=x.txt --color --no-color --force-color --no-colour spec")).toBe(
      "rspec spec",
    )
  })
})

describe("stageEnv", () => {
  const context = {
    root: "/repo",
    env: {
      SKORE_UNITS_PROVEN: "/tmp/proven",
      SKORE_UNITS_OUT: "/tmp/out\n/tmp/store",
      SKORE_UNITS_PRINTED: "/tmp/printed",
      SKORE_RECORDING_DIR: "/tmp/recording",
      NODE_OPTIONS: "--import=file:///hook.ts",
    },
    related: undefined,
  }

  it("hands RSpec the unit files and the run's own NODE_OPTIONS, none of the hook's", () => {
    const env = stageEnv({ PATH: "/bin", NODE_OPTIONS: "--own" }, context, "/tmp/counts")
    expect(env).toMatchObject({
      PATH: "/bin",
      NODE_OPTIONS: "--own",
      SKORE_UNITS_PROVEN: "/tmp/proven",
      SKORE_UNITS_OUT: "/tmp/out\n/tmp/store",
      SKORE_RSPEC_ROOT: "/repo",
      SKORE_RSPEC_COUNTS: "/tmp/counts",
    })
    expect(env["SKORE_RECORDING_DIR"]).toBeUndefined()
    expect(env["SKORE_UNITS_PRINTED"]).toBeUndefined()
  })

  it("requires the Ruby side after the project's own SPEC_OPTS", () => {
    const own = stageEnv({ SPEC_OPTS: "--require helper" }, context, "/tmp/counts")["SPEC_OPTS"]
    expect(own).toMatch(/^--require helper --require '.*\/rspec-units\.rb'$/)
    expect(stageEnv({}, context, "/tmp/counts")["SPEC_OPTS"]).toMatch(/^--require '.*'$/)
  })
})

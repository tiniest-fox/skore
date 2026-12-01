// The CLI on an RSpec stage, against the RSpec on this machine's `PATH`: the `rspec` that
// `bundle install` installs from the repository's Gemfile. Where there is none, these cases
// fail rather than skip, so a run that lost its Ruby says so.

import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { lines, project, skore } from "./support/project.ts"

/** A spec file that notes it was loaded, then runs `body` as one example. */
const specFile = (name: string, body: string): string => `File.write("ran", "${name}\\n", mode: "a")
RSpec.describe "${name}" do
  it("works") { ${body} }
end
`

const PASSES = "expect(1).to eq 1"

describe("skore, on an rspec stage", () => {
  beforeAll(() => {
    if (spawnSync("rspec", ["--version"]).status !== 0)
      throw new Error("No `rspec` on PATH: run `bundle install` (or `mise run install`) first.")
  })

  it("records each file whose examples all passed, and leaves it out of the next run", () => {
    const dir = project(
      {
        "spec/a_spec.rb": specFile("a", PASSES),
        "spec/b_spec.rb": specFile("b", "expect(1).to eq 2"),
        "spec/c_spec.rb": specFile("c", "pending; expect(1).to eq 2"),
        "spec/d_spec.rb": specFile("d", "skip"),
      },
      true,
    )
    // Outside the project, so writing it leaves the tree as it was.
    const out = join(mkdtempSync(join(tmpdir(), "skore-rspec-out-")), "out")
    writeFileSync(out, "")
    const env = { ORKESTRA_UNITS_OUT: out }

    const first = skore(dir, ["rspec"], env)
    expect({ status: first.status, stdout: first.stdout }).toMatchObject({ status: 1 })
    expect(first.stdout).toContain("spec files: 4 ran, 0 already proven")
    expect(first.stdout).toContain("4 examples, 1 failure, 2 pending")
    expect(first.stdout).not.toContain("Finished in")
    expect(lines(out)).toEqual(["spec/a_spec.rb"])

    writeFileSync(join(dir, "ran"), "")
    const second = skore(dir, ["rspec"], env)
    expect(second.stdout).toContain("spec files: 3 ran, 1 already proven")
    expect(lines(join(dir, "ran"))).toEqual(["b", "c", "d"])
  })

  it("starts no spec file when every one is proven", () => {
    const dir = project(
      { "spec/a_spec.rb": specFile("a", PASSES), "spec/b_spec.rb": specFile("b", PASSES) },
      true,
    )
    const first = skore(dir, ["rspec --format documentation"])
    expect({ status: first.status, stdout: first.stdout }).toEqual({
      status: 0,
      stdout:
        "→ rspec --format documentation\n✓ rspec --format documentation — spec files: 2 ran, 0 already proven\n",
    })

    writeFileSync(join(dir, "ran"), "")
    // Another formatter keeps the same records.
    const second = skore(dir, ["rspec -f p"])
    expect({ status: second.status, stdout: second.stdout }).toEqual({
      status: 0,
      stdout: "→ rspec -f p\n✓ rspec -f p — spec files: 0 ran, 2 already proven\n",
    })
    expect(lines(join(dir, "ran"))).toEqual([])
  })
})

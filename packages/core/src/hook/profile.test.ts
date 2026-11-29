// What a runner plugin tells the hook, through the environment: a profile that compiles
// comes back as expressions, and a malformed one is left out, so its runner records nothing.

import { describe, expect, it } from "vitest"
import { profilesEnv, profilesFrom } from "./profile.ts"

describe("hook profiles", () => {
  it("reads back the profiles a run hands over, expressions compiled", () => {
    const [profile] = profilesFrom(
      profilesEnv([
        {
          runner: String.raw`vitest\.mjs$`,
          worker: "workers/",
          compiled: String.raw`\.css$`,
          inlineSourceMaps: true,
        },
      ]),
    )
    expect(profile?.runner.test("/x/vitest.mjs")).toBe(true)
    expect(profile?.worker.test("/x/workers/forks.js")).toBe(true)
    expect(profile?.compiled?.test("a.css")).toBe(true)
    expect(profile?.inlineSourceMaps).toBe(true)
  })

  it("leaves out what does not compile or fit, and reads nothing from nothing", () => {
    expect(profilesFrom(undefined)).toEqual([])
    expect(profilesFrom("not json")).toEqual([])
    expect(profilesFrom(JSON.stringify([{ runner: "(", worker: "w" }, { runner: "r" }]))).toEqual(
      [],
    )
  })
})

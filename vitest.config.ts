import { defineConfig } from "vitest/config"

const exclude = ["**/node_modules/**", "test/fixtures/**", "**/dist/**"]

// No configuration but a repository's own, and an identity and dates of its own, so a
// fixture's commits do not depend on the machine the tests run on.
const env = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TEMPLATE_DIR: "",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
  // A machine with `CI` set uses no print that leans on an assumption, and every fixture's
  // prints lean on its lockfile. Empty counts as unset; a test that wants CI sets it.
  CI: "",
}

const STRYKER = "test/stryker.test.ts"

/** A flow under test/ spawns processes and runs real vitest, so it gets a timeout of its own. */
const flow = { env, testTimeout: 60_000, hookTimeout: 120_000 }

export default defineConfig({
  test: {
    globalSetup: ["./test/support/run-tmpdir.ts"],
    // A unit test beside the code is pure and fast; the flows are not. The Stryker flows keep
    // every core busy by themselves, so they run in a group of their own, after all the rest:
    // that keeps them to about a minute per `verify`, and makes the whole stage a little longer.
    projects: [
      { test: { name: "unit", include: ["packages/*/src/**/*.test.ts"], exclude, env } },
      {
        test: {
          ...flow,
          name: "flows",
          include: ["test/**/*.test.ts"],
          exclude: [...exclude, STRYKER],
        },
      },
      {
        test: {
          ...flow,
          name: "stryker",
          include: [STRYKER],
          exclude,
          sequence: { groupOrder: 1 },
          // Cases that run side by side mostly wait: `support/stryker.ts` bounds what runs.
          maxConcurrency: 20,
        },
      },
    ],
  },
})

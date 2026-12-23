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

export default defineConfig({
  test: {
    globalSetup: ["./test/support/run-tmpdir.ts"],
    // A unit test beside the code is pure and fast; a flow under test/ spawns processes and
    // installs nothing but runs real vitest, so it gets a timeout of its own.
    projects: [
      { test: { name: "unit", include: ["packages/*/src/**/*.test.ts"], exclude, env } },
      {
        test: {
          name: "flows",
          include: ["test/**/*.test.ts"],
          exclude,
          env,
          testTimeout: 60_000,
          hookTimeout: 120_000,
          // Cases that run side by side mostly wait: `support/stryker.ts` bounds what runs.
          maxConcurrency: 20,
        },
      },
    ],
  },
})

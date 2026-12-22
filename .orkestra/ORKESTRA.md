# Working in skore

`CLAUDE.md` is the entry point and is kept true. Read it, then `README.md`, before anything
else.

- **The `verify` check runs after your turn.** It runs `pnpm verify` and `pnpm test:packed`
  through this checkout's own skore. While you work, run only what your change touches —
  `pnpm check`, `pnpm lint`, and the test files you changed — and do not report a check as
  passing without running it.
- **Never change `../orkestra`.** A change Orkestra needs is a trak in that repository.
- **Never publish to npm.** A release is a version raised in `packages/cli/package.json` and
  a tag `v<version>` that the plan's `operator` step pushes once the pull request is merged;
  the `release` workflow stages it, and a person approves it.

# How Orkestra adopts orkatest

**Status, 2026-11-29:** replaces "Switching Orkestra over" in `extraction.md`, which had
the engine hand orkatest to every check through `ORKESTRA_STAGES`. Orkestra's own
`notes/todo/checking-tooling-leaves-the-engine.md` settles the opposite: the project
installs the runner, so the branch's lockfile pins it. Frozen.

## Why the project installs it

The engine builds `ORKESTRA_STAGES`, the hook and the vitest setup file from the commit
the host was last deployed from. A dependency bump that changes what they must do breaks
every trak's checks until the host is rebuilt, and the branch making the bump cannot
repair it. With orkatest as a dev dependency of the project, the bump and the runner
change it needs land in one commit.

## What moves, and what the engine keeps

The two notes agree on the split:

| Orkestra's note: moves to the package            | orkatest                          |
| ------------------------------------------------ | --------------------------------- |
| the stage runner, `src/check-stages.ts`          | `packages/cli`, `packages/vitest` |
| the unit proofs, `src/app/proofs.ts`             | the store, and `orkatest proofs`  |
| the recording hook, `src/recording-hook.ts`      | `packages/core/src/hook/`         |
| the vitest setup file, `src/recording-vitest.ts` | `packages/vitest/src/setup.ts`    |

orkatest also carries `src/recording/` and the print half of `passes-file.ts`, which the
hook and the unit proofs need.

The engine keeps running a check, its timeout, the `exclusive:` queue, the pass record,
the `run_check` tool, and the environment a check reads. orkatest reads that environment:
`ORKESTRA_PASSED_TREE`, `ORKESTRA_BASE_COMMIT`, `ORKESTRA_UNITS_PROVEN` and
`ORKESTRA_UNITS_OUT`.

## The steps

1. **Publish orkatest** (`notes/todo/publishable-build.md`). Today it runs only from a
   checkout: Node refuses type stripping under `node_modules`, so a project cannot install
   it, from npm or from git, until there is a built package.
2. **Add it to Orkestra's dev dependencies**, and have the check scripts call
   `pnpm exec orkatest` where they call `node "$STAGES"`.
3. **Change each call to orkatest's interface.** `--parallel`, `--related`, `--select`,
   and `--shard` and `--reporter` inside a command are the same. `--list-changed` becomes
   the `changed` subcommand. The header keys the engine no longer reads become flags in
   the script: `units: vitest` becomes `--label vitest` (pass it always, since orkatest's
   default label differs per stage) and `fingerprint: [git, …]` becomes `--seal git …`.
   `cache_across:` and `ignores_linguist_generated:` stay in the header for the engine's
   pass record, and the script passes `--across` and `--ignore-generated` to match.
4. **Point the store at the engine's database**, `--store .orkestra/.database/orkatest`,
   so every trak's worktree shares one, or leave the default, which the worktrees of one
   repository already share.
5. **On CI**, `orkatest proofs fetch` before the check script replaces `ork proofs run`.
6. **Delete from Orkestra:** `src/check-stages.ts`, `src/recording-hook.ts`,
   `src/recording-vitest.ts`, `src/recording/`, the print half of
   `src/workflow/adapters/passes-file.ts`, the recording environment in
   `src/workflow/adapters/checks-shell.ts` (the engine must stop loading its own hook, or
   every test process loads two), `src/app/proofs.ts`, and `ORKESTRA_STAGES`.

Orkestra's note leaves open what the other projects that call `ORKESTRA_STAGES` move to.
The same answer serves them: orkatest as a dev dependency, called from their check
scripts.

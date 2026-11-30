# Extracting orkatest from Orkestra

**Status, 2026-11-29:** written after the extraction and the first round of fixes (labels
per stage, `--explain`, print counts on the pass line). Frozen. The deferred work it found
is in `notes/todo/`, one file each.

## What `--explain` showed on Orkestra's suite

Measured on `../orkestra` with `orkatest --no-units --seal git -- vitest run --project flows`,
run twice, store outside the checkout:

- **Unit tests:** 80 files; the second run skipped 79 on prints, 6.8s down to 1.2s.
- **Flow tests:** 128 files; the second run skipped 96 on prints. Without `--seal git`,
  it skipped 1.
- Of the 32 that still ran:
  - 13 run `bash`, 2 run `sh`, 3 have a child that runs `esbuild`, 1 runs `pnpm`. None
    is sealed, so each reruns by design.
  - 1 called `mkdirSync` under `/private/tmp`, which is not Node's temp directory on macOS.
  - 2 read back a file they wrote under a new random path in the temp directory.
  - The rest failed. Four of those also fail without orkatest: Orkestra's `node_modules`
    was behind its lockfile (vitest 4.1.10 installed, web-push 4 missing).

## Labels

- **`-t` stays in the identity on purpose.** A file run with a test-name filter may pass
  with tests skipped, so its proof must not count for an unfiltered run.
- **Records made under the first label format are never read again.** Before per-stage
  labels, every vitest stage was kept under the label `vitest`. No store outside this
  machine had any records then, so nothing was migrated.

## The recording format

`RECORDING_FORMAT` stayed at 1 through the extraction. The hook changed once (it ignores
`ORKATEST_UNITS_PRINTED`), but only to leave out a file of orkatest's own, and no prints
had been published.

## Switching Orkestra over

1. Have Orkestra set `ORKESTRA_STAGES` to the orkatest CLI, so a check script still runs
   `node "$ORKESTRA_STAGES" 'pnpm test'`. Pass `--store .orkestra/.database/orkatest` so
   every trak's worktree shares one store, as Orkestra's passes do.
2. orkatest already reads `ORKESTRA_PASSED_TREE`, `ORKESTRA_BASE_COMMIT`,
   `ORKESTRA_UNITS_PROVEN` and `ORKESTRA_UNITS_OUT`, so the engine's own unit proofs keep
   working while both exist.
3. Map the check header: `units:` becomes `--label` (pass it always, since orkatest's
   default label differs per stage), `fingerprint: [git]` becomes `--seal git`,
   `cache_across:` becomes `--across`, `ignores_linguist_generated:` becomes
   `--ignore-generated`.
4. Delete from Orkestra: `src/recording-hook.ts`, `src/recording-vitest.ts`,
   `src/recording/`, `src/check-stages.ts`, the print half of
   `src/workflow/adapters/passes-file.ts`, the recording env in
   `src/workflow/adapters/checks-shell.ts`, and `src/app/proofs.ts`.
5. Sandboxed traks: Orkestra reads print inputs inside a trak's sandbox through
   `Sandboxes.stats`. orkatest matches prints in its own process, which runs inside the
   checkout, so this path is not needed if the store is reachable from the sandbox.

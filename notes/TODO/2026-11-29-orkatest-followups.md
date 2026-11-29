# orkatest follow-ups

Written 2026-11-29, after the extraction from Orkestra and the first round of fixes (labels
per stage, `--explain`, print counts on the pass line). oxlint and oxfmt have their own
file, `2026-11-29-oxlint-oxfmt.md`.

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
  - 2 read back a file they wrote under a new random path in the temp directory (below).
  - The rest failed. Four of those also fail without orkatest: Orkestra's `node_modules`
    is behind its lockfile (vitest 4.1.10 installed, web-push 4 missing).

## Possible improvements to skipping

- **A test that reads back a file it wrote under the temp directory never keeps a print
  that holds.** `attachments.test.ts` and `http-api.test.ts` write
  `$TMPDIR/…/orkestra-uploads/<uuid>/meta.json`, then read it. The write falls under the
  `tmpdir` assumption, but the read is recorded as an input, and the next run's path is a
  new UUID. The file always reruns, which is safe. A read of a path the same test wrote
  earlier could be left out of the inputs.
- **`/tmp` and `/private/tmp` on macOS.** Node's temp directory there is under
  `/var/folders`, so a write to `/tmp` is unsure rather than the `tmpdir` assumption.
  Treating `/tmp` (and its real path `/private/tmp`) as temp too would print such tests.
  It loosens a rule, so raise `RECORDING_FORMAT` with it.
- **Shells.** `bash` and `sh` are the most common reason a flow test reruns. Sealing them
  outright is unsound, since a shell runs whatever its script says. A narrower rule could
  accept `sh -c` / `bash -c` when the script text is in the test's code and every command
  in it is itself sealed, or a script file the test made in a temp directory, which the
  hook already judges by its shebang.

## Possible improvements to labels

- **File filters split labels.** A stage's identity keeps positional file filters, so
  `vitest run a.test.js` keeps its records apart from `vitest run`. That is safe and loses
  sharing. Dropping positional filters from the identity needs to know which flags take a
  value, so a flag's value is not taken for a filter; vitest's own `parseCLI` knows, but
  the CLI does not load vitest.
- **`-t` stays in the identity on purpose.** A file run with a test-name filter may pass
  with tests skipped, so its proof must not count for an unfiltered run.
- **Changing the label format discards every record.** Records made before the per-stage
  labels (under the label `vitest`) are never read again. No store outside this machine
  has any yet; once one does, a change to `labelOf` needs a note in the release.

## The recording format

`RECORDING_FORMAT` is 1. The hook has changed since (it now also ignores
`ORKATEST_UNITS_PRINTED`), but only to leave out a file of orkatest's own, and no prints
have been published, so it was not raised. From the first published release on, raise it
whenever the hook starts accepting something it used to doubt.

## Switching Orkestra over

1. Have Orkestra set `ORKESTRA_STAGES` to the orkatest CLI, so a check script still runs
   `node "$ORKESTRA_STAGES" 'pnpm test'`. Pass `--store .orkestra/.database/orkatest` so
   every trak's worktree shares one store, as Orkestra's passes do today.
2. orkatest already reads `ORKESTRA_PASSED_TREE`, `ORKESTRA_BASE_COMMIT`,
   `ORKESTRA_UNITS_PROVEN` and `ORKESTRA_UNITS_OUT`, so the engine's own unit proofs keep
   working while both exist.
3. Map the check header: `units:` becomes `--label` (pass it always, since orkatest's
   default label differs per stage), `fingerprint: [git]` becomes
   `--seal git`, `cache_across:` becomes `--across`, `ignores_linguist_generated:` becomes
   `--ignore-generated`.
4. Delete from Orkestra: `src/recording-hook.ts`, `src/recording-vitest.ts`,
   `src/recording/`, `src/check-stages.ts`, the print half of
   `src/workflow/adapters/passes-file.ts`, the recording env in
   `src/workflow/adapters/checks-shell.ts`, and `src/app/proofs.ts`.
5. Sandboxed traks: Orkestra reads print inputs inside a trak's sandbox through
   `Sandboxes.stats`. orkatest matches prints in its own process, which runs inside the
   checkout, so this path is not needed if the store is reachable from the sandbox.

## Left out of v1

- **A publishable build.** The packages run from source with Node's type stripping, which
  Node refuses for files under `node_modules`. Publishing needs an esbuild bundle of the
  CLI, the hook (`recording-hook.mjs`), `vitest-stage.mjs` and `setup.mjs`, and `paths.ts`
  and `plugin.ts` resolving the bundled names.
- **`ork proofs run --skipped <dir>`** has no equivalent. `orkatest proofs fetch` imports
  the records into the local store, and the ordinary run skips on them, but nothing writes
  the list of what was skipped.
- **Tests of the `--select` tables** (`reads:`, `run:<entry>`, `held_back:`). The code is
  ported from Orkestra, but its tests (`test/check-stages-related.test.ts`,
  `test/check-stages-reads.test.ts`) were not.
- **The capped-heap test of the store** (`test/contract/passes-heap.test.ts`).

# oxlint, oxfmt, and what is left after the extraction

Written 2026-11-29, when orkatest was extracted from Orkestra. v1 caches oxlint and oxfmt
only as whole commands: a stage no runner plugin claims is skipped on a tree it already
passed on.

## Can oxlint and oxfmt be cached on the hash of each file?

**oxfmt: yes, cleanly.** Formatting is file-local. A file's result depends on its bytes,
the formatter's configuration, and the formatter's version. A "file-local" plugin could:

1. Ask the tool which files it would check (`oxfmt --check` on the paths the command
   names, or a glob of the extensions it formats).
2. Key each file by `sha(file bytes) + sha(.oxfmtrc.json and any ignore file) + sha(oxfmt
binary)`, kept under `prints/` or a new `files/` directory in the store.
3. Run oxfmt only on the files without a passing key, and record each file that passes.

This is a third plugin shape beside resolvers and runner plugins: it needs no recording
hook, only the list of files and a way to run the tool on some of them. The `RunnerPlugin`
interface would gain a variant, or a `FilePlugin` would sit beside it.

**oxlint: only partly.** Most rules are file-local, but two kinds are not:

- `--type-aware` rules read types from other files through the TypeScript checker, so a
  change to an imported file can change a lint result in a file whose bytes did not move.
  A key of the file's own bytes is unsound here.
- Some import rules cross files without types, such as `import/no-cycle`.

Options, from safest to most useful:

1. Keep the whole-command cache (what v1 does).
2. Unit proofs per file on one tree: run oxlint on the files not proven on this tree, as
   the vitest plugin does. Sound, and it helps only when a run on the same tree was cut
   short.
3. Per-file keys only without `--type-aware` and without cross-file rules, detected from
   the configuration. Sound for that subset; the plugin has to refuse otherwise.
4. Record what the type checker read for each file, as the recording hook does for tests.
   Sound and useful, but oxlint's type-aware mode runs in a Go binary (`tsgolint`), where
   a Node hook sees nothing.

## Switching Orkestra over (not done here)

1. Have Orkestra set `ORKESTRA_STAGES` to the orkatest CLI, so a check script still runs
   `node "$ORKESTRA_STAGES" 'pnpm test'`. Pass `--store .orkestra/.database/orkatest` so
   every trak's worktree shares one store, as Orkestra's passes do today.
2. orkatest already reads `ORKESTRA_PASSED_TREE`, `ORKESTRA_BASE_COMMIT`,
   `ORKESTRA_UNITS_PROVEN` and `ORKESTRA_UNITS_OUT`, so the engine's own unit proofs keep
   working while both exist.
3. Map the check header: `units:` becomes `--label`, `fingerprint: [git]` becomes
   `--seal git`, `cache_across:` becomes `--across`, `ignores_linguist_generated:` becomes
   `--ignore-generated`.
4. Delete from Orkestra: `src/recording-hook.ts`, `src/recording-vitest.ts`,
   `src/recording/`, `src/check-stages.ts`, the print half of
   `src/workflow/adapters/passes-file.ts`, the recording env in
   `src/workflow/adapters/checks-shell.ts`, and `src/app/proofs.ts`.
5. Sandboxed traks: Orkestra reads print inputs inside a trak's sandbox through
   `Sandboxes.stats`. orkatest matches prints in its own process, which runs inside the
   checkout, so this path is not needed if the store is reachable from the sandbox.

## Other things left out of v1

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
- **A way to see why a test file kept no print.** `printOf` returns a reason (`Unsure`) and
  the store drops it. An `--explain` flag that prints each reason would help a person see
  why a file always reruns.

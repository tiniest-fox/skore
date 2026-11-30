# oxlint and oxfmt

**Status, 2026-11-29:** written when orkatest was extracted from Orkestra. Frozen. orkatest
then cached oxlint and oxfmt only as whole commands: a stage no runner plugin claims is
skipped on a tree it already passed on. The deferred oxfmt work is
`notes/todo/oxfmt-per-file.md`.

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

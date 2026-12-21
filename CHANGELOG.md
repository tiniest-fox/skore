# Changelog

What changed in each version of `@tiniestfox/skore`, newest first. `README.md` says how
each part works today.

## Unreleased

Records travel between clones and machines through a git remote, so a sandbox on its own
branch starts from what CI and other machines already proved.

- **`--sync <remote>`** fetches the records a run reads from a git remote before the run,
  and publishes what it keeps to that remote after the run, whatever its exit code. Prints,
  with Stryker's kill and dry-run records, go under `refs/skore/prints/<print key>/<mark>`,
  and unit proofs and passes under `refs/skore/trees/<tree>`. A publish merges what the
  remote held, never forces, and keeps 10 prints per test file. A remote that cannot be
  reached costs at most 10 seconds and one line on stderr, and the run keeps its own exit
  code.
- **`skore.sync`** in the Stryker config names the remote the `skore` reporter publishes the
  mutation run's kill, timeout and dry-run records to when the run ends.
- **A machine with `CI` set skips only on prints such machines made.** Each print records
  it, and a machine with `CI` set fetches only those. A print kept by 0.4.0 counts as made
  without `CI`, so a CI machine that keeps its store between jobs runs such files once more.
- **Breaking: `skore proofs publish | read | fetch` is removed,** with `--prints-from`.
  `--sync` replaces them. The refs under `refs/passes/` they pushed are no longer read.

## 0.4.0 — 2026-12-21

The Stryker plugin reuses more of a mutation run's results, and says why it reran the rest.

- **`skore.root`** names the directory the skore vitest run started in, from the directory
  Stryker runs in. With it, a mutation run in a workspace package reads the prints of a skore
  run started at the workspace's root. Without it, the plugin behaves as before. (#12)
- **A kill is reused while its killers hold.** Each test file that killed the mutant must
  still cover it, with a print whose inputs are unchanged since the kill. Other covering test
  files may come and go, so a kill survives the shifts in per-test coverage that file order
  causes under vitest's `isolate: false`. A kill whose killing tests are in no covering test
  file still needs the exact match of 0.3.0. (#12)
- **Timeouts are reused** under the exact match, where the `skore` reporter is listed in
  `reporters`. The reporter keeps each timeout. The closing line counts reused timeouts:
  `skore: 6 kills and 1 timeout reused, 2 mutants ran`. (#12)
- **`skore.explain`** set to `true` has the `skore` reporter name each mutant that ran, and
  why its result was not reused. (#12)
- **Stryker's dry run is reused per test file.** The dry run runs only the test files whose
  kept part does not stand, and answers for the rest from the store. A part stands while a
  print of its test file holds with every input as it was, and the mutated files it depends
  on are instrumented as they were. An edit renumbers Stryker's mutants, and a kept part
  follows it. Where a test file is reused, every test's time is raised by an estimate of the
  overhead its file did not spend, so no mutant's time limit is shorter than a whole dry run
  would make it. Under vitest's `isolate: false` the dry run runs whole, as before. The closing
  line counts the reuse: `skore: 6 kills reused, 2 mutants ran, dry run reused for 3 of 4 test
files`. (#13)

Kill records kept by 0.3.0 are read as kills, so an upgrade keeps them.

## 0.3.0 — 2026-12-20

- **A Stryker plugin** reuses a killed mutant while the mutated file and the prints of the
  test files covering it are unchanged. It wraps Stryker's vitest runner, and reads the
  prints that the project's own skore vitest run keeps under `skore.label`. Load it from
  `@tiniestfox/skore/stryker.mjs`, and set `testRunner` to `skore` and `coverageAnalysis` to
  `perTest`. (#10)
- **Shell scripts are judged command by command.** An `sh` or `bash` that a test starts,
  through `exec`, `shell:` or `-c`, is judged by each command in its script. So
  `execSync("git init -q", { cwd: tmp })` needs only `--seal git`. A script with a variable,
  a glob, `cd`, an assignment or more than one Node command is still judged as one tool. (#7)

The recording format rose from 2 to 3, so no print kept by 0.2.0 is read.

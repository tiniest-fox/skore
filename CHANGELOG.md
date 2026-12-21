# Changelog

What changed in each version of `@tiniestfox/skore`, newest first. `README.md` says how
each part works today.

## Unreleased

- **Stryker's dry run is reused per test file under vitest's `isolate: false` too**, where
  it ran whole before. An unchanged test file is reused unless a test file that ran before
  it, and reached a mutated file it also loads, has changed. With Stryker's `ignoreStatic`
  on, what a test file reached outside its tests counts too. A partial dry run that errs
  or fails a test is discarded, and the whole dry run runs. Test files that affect each
  other through a global, a callback or a module's variable can still leave a mutant
  reported as survived or uncovered that a whole dry run would have led Stryker to kill.
  The parts 0.4.0 kept count as kept with isolation on, and still answer there.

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

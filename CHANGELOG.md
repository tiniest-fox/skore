# Changelog

What changed in each version of `@tiniestfox/skore`, newest first. `README.md` says how
each part works today.

## Unreleased

- **A test is no longer skipped wrongly when a process it starts reads files where skore cannot
  see them.** A test file now keeps no print when such a process runs vitest, or loads a file of
  the project's own with `--require`, `--loader`, or an `--import` that `NODE_OPTIONS` names
  before skore's hook. The same goes for `module.register` with hooks of the project's own,
  there or in the test's own process. Before, a change to a file only that code read left the
  test skipped. `--explain` names the reason. Files and hooks from an installed package that a
  lockfile covers, such as those of `tsx`, still cost no print; `README.md` says what a print
  can then miss, and how to run `tsx` so that it does not. **Every existing print is
  discarded**, so each test file runs once more on a tree it has not passed on. Stryker's kill,
  timeout and dry-run records, which rest on prints, are made again too.
- **A `--sync` run publishes while it works.** About every 30 seconds, where a test file or an
  unclaimed stage has passed since the last time, it publishes the unit proofs and passes so
  far to `refs/skore/trees/<tree>`. A run on another machine, on exactly the same files, then
  skips what a killed run had published. Before, a killed run shared nothing. Prints are still
  published only after the run.
- **The documentation says what is all or nothing:** a slow test file, and a script that starts
  vitest itself. Split the first, and give skore the `vitest` command in place of the second.
- **A mutation run starts faster.** Every print names Node's own binary, over 100 MB, and each
  Stryker process hashed it again for each test file it looked up. Each process now hashes it
  once.

## 0.6.0 — 2026-12-22

- **`--top <n>`** lists, after the run, the `<n>` files the most test files depend on, with
  how many test files depend on each. It counts every test file whose print still holds,
  including the ones the run skipped. Files that every one of them depends on are counted in
  one line rather than listed. (#19)
- **A print made on one machine holds on another under Vitest 5.** Vitest keeps a random token
  for each machine, in `vitest/.vitest-secret-token` under the user's data directory, and
  every print depended on it, so `--sync` shared no print between machines. Prints now leave
  that file out. **Every existing print is discarded**, so each test file runs once more on a
  tree it has not passed on. Stryker's kill, timeout and dry-run records, which rest on
  prints, are made again too. (#21)

## 0.5.0 — 2026-12-22

Records travel between clones and machines through a git remote, so a sandbox on its own
branch starts from what CI and other machines already proved.

- **`--sync <remote>`** fetches the records a run reads from a git remote before the run,
  and publishes what it keeps to that remote after the run, whatever its exit code. Prints,
  with Stryker's kill and dry-run records, go under `refs/skore/prints/<print key>/<mark>`,
  and unit proofs and passes under `refs/skore/trees/<tree>`. A publish merges what the
  remote held, never forces, and keeps 10 prints per test file. A remote that cannot be
  reached costs at most 10 seconds and one line on stderr, and the run keeps its own exit
  code. (#16)
- **`skore.sync`** in the Stryker config names the remote the `skore` reporter publishes the
  mutation run's kill, timeout and dry-run records to when the run ends. (#16)
- **A machine with `CI` set skips only on prints such machines made.** Each print records
  it, and a machine with `CI` set fetches only those. A print kept by 0.4.0 counts as made
  without `CI`, so a CI machine that keeps its store between jobs runs such files once more. (#16)
- **Breaking: `skore proofs publish | read | fetch` is removed,** with `--prints-from`.
  `--sync` replaces them. The refs under `refs/passes/` they pushed are no longer read. (#16)
- **Stryker's dry run is reused per test file under vitest's `isolate: false` too**, where
  it ran whole before. An unchanged test file is reused unless a test file that ran before
  it, and reached a mutated file it also loads, has changed. With Stryker's `ignoreStatic`
  on, what a test file reached outside its tests counts too. A partial dry run that errs
  or fails a test is discarded, and the whole dry run runs. Test files that affect each
  other through a global, a callback or a module's variable can still leave a mutant
  reported as survived or uncovered that a whole dry run would have led Stryker to kill. (#17)
- **A kill depends on the mutation config.** Each kill, timeout and dry-run part is kept
  under a key that holds every file of the config Stryker runs vitest with, byte for byte: the
  Stryker config file, the Vitest config file and every file it imports, and each file its
  `setupFiles` and `globalSetup` name. An edit to any of them reruns every mutant, and
  reverting it finds the earlier results again. Where the plugin cannot read those files, or
  one changed since the run started, it reuses and keeps nothing, and its closing line says why. (#15)
- **`skore.inputs`** lists more files of the mutation config, from the directory Stryker runs
  in. (#15)
- **`skore.env`** names environment variables whose values a kill, a timeout or a dry-run
  part was made under. A run reuses only what was made under the values it has, while still
  reading the prints of the one skore run under `skore.label`. (#15)
- The README gives a pattern for mutation runs over code that caches answers: fix the file
  order, and clear the caches in a setup file or isolate the files that use them. (#15)

The kill, timeout and dry-run records kept by 0.4.0 are not read, so the first mutation run
after the upgrade reruns every mutant and the whole dry run once.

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

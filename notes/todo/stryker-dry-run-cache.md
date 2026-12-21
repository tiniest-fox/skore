# Reuse Stryker's dry run while the prints hold

Before it tests any mutant, Stryker runs the whole suite once with every mutant inactive
(its dry run) to learn each test's time and per-test coverage. On a project with few
mutants that pass dominates: one field run took 1m34s cold and 1m19s with every kill
reused, on 29 mutants. The Stryker plugin's `dryRun` could answer from a kept result while
every covering test file's print holds, and run the suite only where one does not.

Two things make it hard:

- A kept dry run is only correct for the same set of test files. The plugin must know that
  set before vitest collects it, from the project's vitest config, or a new test file is
  missed and its mutants have no coverage.
- Per-test coverage names mutants by Stryker's own ids, which are a count that an edit
  above a mutant renumbers. A kept coverage map must be renamed through each mutant's
  identity (file, mutator, replacement, location and file text), or it covers the wrong
  mutants after any edit.

Under vitest's `isolate: false`, coverage also depends on the order files run in, so a
kept map is only good for the same order.

**Trigger:** a project with the Stryker plugin reports that the dry run, not the mutants,
is most of a run's time once kills and timeouts are reused. Settled by a kept dry-run result
in the store under the prints' key, used only while every test file's print holds.

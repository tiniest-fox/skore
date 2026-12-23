# skore

skore wraps a test command and skips every test file it has already proven. It was
extracted from Orkestra's check caching so it can run without Orkestra: the score the
orchestra plays from, and the score your work has already earned.

```bash
pnpm add -D @tiniestfox/skore # Node 24 or later; vitest 4 or 5 for the vitest plugin; RSpec 3 for the rspec plugin; Stryker 10 for the Stryker plugin
```

```bash
skore -- vitest run          # one command, as words after --
skore 'pnpm test'            # a pnpm script, resolved into its stages
skore 'pnpm lint' 'pnpm test'
```

Run it from the root of the checkout. The first run records; later runs skip.

## What it skips

A test file is skipped in two cases:

| Record           | Kept under                                           | Skips the test file when                        |
| ---------------- | ---------------------------------------------------- | ----------------------------------------------- |
| a **unit proof** | the tree, the label, the platform                    | it passed on this exact tree before             |
| a **print**      | the label, the OS and architecture, the sealed tools | nothing it depended on has changed, on any tree |

A unit proof is kept the moment its test file passes, so a run that fails, times out or is
killed keeps every test file it proved, and the next run on the same tree skips them.

A stage that no runner plugin claims, such as `oxlint` or `tsc`, is skipped whole when it
passed on this exact tree before (a **pass**).

Both are all or nothing. A run killed partway through one starts it again from the beginning:

- **A test file** counts only once every test in it has finished and none failed. Split a slow
  test file into several, so less of it is lost.
- **A script that starts vitest itself**, or a command such as `npx vitest`, is a stage no
  plugin claims: one pass covers all its tests, and any change to the tree runs them all. Give
  skore the `vitest` command directly, as `skore -- vitest run` or as a pnpm script that starts
  with `vitest`.

The **tree** is the checkout's files as `git write-tree` would hash them: committed or
not, untracked included, ignored files left out.

A **print** is made by the recording hook, which loads into every Node process of the run
through `NODE_OPTIONS=--import`. For each test file, it records every file the test read,
every module it loaded and which of its functions ran, and every process it started.
Where one process runs several test files in turn, as vitest does under `isolate: false`,
each file's print also holds everything the files before it in that process read, loaded
and ran, since it may depend on what they left behind. A later run skips the test file
while every input still matches:

- A file read or loaded as data must have the same bytes.
- A source file may change only inside the body of a function the test never called.
  An arrow's body that is one expression counts while the edit leaves it one expression.
- A barrel file (only `export … from` lines) may gain names.

A test file the hook cannot account for keeps no print, so it runs again on any changed
tree; its unit proof still skips it on the same tree. That includes a test that writes into
the project, starts a tool that is not sealed (`--seal`), or opens a network connection.
An `sh` or `bash` the test starts, through `exec`, `shell:` or `-c`, is judged by each
command in its script, so `execSync("git init -q", { cwd: tmp })` needs only `--seal git`. A
script with a variable, a glob, `cd`, an assignment or more than one Node command in it, or
any other shell, is judged as one tool: `sh` through `exec` or `shell:`, and the shell's own
name through `-c`.

A Node process the test starts records what it reads itself, but some code runs where the
hook cannot see its reads. A test file keeps no print when a process it starts:

- runs vitest, as `vitest run` or through `startVitest`;
- starts a worker thread;
- loads a file with `--require` or `--loader`, or with an `--import` that `NODE_OPTIONS`
  names before the hook's own;
- calls `module.register`, which counts in the test file's own process and in vitest's main
  process too.

The last two cost no print where the file or the hooks come from an installed package that a
lockfile covers, as those of `tsx` do. The print then assumes that the package is what the
lockfile says, and does not record what the package reads of the project that early. So a
test that runs `tsx main.ts` can be skipped wrongly after a change to a `tsconfig.json`, or
to a file one extends, except the `tsconfig.json` in the directory vitest runs in, which every
print names. Run `node --import tsx main.ts` instead, and the print names those files.

The hook does not record environment variables, the clock or randomness, so a test whose
result depends on one of them can be skipped wrongly. It also leaves out one file: the random
token Vitest 5 keeps for each machine, `vitest/.vitest-secret-token` under the user's data
directory, which would stop a print from holding on another machine.

To see why a test file ran, and why it keeps no print, add `--explain`:

```
Why each test file ran:
  b.test.js — its print no longer held: b.js changed; a print is kept
  d.test.js — it had no print; no print kept: called `writeFileSync` on /repo/out.txt
```

To see which files the most test files depend on, add `--top <n>`. Here is the end of a run
with `--top 2`:

```
Files the most test files depend on, of 18 test files with a print:
  19 files are behind all 18 test files
  5  packages/stryker/package.json
  4  packages/core/src/recording/allowance.ts
```

The list comes after the `--explain` report. It counts every test file under the run's labels
whose print holds once the run ends, whether the test file ran or was skipped, so a test file
with no print is missing from it; RSpec spec files never have one. A file counts where a test
file depends on its contents, so a fixture a test reads can appear. A file under
`node_modules` or outside the directory the run starts in never does, and a test file does not
count toward itself. Files behind every counted test file are counted in the second line and
not listed. Files with equal counts are in path order.

The pass line says how many skipped files only a print vouched for:
`✓ pnpm test — test files: 1 ran, 2 already proven (2 by print)`.

Some inputs can only be assumed, such as "the installed packages are what the lockfile
says". A print names each assumption it relies on, and a machine where `CI` is set uses no
print that names one. Such a machine also uses only prints that a machine with `CI` set made:
each print records which kind of machine made it, and a print without that record counts as
made where `CI` was not set.

## Options

```
--label <name>         what units and prints are kept under (default: the stage's own label)
--explain              after the run, say why each test file that ran had to
--top <n>              after the run, list the <n> files the most test files depend on
--seal <tool>          a tool a test may run in a directory it made and still be printed; repeatable
--no-prints            record nothing, and skip on no print
--no-units             keep no unit proofs
--no-pass-cache        run every unclaimed stage, even on a tree it passed on
--across platform|os   what unit proofs and passes may cross (default: platform)
--ignore-generated     leave out of the tree the files .gitattributes marks linguist-generated
--related              run only the test files related to what changed since the last pass
--select <file>        the project's reads: and held_back: tables, for --related
--since-tree <tree>    measure change from this tree (default: the last pass here)
--base <commit>        the commit the branch was cut from
--parallel             start consecutive unclaimed stages together
--keep-going           run every claimed stage after a failure
--store <dir>          where records are kept (default: <git common dir>/skore)
--sync <remote>        fetch records from this git remote before the run, and publish them to it during and after
```

Each claimed stage keeps its records under a **label**. By default the label is the plugin,
the directory the stage runs in, and the stage's command less its reporters and shard. So a
file proven by `vitest run --project unit` is not skipped by `vitest run -c other.config.ts`.
Give two commands the same `--label` to let them share records on purpose.

The default store is inside the repository's git directory, so every worktree of the
repository shares it and nothing needs to be ignored. Outside git, it is
`node_modules/.cache/skore`.

`--related` measures change from the last time the same run passed in this checkout, or
from `--since-tree`. Where it has neither, it measures from `--base`, the commit the branch
was cut from: by default the merge-base with `origin/HEAD`, else `origin/main`, else `main`.
`skore changed` prints the files `--related` counts as changed, one per line, and runs
nothing. It takes `--select`, `--since-tree` and `--base`, but no command; without
`--since-tree` it measures from `--base`.

```bash
skore changed --base origin/main
```

## Sharing records

The store is shared only by the worktrees of one clone. To share records between clones
and machines, such as CI, sandboxes and other laptops, name a git remote in the committed
test command:

```bash
skore --sync origin 'pnpm test'
```

Before the run, skore fetches from the remote the prints under the run's labels, and the
unit proofs and passes of the tree it is about to run. After the run, whatever its exit
code, it publishes what it kept: the merge of what the remote held and what the store
holds. So a branch in a fresh sandbox skips every test file its changes did not reach, on
the prints CI made on `main`, and a tree that already ran somewhere skips whole. Syncing is
off without `--sync`.

skore also publishes during the run: about every 30 seconds, where a test file or an
unclaimed stage has passed since the last time, it publishes the unit proofs and passes so
far. So where a run is killed, even by force, a run on another machine skips what the killed one
had published, on exactly the same files. Prints are published only after the run, so a killed
run shares none, and a tree with any change starts without them.

The records travel as git refs, each a commit pushed without force:

| Ref                                       | What it holds                                                                          |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| `refs/skore/prints/<print key>/trusting`  | prints made where `CI` is not set, their texts, and Stryker's kill and dry-run records |
| `refs/skore/prints/<print key>/skeptical` | the same, made where `CI` is set                                                       |
| `refs/skore/trees/<tree>`                 | the unit proofs and passes of one tree                                                 |

A machine where `CI` is set fetches only `skeptical` prints, so a print made on a laptop,
perhaps by a skore under development, never decides what CI skips. Unit proofs and passes
carry no mark: a machine where `CI` is set skips on the tree ref that a laptop on the same
platform published for the same tree. The mark guards against accidents only: anyone who can
push to the remote can write either ref.

A print ref keeps the 10 prints of each test file most recently published; a print counts as
published again whenever a publishing run makes it or skips on it. Tree refs are never
trimmed. Where another machine pushed first, the publish fetches again, merges, and pushes
once more; if that fails too, it gives up until the next run.

Syncing never fails a run. Each git call is given 10 seconds, so a remote that cannot be
reached as the run starts costs at most that. The run says so in one line on stderr, and ends
with its own exit code. A run that could not fetch does not publish either, and a run outside
git does neither.

A publish during the run holds up no test. If one fails, skore publishes no more until the run
ends, then tries once more, and says that it did not sync only if that fails too. A remote that
stops answering during the run can delay its end by 10 seconds twice: for a publish in progress,
and for the last one.

```
skore: did not sync with origin: git ls-remote took longer than 10s
```

A print is used only on a machine with the same OS and architecture, and a unit proof only
on the same platform (or the same OS, under `--across os`), so records from a macOS laptop
skip nothing on a Linux runner.

## Stryker

The Stryker plugin reuses a killed or timed-out mutant's result while nothing that result
depends on has changed, and runs in Stryker's dry run only the test files a change reached, so
a mutation run on changed files runs only what it has to. It wraps Stryker's vitest runner,
and reads the prints that the project's own skore vitest run keeps:

```bash
skore --label unit -- vitest run # from the directory Stryker runs in, or the one skore.root names
npx stryker run
```

```json
{
  "plugins": ["@stryker-mutator/vitest-runner", "@tiniestfox/skore/stryker.mjs"],
  "testRunner": "skore",
  "coverageAnalysis": "perTest",
  "reporters": ["clear-text", "skore"],
  "skore": { "label": "unit" }
}
```

A kill is reused while every test file that killed the mutant (its **killers**) still holds:

- Stryker's per-test coverage says each killer still reaches the mutant. Other covering test
  files may come and go: only a killer vouches for the kill, so a test file that asserts
  nothing cannot carry forward a kill another file made.
- Each killer has a print holding now that it also had at the kill, and every input of that
  print — every module the test loaded and every file it read — is byte for byte what it was
  at the kill. A print's allowances for edits inside uncalled functions and for barrels gaining
  names do not apply here: a mutant can send a test into code the unmutated run never called.
- The mutated file is unchanged since the kill, and since Stryker read it as the run started.
  So any edit to a file, a comment included, reruns every mutant in it, and every mutant a
  killer that loads it reaches.

A timeout names no killer, and neither does a kill whose killing tests are in no covering
test file, such as a failure at the level of a suite. Those are reused only under the exact
match: the test files covering the mutant now are exactly the ones that covered it then, and
each has a print and inputs as they were. A reused timeout is not waited out again. Stryker's
main process times a mutant out by ending its worker, so the `skore` reporter keeps each
timeout, and timeouts are reused only where that reporter is listed.

Two gaps remain:

- A module or file that only the mutated code loads or reads, and the unmutated run never
  did, is in no print, so a change to it alone does not rerun the mutant.
- Under vitest's `isolate: false`, one worker runs several test files in turn. A killer's
  print holds everything the files before it in that worker read, loaded and ran, but a kill
  can still depend on state another covering file left behind in a way no print records,
  and that file may since have changed or stopped covering the mutant.

Under `isolate: false`, Stryker's per-test coverage also shifts with the order the files run
in: a test file can reach a mutant only because a file before it in the same worker loaded
the module. Adding a test file can reorder the files after it, and change which files reach
each mutant. The killers-only rule lets a kill survive that while its killers still reach
the mutant; a timeout, under the exact match, runs again.

A print says nothing of the config Stryker runs vitest with, since the skore run loaded its
own. So every kill, timeout and dry-run part also depends on the **mutation config**, each
file of it byte for byte:

- the Stryker config file;
- the Vitest config file each vitest project was loaded from, as `vitest.configFile` names
  it, and every file that config imports, as Vite records them;
- each file its `setupFiles` and `globalSetup` name;
- each file `skore.inputs` lists, from the directory Stryker runs in: anything else the run
  depends on, such as a fixture a setup file reads.

An edit to any of them reruns every mutant and the whole dry run, and reverting the edit
finds the earlier results again. Where the plugin cannot read one of those files, one of
them changed since the run started, or the Vitest instance does not name them, it reuses and
keeps nothing, runs the whole dry run, and its closing line says why.

The plugin follows no file past that list. An option given on Stryker's command line rather
than in its config file, a file a JavaScript Stryker config imports, and a file a setup file
imports are not part of the mutation config, so an edit to one reuses the earlier results:
list such a file in `skore.inputs`, and keep such an option in the Stryker config file.

skore records no environment variable. Where one changes what the tests do, as a level that
picks how many cases run, name it in `skore.env`:
`"skore": { "label": "unit", "env": ["TEST_LEVEL"] }`. A kill, a timeout or a dry-run part is then reused only by a run where
each named variable has the value it had, and an unset variable differs from an empty one.
The prints still come from the one skore run under `skore.label`, so a mutation run at
`TEST_LEVEL=standard` and one at `quick` read the same prints and keep their results apart.

Order matters most for code that caches answers in a module, such as a rule that memoizes a
time-zone offset: the first test to call it fills the cache and reaches the mutant, and every
later test reads the cache. Fix the order of the files with a vitest `sequence.sequencer`
whose `sort` orders them by path. Then, in a setup file, clear those caches before each test
file, or run the files that use them in a vitest project with `isolate: true`. The setup
file is part of the mutation config, so an edit to it reruns what it could affect.

Everything else runs: survivors, mutants no test reaches, new mutants, and static mutants,
which Stryker gives no per-test coverage. So does every mutant of a run without
`skore.label`, with a `coverageAnalysis` other than `perTest`, or whose mutation config the
plugin cannot read, and its whole dry run.
Stryker's own `--incremental` settles results before the plugin sees them, so the plugin
cannot vouch for those.

Before it tests any mutant, Stryker runs every test once with no mutant active (its **dry
run**) to learn each test's time and the mutants it reaches. The plugin runs in it only the
test files whose kept part does not stand, and answers for the rest from the store. A test
file's part stands while one of its prints holds with every input byte for byte as it was
when the part was kept, and each mutated file that print names, or that the file's tests
reach, is instrumented as it was. Stryker numbers mutants across every file it mutates, so
an edit to one file renumbers the mutants of every file after it: a kept part names each
mutant by its file and its place among that file's mutants, and takes the file's numbers in
this run. A test file added since the last skore run has no print, so it runs.

Under vitest's `isolate: false`, one process runs the test files in turn, so what a test
file reaches also depends on the files before it: where one filled a cache, a later one
takes the answer and never reaches the code that computes it. There a kept part also
remembers each test file that ran before it in that dry run and reached a mutated file its
own prints name, and it stands only while each of those still has a print it had then, with
every input as it was. A part kept with isolation on is never reused with it off, nor the
reverse. If any vitest project sets `isolate: false`, the whole run counts as not isolated.
A print made under `isolate: false` also names everything the files before it in skore's own
worker loaded, so an edit to one test file reruns the files that followed it there too.

With `isolate: false` and Stryker's `ignoreStatic` on, a kept part also depends on each
earlier test file that may have reached such a mutated file outside a test, from a
`beforeAll` or as the test file loads: Stryker then ignores a mutant only such code reaches,
so a reused part could hide a kill. Stryker does not say which test file reached it, so
every earlier test file counts whose prints name that mutated file, or that has no print. So
fewer test files are reused with `ignoreStatic` on.

A test file that runs without the reused ones before it can fail for want of what they leave
behind. Where a partial dry run errs or has a failing test, the plugin discards it and runs
the whole dry run; both count toward Stryker's `dryRunTimeoutMinutes`.

One gap is left there: test files can also affect each other through state the plugin does
not see, such as a callback, a global or a module's variable one of them sets. A test file
that runs without a reused one before it, or is reused after one that changed, can then be
given less coverage than a whole dry run gives it, and a mutant be reported as survived or
uncovered that a whole dry run would have led Stryker to kill.

Stryker gives each mutant a time limit that includes the dry run's overhead: its wall time
less every test's own time. A reused test file's time counts without the file running, which
would shrink that overhead toward none, and every limit with it. So where it reuses any test
file, the plugin estimates a whole dry run's overhead from what each kept part measured, and
adds it to every test's time. Under `isolate: false`, where most of the overhead is paid
once a process, that estimate is the sum of the overhead of each distinct run that a used
part came from, each counted once. A limit then errs long, which costs only waiting on a
mutant that hangs.

Stryker's static coverage, the mutants a module reaches as it loads, is not split by test
file: each kept part holds the static coverage of the whole run that kept it, and the plugin
takes the union. A stale entry has Stryker run a mutant as static, against every test, where
it would otherwise have been left as uncovered. With `ignoreStatic` on, Stryker reports that
mutant as ignored instead.

The dry run runs whole, and nothing of it is kept, for a project whose Vitest instance or
instrumented files the plugin cannot read, or whose mutated files are not in the directory
the plugin takes as Stryker's.

Kill, timeout and dry-run records are kept in the store under a key made of the prints' key,
the mutation config and the `skore.env` values, so every worktree with the same config shares
them, and `skore --sync` carries them in the print ref. With `skore.sync`, the `skore`
reporter publishes them to that remote when the run ends, so a later `skore --sync` run on
another machine fetches them with the prints.

| Option          | What it is                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------- |
| `skore.label`   | the label of the skore vitest run                                                             |
| `skore.seal`    | the tools that run's `--seal` names                                                           |
| `skore.store`   | that run's `--store`, from `skore.root`                                                       |
| `skore.root`    | the directory that run started in, from the directory Stryker runs in (default: the same one) |
| `skore.explain` | `true` to have the `skore` reporter say why each mutant that ran was not reused               |
| `skore.sync`    | the git remote the `skore` reporter publishes the run's records to when it ends               |
| `skore.env`     | the environment variables whose values a kill, a timeout or a dry-run part was made under     |
| `skore.inputs`  | more files of the mutation config, from the directory Stryker runs in                         |

skore names test files from the directory its run starts in, and Stryker from the directory
it runs in. Where they differ, as when the skore run starts at a workspace's root and Stryker
runs in one of its packages, no print matches until `skore.root` names the skore run's
directory: `"skore": { "label": "unit", "root": "../.." }` in `packages/domain`. A mutant's
record is then kept under its file's name from that directory too, though `skore.explain` still
names mutated files from Stryker's.

The `skore` reporter prints one line at the end of the run:
`skore: 6 kills and 1 timeout reused, 2 mutants ran, dry run reused for 3 of 4 test files`.
Where no kill or timeout was reused, it adds why,
when it knows: no `skore.label`, no per-test coverage, a mutation config it cannot read, or
no print under the label holding.
With `skore.explain`, it then names each mutant that ran and why its result was not reused,
from the store as it stood before the first mutant ran:

```
Why each mutant ran:
  src/add.js:2 a - b — test/adds.test.js, which killed it, no longer covers it
  src/math.js:3 1 - 2 — a static mutant, which Stryker gives no per-test coverage
  src/math.js:9 {} — no print of test/quad.test.js holds with every input byte for byte as it was at the kill
```

## Packages

npm has one package, `@tiniestfox/skore`, with no dependencies: a bundle of the five workspace
packages below, and the rspec plugin's Ruby file beside it. In this repository they are kept
apart:

| Package          | Contents                                                                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@skore/core`    | the recording hook, prints, the store and its sync with a remote, keys, the tree hash, sessions, and the plugin interfaces. No runtime dependencies.                                                        |
| `@skore/vitest`  | the vitest runner plugin: its setup file, the process that runs vitest through its Node API, the failure report, and `--related` selection.                                                                 |
| `@skore/rspec`   | the RSpec runner plugin, and `rspec-units.rb`, the file it has the project's RSpec require. Unit proofs only.                                                                                               |
| `@skore/stryker` | the Stryker plugins, shipped as `stryker.mjs`: the `skore` test runner, which wraps the project's vitest runner and reuses kills, timeouts and the dry run, and the `skore` reporter, which keeps timeouts. |
| `skore`          | the CLI: the pnpm resolver, unclaimed stages, and the run loop.                                                                                                                                             |

There are two kinds of plugin:

- A **resolver** expands one command into stages, as the pnpm resolver turns `pnpm test`
  into the parts of that script.
- A **runner plugin** claims a stage it can run test file by test file. Where its runner is
  Node, it declares a `HookProfile`, which tells the recording hook which processes are its
  runner and its workers. A plugin whose runner is not Node declares none, and keeps unit
  proofs only.

The rspec plugin claims `rspec` and `bundle exec rspec`, and has RSpec require
`rspec-units.rb` through `SPEC_OPTS`. That file takes the proven spec files out of RSpec's
`files_to_run`, ends the process before any spec file loads when every one is proven, and
records each spec file the moment every example RSpec ran in it has passed. RSpec runs in
Ruby, where the recording hook cannot load, so the plugin keeps no prints, and a Ruby project
still needs Node 24 to run skore.

## With Orkestra

skore is the stage runner, recording hook and unit proofs that Orkestra is moving out of
its engine, so a project installs them and its lockfile pins them. It reads Orkestra's
`ORKESTRA_PASSED_TREE`, `ORKESTRA_BASE_COMMIT`, `ORKESTRA_UNITS_PROVEN` and
`ORKESTRA_UNITS_OUT` when they are set, so a check script can call it in place of the
engine's runner. Like the engine's runner, it writes each test file to `ORKESTRA_UNITS_OUT`
as the file passes, so a check the engine kills keeps what it proved.
`notes/2026-11/orkestra-adopts-orkatest.md` lists the steps; the notes written before the
rename call skore by its working name, orkatest.

## Development

```bash
pnpm install
bundle install   # the rspec gem, for the rspec flow tests
pnpm verify      # fmt:check, check, lint, knip, test
```

`pnpm verify` runs its stages through this checkout's own skore, with `--sync origin`, so it
skips what another machine already proved, and publishes what it proves to the public
repository. That includes paths under your home directory, and the text of source files you
have not pushed. Without push access it only fetches, and says in one line that it did not
sync. `pnpm verify:full` runs everything, without skore.

Node 24 or later, and Ruby with the `rspec` gem that the `Gemfile` pins: the rspec flow
tests run the `rspec` on `PATH`, and fail without one. `mise.toml` names the versions CI
uses, and `mise run install` runs both installs. The packages run from source with Node's
type stripping, so there is no build step for development.

`pnpm build` bundles the published package into `packages/cli/dist/`, and `pnpm
test:packed` packs it, installs it into a project of its own, and runs the flow tests
against that install, with two of the Stryker flows. It builds every time, and runs the rest
through skore as `pnpm verify` does; `pnpm test:packed:full` does it all without skore, with
every Stryker flow. On GitHub, a pull request runs
`pnpm verify` and `pnpm test:packed` with a token that can only fetch records. A push to
`main` and the release run the `:full` scripts.

To release, raise the version in `packages/cli/package.json`, turn `CHANGELOG.md`'s
`Unreleased` heading into `<version> — <date>`, commit, and push a tag `v<version>`. The
`release` workflow runs the checks again and stages the version on npm. It goes live once a
maintainer approves it: `npm stage list`, then `npm stage approve <id>`.

## Site

`site/` is the one-page site at https://skore.tiniestfox.com: a reference to using skore,
organized by task, in plain HTML and CSS, outside the pnpm workspace, with no build step.
It serves the same content as plain text at `/llms.txt`. `site/index.html` and
`site/llms.txt` are both written by hand and say the same things in the same order, so a
change to one is made to the other. Plugins, the Orkestra variables and development stay in
this README.

`site/Dockerfile` serves it with nginx. It builds from the repository root, so `.git` is in
the context, and writes the commit it was built from to `/health` as `{"commit":"<sha>"}`.
Where the context has no usable `.git`, as in a git worktree, the commit is `unknown`.

```bash
docker build -f site/Dockerfile -t skore-site . && docker run --rm -p 8080:80 skore-site
```

Dokploy builds and serves it, set up once by hand:

1. Create an application from the GitHub repository `tiniest-fox/skore`, branch `main`.
2. Set the build type to Dockerfile, the Dockerfile path to `site/Dockerfile`, and the
   Docker context path to `.`.

   > **Warning:** Dokploy saves the build-type fields only through the Save button of the
   > build-type section itself. If Docker Context Path is left empty, Dokploy uses `site/` as
   > the build context, and the build fails with `"/.git": not found` and
   > `transferring context: 2B`.

3. Turn on automatic deploy, so every push to `main` deploys, whatever it changed.
4. Add the domain `skore.tiniestfox.com` on container port 80, with HTTPS.
5. Point a DNS record for `skore.tiniestfox.com` at the Dokploy server.

Under Orkestra, two conditions follow a merge:

| Condition   | Script                          | Met once                                                              |
| ----------- | ------------------------------- | --------------------------------------------------------------------- |
| `deployed`  | `.orkestra/deploy.sh`           | the commit the site's `/health` reports contains the merge            |
| `published` | `.orkestra/checks/published.sh` | the merge is in the release tag of the version npm serves as `latest` |

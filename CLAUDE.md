# CLAUDE.md

skore wraps a test command and skips every test file it has already proven. It was
extracted from Orkestra (`tiniest-fox/orkestra`), which still keeps its own copy of the
same code. `README.md` says what it does; read it first.

## Before you finish

**`pnpm verify` must pass with zero warnings.** It is `fmt:check → check → lint → knip →
test`. Nothing is complete until it has been run — not paraphrased, not assumed. A change
to a path, an import of a dependency, or `build.ts` also runs `pnpm test:packed`. Under
Orkestra, the `verify` check (`.orkestra/checks/verify.sh`) runs both.

**Both run through this checkout's own skore, with `--sync origin`.** They skip what this or
another machine already proved, and publish what they prove to the public repository: paths
under your home directory, and the text of source files you have not pushed. `pnpm
verify:full` and `pnpm test:packed:full` run everything, without skore, and publish nothing.
`pnpm test:packed` leaves out all but two of the Stryker flows, so a fault only the packed
Stryker plugin has can first show in `pnpm test:packed:full`: run that after a change to how
the plugin is bundled.
On GitHub, pull requests run the first pair and only fetch; `main` and the release run the
`:full` pair, so a file skore wrongly skipped shows there.

**Never change `../orkestra` from here.** A change Orkestra needs is its own piece of work
in that repository.

## The code

| Package            | Where it runs                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `packages/core`    | the CLI process, except `src/hook/`, which runs inside every Node process of the project's test run  |
| `packages/vitest`  | the CLI process, except `src/setup.ts` and `src/vitest-stage.ts`, which run in the project's vitest  |
| `packages/rspec`   | the CLI process, except `src/rspec-units.rb`, which runs inside the project's RSpec, in Ruby         |
| `packages/stryker` | the project's Stryker: its own process and each test runner worker, from wherever skore is installed |
| `packages/cli`     | the CLI process                                                                                      |

**Code that runs inside the project's processes imports nothing of ours.** The hook and
the vitest setup file load into a project whose `node_modules` has no `@skore/*`, so an
import there breaks every run. oxlint enforces this, as it enforces that
`packages/core/src/recording/` touches neither the file system nor child processes. A new
directory inherits none of those rules: add its own to `.oxlintrc.json`. The Stryker plugin
loads into the project's Stryker as one bundle, `@skore/core` and `@stryker-mutator/api`
inside it, and imports the project's `@stryker-mutator/vitest-runner` from the project at run
time; oxlint keeps every other package out of it. Nothing checks
`packages/rspec/src/rspec-units.rb`, which runs in the project's Ruby: it requires nothing,
and uses only what RSpec has already loaded.

**The packages run from source with Node's type stripping; npm gets a bundle.** Imports
name `.ts` files, and only erasable TypeScript works, which `erasableSyntaxOnly` checks.
`packages/cli/build.ts` bundles every file a run hands to another process into
`packages/cli/dist/`, and copies `rspec-units.rb` there as it is. A new such file needs an
entry there, and a path chosen by `import.meta.url`'s extension, as
`packages/core/src/paths.ts` does: from a bundle, a `.ts` path is a file the package does
not ship. A file that is not TypeScript keeps its name in both places. `pnpm test:packed` is what catches it.

**Raise `RECORDING_FORMAT` (`packages/core/src/recording/types.ts`) whenever the hook
starts accepting something it used to doubt, or doubting something it used to accept.** A
print is trusted on any tree, so a print made under a looser rule must never be read by a
stricter one. Leaving out a file of skore's own does not count.

**Changing how a label is built (`packages/cli/src/label.ts`) discards every record kept
under the old labels.** Say so in the change. So does renaming a ref of the shared store, or
changing what its tree holds (`packages/core/src/sync.ts`), for every machine that syncs
with a remote: a ref under an old name is never read again, and nothing removes it.

**Changing how the Stryker plugin's record key is made (`packages/stryker/src/config.ts`)
discards every kill, timeout and dry-run record kept under the old key.** Say so in
`CHANGELOG.md`. Something new a kill depends on, beyond its prints and its mutated file,
goes into that key, not into the record.

**`site/` is not a package.** It is the one-page site at `https://skore.tiniestfox.com`:
plain HTML and CSS, outside the pnpm workspace, so `pnpm verify` checks only its formatting.
`index.html` and `llms.txt` hold the same reference in the same order, written by hand:
change both together, and check each claim against `packages/`, not against `README.md`.
Its `Dockerfile` builds from the repository root and stamps the commit into `/health`,
which `.orkestra/deploy.sh` reads. Keep it free of a build tool and of dependencies.

## Documents

**The root is kept true; `notes/` is a snapshot.**

|                   |                                                                             |                           |
| ----------------- | --------------------------------------------------------------------------- | ------------------------- |
| `README.md`       | what this is, its options, and its plugin shapes                            | **reference** — kept true |
| `CLAUDE.md`       | this file: what to know before changing anything                            | **reference** — kept true |
| `CHANGELOG.md`    | what each version changed for users, and what is still unreleased           | **reference** — kept true |
| `notes/todo/*`    | what we deferred, one file per entry, and the trigger that settles each one | **working** — a queue     |
| `notes/YYYY-MM/*` | design work, and why it went the way it did                                 | **working** — frozen      |

A dated note is never edited; read its status line rather than assuming it describes the
code. The notes of 2026-11 call skore by its working name, orkatest. Kept-true prose may cite a dated note, never a `todo/` entry, because an entry is
deleted the day its work lands.

## Rules mostly nothing checks for you

**Build only what was asked, at the smallest size that works.**

- A fix adjacent to the work is new work. Put it in `notes/todo/` with the trigger that
  would settle it, and leave it.
- **Stop and get explicit sign-off before adding** a dependency, a directory, a committed
  script, a gate, a config file, or an abstraction nobody asked for.
- **Change the thing, fix the sentence in the same change.** `README.md` and this file
  describe what exists today.

**Never weaken a rule to make code pass.** The lint config and the tsconfig flags are
Orkestra's, and each exists because of a specific failure. If one seems wrong, say so and
leave it in place.

**Write American spelling** in code, prose and messages.

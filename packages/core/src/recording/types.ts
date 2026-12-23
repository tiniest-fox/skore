// types: what the recording hook writes while a test runner runs, and what the store
// keeps of it — a print of each test file it recorded surely.
//
// The hook writes JSON into the directory `SKORE_RECORDING_DIR` names, and the store
// reads it back with the decoders in `decode.ts`. A field one side adds and the other does
// not know is a file that fails to decode, which the store reads as unsure.
//
// Nothing here imports anything at runtime, so the hook may import the values below.

/**
 * One fact about one path, as the hook saw it once the test file had finished.
 *
 * - `content` — the sha-256 of the file's bytes, `absent`, or `dir`
 * - `listing` — the sha-256 of a directory's sorted entry names, `absent` or `notdir`
 * - `kind` — `file`, `dir`, `other` or `absent`, for a `stat` or an existence check
 *
 * The store computes the same value for the same path in a later checkout, with the same
 * function (`factValueWith` in `facts.ts`); the two agreeing is what an input being
 * unchanged means.
 */
export const FACETS = ["content", "listing", "kind"] as const
export type Facet = (typeof FACETS)[number]

export interface Fact {
  readonly path: string
  readonly facet: Facet
  readonly value: string
}

/**
 * A script V8 ran in the test file's process.
 *
 * `fresh` is a script parsed after the process claimed its first test file, so every call
 * to its functions happened on behalf of that file or one after it in the same process. A
 * script that was already loaded keeps whatever its earlier calls left behind, so only its
 * whole text can stand for it.
 *
 * `generated` is the sha-256 of the text V8 compiled, kept under `scripts/` beside the
 * manifest, and `uncalled` the `[start, end)` offsets in that text of every function V8
 * counted no call to since the first claim. Both are only on a fresh script. `id` is V8's
 * id for a fresh script in its process: a later recording of the same process that
 * carries the script again carries it under the same `id`, and replaces the entry.
 */
export interface Script {
  readonly path: string
  readonly fresh: boolean
  readonly id?: string
  readonly generated?: string
  readonly uncalled?: readonly (readonly [number, number])[]
}

/**
 * The doubts a trusting machine accepts, each a promise about the machine that no
 * recording can check. A recording that leaned on one names it, and its print counts only
 * on a machine that accepts every name the print carries — see `trustsOn`.
 *
 * - `gitconfig` — a `git config --global` read answers what it answered before: the
 *   global file, or under a runner that pins `GIT_CONFIG_GLOBAL`, nothing
 * - `lockfile` — what a package manager installed is its lockfile: a native addon's own
 *   reads, those of an installed `--require` file or of `module.register` hooks, a
 *   dependency's directory linked or copied whole, and in a print every file under
 *   `node_modules/.pnpm/`, are the lockfile's bytes — except in the print a `file:` or
 *   `link:` dependency's entry and `.pnpm/node_modules/`, whose bytes it does not pin
 * - `ps` — `ps` reports processes, never files, so its binary is all of it that can change
 * - `tmpdir` — a write anywhere under `os.tmpdir()` belongs to the test, not only one
 *   inside a directory it made
 *
 * The floor every machine accepts is never named: that the clock, the environment and
 * randomness do not matter, that Node is its binary, and that the kernel and libc stay
 * the same.
 */
export const ASSUMPTIONS = ["gitconfig", "lockfile", "ps", "tmpdir"] as const
export type Assumption = (typeof ASSUMPTIONS)[number]

/**
 * The rules the hook records by, as a number in every print key. **Raise it whenever the
 * hook starts doubting or assuming something it used to let pass**: a print made under
 * the looser rules carries nothing that says so, and without a new key a doubting run
 * would still skip on it. A print under an old number is never read again.
 */
export const RECORDING_FORMAT = 5

/** The files a package manager reads its whole install from, in the order it prefers. */
export const LOCKFILES = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
] as const

/**
 * One test file's recording. `runner` is the pid of the runner process that ran it, whose
 * own recording covers the configuration every test file shares. `unsure` is the first
 * thing the hook could not account for, and a unit with one is never skipped. `assumes`
 * is every assumption it leaned on instead. `addons` is every native addon its process
 * loaded, whose own reads no hook sees; each is also a `content` fact.
 *
 * A process that runs more than one test file writes one recording for each, and each
 * test file depends on everything the files before it in that process did. So a recording
 * names the one its process wrote before it in `after`, by its file name in the same
 * directory, and carries only the scripts and facts that one did not: the test file's
 * whole recording is the chain joined, as `joined` in `print.ts` joins it. `unsure`,
 * `assumes` and `addons` are whole in every recording.
 */
export interface UnitRecording {
  readonly kind: "unit"
  readonly test: string
  readonly runner: number
  readonly after?: string
  readonly unsure?: string
  readonly assumes?: readonly Assumption[]
  readonly addons?: readonly string[]
  readonly scripts: readonly Script[]
  readonly facts: readonly Fact[]
}

/** What the runner process itself loaded and read: its configuration, plugins and code. */
export interface RunnerRecording {
  readonly kind: "runner"
  readonly pid: number
  readonly unsure?: string
  readonly facts: readonly Fact[]
}

export type Recording = UnitRecording | RunnerRecording

/**
 * A source file whose text may differ from the recorded one and still match: every edit
 * has to fall inside the body of a function that was never called, as `[start, end)`
 * offsets in the recorded text — inside the braces of a block body in `allowed`, or over
 * an arrow's expression body in `expressions`. The recorded text is kept by `sha`.
 *
 * `expressions` is a field of its own so that a skore which does not know it reads past
 * it, and holds such an edit to the stricter rule: the file changed.
 */
export interface Code {
  readonly _tag: "Code"
  readonly path: string
  readonly sha: string
  readonly allowed: readonly (readonly [number, number])[]
  readonly expressions?: readonly (readonly [number, number])[]
}

/**
 * A barrel — top level only `export { … } from` and `export type { … } from` — whose text
 * may grow names and still match: see `barrelGrows`. `loaded` is every source in the
 * checkout the test ran, which a new block's source may be one of. The recorded text is
 * kept by `sha`.
 */
export interface Barrel {
  readonly _tag: "Barrel"
  readonly path: string
  readonly sha: string
  readonly loaded: readonly string[]
}

export interface Exact extends Fact {
  readonly _tag: "Exact"
}

export type Input = Exact | Code | Barrel

/**
 * Which kind of machine made a print: one that trusts what a print assumes, or a skeptical
 * one, where `CI` is set — see `trustsOn`. A skeptical machine skips only on a print a
 * skeptical machine made, so a print made by a skore under test on a laptop never decides
 * what CI runs. The mark guards against accidents only: anyone can write it.
 */
export const MARKS = ["trusting", "skeptical"] as const
export type Mark = (typeof MARKS)[number]

/**
 * What a test file's last pass depended on. A path inside the checkout is relative to
 * it, so a print made in one worktree is checked against another's files. `assumes` is
 * what its recording leaned on, which a machine has to accept to skip on it. `made` is
 * set where a skeptical machine made it; a print without it counts as a trusting
 * machine's, which is the weaker claim, so a print kept before the mark is read as one.
 */
export interface Print {
  readonly unit: string
  readonly inputs: readonly Input[]
  readonly assumes?: readonly Assumption[]
  readonly made?: "skeptical"
}

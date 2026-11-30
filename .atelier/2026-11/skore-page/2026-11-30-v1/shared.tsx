/**
 * The page's copy, and nothing else.
 *
 * This round asks how the page should be organized and what it leads with. The
 * facts are held constant: every direction says all of what is below, in its own
 * order and its own voice. Layout, type and color belong to each design.
 *
 * Every fact here is true of skore on 2026-11-30 (README.md, and the merge that
 * keeps each test file's unit proof the moment it passes). A direction may
 * reword a sentence to fit its voice, but it may not add a claim that is not
 * here, nor drop one.
 */

export const PITCH = 'skore wraps a test command and skips every test file it has already proven.'

export const INSTALL = {
  command: 'pnpm add -D @tiniestfox/skore',
  needs: 'Node 24 or later. The vitest plugin needs vitest 4 or 5.',
}

export const USE = {
  commands: [
    { cmd: "skore 'pnpm test'", note: 'a pnpm script, resolved into its stages' },
    { cmd: 'skore -- vitest run', note: 'one command, as words after --' },
    { cmd: "skore 'pnpm lint' 'pnpm test'", note: 'several commands, in order' },
  ],
  where: 'Run it from the root of the checkout. The first run records; later runs skip.',
}

/** The three kinds of record. `when` is the condition under which it skips. */
export const RECORDS = [
  {
    name: 'unit proof',
    skips: 'a test file',
    when: 'it passed on this exact tree before.',
    kept: 'Kept the moment the file passes, so a run that fails, times out or is killed keeps every file it proved.',
  },
  {
    name: 'print',
    skips: 'a test file',
    when: 'nothing it depended on has changed, on any tree.',
    kept: 'Made by a hook that records every file the test read, every function it called and every process it started.',
  },
  {
    name: 'pass',
    skips: 'a whole stage no plugin runs file by file, such as oxlint or tsc',
    when: 'it passed on this exact tree before.',
    kept: 'Kept when the stage passes.',
  },
] as const

/** What a print allows to change, and still skip. */
export const PRINT_RULES = [
  'A file read or loaded as data must have the same bytes.',
  'A source file may change only inside the body of a function the test never called.',
  'A barrel file (only export … from lines) may gain names.',
]

/** The newest behavior: unit proofs are kept as each file passes. */
export const KILLED = {
  headline: 'A killed run keeps what it proved.',
  body: 'skore keeps each test file’s unit proof the moment that file passes. A run that fails, times out or is killed keeps every file it already proved, and the next run on the same tree skips them.',
}

/** The limits, said plainly. These are claims, not footnotes. */
export const LIMITS = {
  alwaysRuns:
    'A test file the hook cannot account for always runs: one that writes into the project, starts a tool that is not sealed with --seal, or opens a network connection.',
  blind:
    'The hook does not record environment variables, the clock or randomness. A test whose result depends on one of them can be skipped wrongly.',
  assumptions:
    'Some inputs can only be assumed, such as “the installed packages are what the lockfile says”. A print names each assumption it relies on, and a machine where CI is set uses no print that names one.',
}

export const CI = {
  body: 'Records stay on the machine that made them. Publish them with the commit, and fetch them on CI before the run, so CI skips what a laptop proved.',
  commands: [
    { cmd: "skore proofs publish 'pnpm test'", note: 'after the commit; refuses while anything is uncommitted' },
    { cmd: "skore proofs fetch --prints-from <head tree> 'pnpm test'", note: 'on CI' },
    { cmd: "skore 'pnpm test'", note: 'on CI, after the fetch' },
  ],
  caveat: 'A record is used only on a machine with the same OS and architecture, so records from a macOS laptop skip nothing on a Linux runner.',
}

export const EXPLAIN = {
  intro: 'Add --explain to see why each test file that ran had to.',
  output: [
    'Why each test file ran:',
    '  b.test.js — its print no longer held: b.js changed; a print is kept',
    '  d.test.js — it had no print; no print kept: called `writeFileSync` on /repo/out.txt',
  ],
}

/**
 * A terminal session, in skore's real output format
 * (packages/vitest/src/vitest-stage.ts, packages/cli/src/run.ts).
 * The numbers are invented but consistent: 42 test files in the project.
 */
export const SESSION = [
  {
    step: 'The first run records.',
    lines: ["$ skore 'pnpm lint' 'pnpm test'", '✓ oxlint', '✓ vitest run — test files: 42 ran, 0 already proven'],
  },
  {
    step: 'Nothing changed, so nothing runs.',
    lines: [
      "$ skore 'pnpm lint' 'pnpm test'",
      '✓ oxlint — passed on this tree before',
      '✓ vitest run — test files: 0 ran, 42 already proven',
    ],
  },
  {
    step: 'You change one function. Only the tests that called it run.',
    lines: [
      "$ skore 'pnpm lint' 'pnpm test'",
      '✓ oxlint',
      '✓ vitest run — test files: 3 ran, 39 already proven (39 by print)',
    ],
  },
  {
    step: 'On a fresh checkout, a run is killed after 17 files pass. The next run starts where it stopped.',
    lines: [
      "$ skore 'pnpm test'",
      '^C',
      "$ skore 'pnpm test'",
      '✓ vitest run — test files: 25 ran, 17 already proven',
    ],
  },
]

export const LINKS = [
  { label: 'GitHub', href: 'https://github.com/tiniest-fox/skore' },
  { label: 'npm', href: 'https://www.npmjs.com/package/@tiniestfox/skore' },
  { label: 'README', href: 'https://github.com/tiniest-fox/skore#readme' },
]

/** System-safe stacks. The real site loads no webfont, and these resolve without one. */
export const FACES = {
  system: `system-ui, -apple-system, 'Segoe UI', sans-serif`,
  grotesque: `'Helvetica Neue', 'Arial Nova', 'Nimbus Sans', Arial, sans-serif`,
  transitional: `Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif`,
  oldStyle: `'Iowan Old Style', 'Palatino Linotype', Palatino, P052, Georgia, serif`,
  mono: `ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace`,
}

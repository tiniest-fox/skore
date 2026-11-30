/**
 * Round 2: the page as a one-page reference for agents or humans.
 *
 * Held constant across the three directions:
 *   - the look: Terminal First as the person saved it in v1 (slate ground, white
 *     ink, grotesque prose, tinted terminal blocks at radius 4, no ~/project line),
 *     with the favicon's red-orange as the one accent. `LOOK`, `Term`, `TextPanel`.
 *   - the facts: everything a user of skore needs, below. A direction may reword a
 *     sentence for its structure but may add no claim and drop none.
 *
 * What differs is how the reference is ordered and grouped, and so what its
 * /llms.txt reads like. Each design builds its own llms.txt text from these facts
 * and shows it in `TextPanel` beside the page.
 *
 * Sources: README.md, packages/cli/src/options.ts (USAGE), packages/cli/src/main.ts,
 * packages/cli/src/proofs.ts, packages/vitest/src/vitest-stage.ts, on 2026-11-30.
 */
import type { CSSProperties, ReactNode } from 'react'

/* ------------------------------------------------------------------ the look */

export const LOOK = {
  ground: '#11151a', // v1 saved: slate
  ink: '#ffffff', // v1 saved
  dim: '#a9b0b8', // secondary prose; 8.6:1 on ground
  faint: '#8a929b', // rules, labels, terminal comments; 5.2:1 on the block tint
  block: '#1a2027', // terminal tint
  rule: '#2a313a',
  accent: '#f07a52', // the favicon's red-orange, dark-tab value; 6.3:1 on ground
  prose: `'Helvetica Neue', 'Arial Nova', 'Nimbus Sans', Arial, sans-serif`, // v1 saved: grotesque
  mono: `ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace`,
  radius: 4,
}

/** The favicon as picked: Proven, red-orange, square plate. Inline, for the masthead. */
export function Mark({ size = 24 }: { size?: number }) {
  const ink = '#000000'
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill={LOOK.accent} />
      <g transform="translate(16 16) scale(0.72) translate(-16 -16)" stroke={ink} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M3.5 8l3 3 5.5-6" />
        <path d="M17 8.5H28.5" />
        <path d="M3.5 16l3 3 5.5-6" />
        <path d="M17 16.5H28.5" />
        <path d="M17 24.5H28.5" opacity="0.45" />
      </g>
      <circle cx="7.5" cy="24.5" r="1.9" fill={ink} opacity="0.45" transform="translate(16 16) scale(0.72) translate(-16 -16)" />
    </svg>
  )
}

/**
 * A terminal block. Lines starting `$ ` are commands (the $ in the accent), lines
 * starting `# ` are comments (faint). Everything else is output. Lines wrap with a
 * hanging indent rather than scroll, so nothing is cut off at 390px.
 */
export function Term({ lines, size = 14, style }: { lines: readonly string[]; size?: number; style?: CSSProperties }) {
  return (
    <pre
      data-atelier="term"
      style={{
        margin: 0,
        background: LOOK.block,
        borderRadius: LOOK.radius,
        padding: '12px 14px',
        fontFamily: LOOK.mono,
        fontSize: size,
        lineHeight: 1.55,
        color: LOOK.ink,
        ...style,
      }}
    >
      {lines.map((l, i) => {
        const line = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', paddingLeft: '2ch', textIndent: '-2ch' } as const
        if (l.startsWith('$ '))
          return (
            <div key={i} style={line}>
              <span style={{ color: LOOK.accent }}>$</span>
              {l.slice(1)}
            </div>
          )
        if (l.startsWith('# '))
          return (
            <div key={i} style={{ ...line, color: LOOK.faint }}>
              {l}
            </div>
          )
        return (
          <div key={i} style={line}>
            {l}
          </div>
        )
      })}
    </pre>
  )
}

/** The /llms.txt the direction implies, shown as served: plain text, nothing styled. */
export function TextPanel({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <aside data-atelier="llms" style={{ fontFamily: LOOK.mono, fontSize: 12, lineHeight: 1.5, color: LOOK.dim }}>
      <div style={{ color: LOOK.faint, marginBottom: 8 }}>GET /llms.txt · text/plain · {text.length.toLocaleString('en-US')} chars</div>
      {children}
      <pre style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</pre>
    </aside>
  )
}

/* ------------------------------------------------------------------ the facts */

export const PITCH = 'skore wraps a test command and skips every test file it has already proven.'
export const ORIGIN =
  'It was extracted from Orkestra’s check caching so it can run without Orkestra: the score the orchestra plays from, and the score your work has already earned.'

export const INSTALL = {
  command: 'pnpm add -D @tiniestfox/skore',
  needs: ['Node 24 or later.', 'The vitest plugin needs vitest 4 or 5.'],
  package: 'npm has one package, @tiniestfox/skore, with no dependencies.',
}

export const SYNOPSIS = [
  'skore [options] <command>…',
  'skore [options] -- <word>…',
  'skore changed [--select <file>] [--since-tree <tree>] [--base <commit>]',
  'skore proofs publish|read|fetch [options] <command>…',
]

export const COMMANDS = [
  { cmd: "skore 'pnpm test'", what: 'a pnpm script, resolved into its stages' },
  { cmd: 'skore -- vitest run', what: 'one command, as words after --' },
  { cmd: "skore 'pnpm lint' 'pnpm test'", what: 'several commands, run in order' },
]

export const WHERE = 'Run it from the root of the checkout. The first run records; later runs skip.'

/** How a command becomes stages, and which stages skore can skip file by file. */
export const STAGES = {
  resolver: 'A resolver expands one command into stages: the pnpm resolver turns pnpm test into the parts of that script.',
  claimed: 'A runner plugin claims a stage it can run test file by test file. The vitest plugin claims vitest.',
  unclaimed: 'A stage no plugin claims, such as oxlint or tsc, runs whole, and is skipped whole when it passed on this exact tree before.',
}

export const RECORDS = [
  {
    name: 'unit proof',
    keptUnder: 'the tree, the label, the platform',
    skips: 'a test file',
    when: 'it passed on this exact tree before',
    note: 'Kept the moment its test file passes, so a run that fails, times out or is killed keeps every file it proved, and the next run on the same tree skips them.',
  },
  {
    name: 'print',
    keptUnder: 'the label, the OS and architecture, the sealed tools',
    skips: 'a test file',
    when: 'nothing it depended on has changed, on any tree',
    note: 'Made by the recording hook, which loads into every Node process of the run through NODE_OPTIONS=--import and records every file the test read, every module it loaded and which of its functions ran, and every process it started.',
  },
  {
    name: 'pass',
    keptUnder: 'the tree, the stage’s directory and command, the platform',
    skips: 'a whole stage no plugin claims',
    when: 'it passed on this exact tree before',
    note: 'Kept when the stage passes.',
  },
] as const

export const TREE =
  'The tree is the checkout’s files as git write-tree would hash them: committed or not, untracked included, ignored files left out.'

export const PRINT_RULES = [
  'A file read or loaded as data must have the same bytes.',
  'A source file may change only inside the body of a function the test never called.',
  'A barrel file (only export … from lines) may gain names.',
]

export const LABEL = {
  what: 'Each claimed stage keeps its records under a label.',
  default: 'By default the label is the plugin, the directory the stage runs in, and the stage’s command less its reporters and shard.',
  example: 'So a file proven by vitest run --project unit is not skipped by vitest run -c other.config.ts. Give two commands the same --label to let them share records on purpose.',
}

export const STORE =
  'The default store is <git common dir>/skore, inside the repository’s git directory, so every worktree of the repository shares it and nothing needs to be ignored. Outside git, it is node_modules/.cache/skore.'

/** Output formats, verbatim from the source. */
export const OUTPUT = {
  claimed: '✓ <command> — test files: <N> ran, <M> already proven (<K> by print)',
  claimedNote: 'The parenthesis appears only when some skipped files were vouched for by a print alone.',
  passSkipped: '✓ <command> — passed on this tree before',
  unclaimedPassed: '✓ <command>',
  explainHeader: 'Why each test file ran:',
}

export type Option = {
  flag: string
  arg?: string
  default?: string
  what: string
  more?: string
  example: readonly string[]
}

/** Every option of a run. Order follows USAGE in packages/cli/src/options.ts. */
export const OPTIONS: readonly Option[] = [
  {
    flag: '--label',
    arg: '<name>',
    default: 'the stage’s own label',
    what: 'what unit proofs and prints are kept under',
    more: 'Two commands given the same label share their records.',
    example: ["$ skore --label unit 'pnpm test:unit'"],
  },
  {
    flag: '--seal',
    arg: '<tool>',
    what: 'a tool a test may run in a directory it made, and still be printed',
    more: 'Repeatable. A sealed tool must run in a directory the test made. A test that starts other tools may keep no print; --explain says when.',
    example: ["$ skore --seal git 'pnpm test'"],
  },
  {
    flag: '--explain',
    what: 'after the run, say why each test file that ran had to',
    example: [
      "$ skore --explain 'pnpm test'",
      'Why each test file ran:',
      '  b.test.js — its print no longer held: b.js changed; a print is kept',
      '  d.test.js — it had no print; no print kept: called `writeFileSync` on /repo/out.txt',
    ],
  },
  {
    flag: '--no-prints',
    what: 'record nothing, and skip on no print',
    more: 'Unit proofs still skip on the same tree.',
    example: ["$ skore --no-prints 'pnpm test'"],
  },
  {
    flag: '--no-units',
    what: 'keep no unit proofs, and skip on none',
    example: ["$ skore --no-units 'pnpm test'"],
  },
  {
    flag: '--no-pass-cache',
    what: 'run every unclaimed stage, even on a tree it passed on',
    example: ["$ skore --no-pass-cache 'pnpm lint'"],
  },
  {
    flag: '--across',
    arg: 'platform|os',
    default: 'platform',
    what: 'what unit proofs and passes may cross',
    example: ["$ skore --across os 'pnpm test'"],
  },
  {
    flag: '--ignore-generated',
    what: 'leave out of the tree the files .gitattributes marks linguist-generated',
    example: ["$ skore --ignore-generated 'pnpm test'"],
  },
  {
    flag: '--related',
    what: 'run only the test files related to what changed since the last pass',
    example: ["$ skore --related 'pnpm test'"],
  },
  {
    flag: '--select',
    arg: '<file>',
    what: 'the project’s reads: and held_back: tables, for --related',
    more: 'Refused without --related.',
    example: ["$ skore --related --select <file> 'pnpm test'"],
  },
  {
    flag: '--since-tree',
    arg: '<tree>',
    default: 'for a run, the last pass here',
    what: 'measure change from this tree, for --related and skore changed',
    example: ["$ skore --related --since-tree <tree> 'pnpm test'"],
  },
  {
    flag: '--base',
    arg: '<commit>',
    default: 'the merge-base with origin/HEAD, else origin/main, else main',
    what: 'the commit the branch was cut from, for --related and skore changed',
    example: ["$ skore --related --base origin/main 'pnpm test'"],
  },
  {
    flag: '--parallel',
    what: 'start consecutive unclaimed stages together',
    example: ["$ skore --parallel 'pnpm lint' 'pnpm typecheck' 'pnpm test'"],
  },
  {
    flag: '--keep-going',
    what: 'run every claimed stage after a failure',
    example: ["$ skore --keep-going 'pnpm test:unit' 'pnpm test:e2e'"],
  },
  {
    flag: '--store',
    arg: '<dir>',
    default: '<git common dir>/skore (outside git, node_modules/.cache/skore)',
    what: 'where records are kept',
    example: ["$ skore --store /tmp/skore 'pnpm test'"],
  },
]

export const CHANGED = {
  synopsis: 'skore changed [--select <file>] [--since-tree <tree>] [--base <commit>]',
  what: 'Print the files that changed since --since-tree, or else since the commit the branch was cut from (--base), one per line. It takes no command.',
  example: ['$ skore changed --base origin/main'],
}

export const CI = {
  why: 'Records stay on the machine that made them. To let CI skip what a laptop proved, publish them with the commit and fetch them on CI before the run.',
  steps: [
    { cmd: "skore proofs publish 'pnpm test'", where: 'after the commit' },
    { cmd: "skore proofs fetch --prints-from <head tree> 'pnpm test'", where: 'on CI' },
    { cmd: "skore 'pnpm test'", where: 'on CI, after the fetch' },
  ],
  rules: [
    'Each proofs command takes the run’s command, so it finds the records under the same labels.',
    'publish refuses while anything is uncommitted, and pushes to origin under refs/passes/<HEAD^{tree}>.',
    'read prints the unit proofs published for HEAD’s tree, for this run’s labels and this machine’s platform.',
    'fetch --prints-from <tree> takes the prints from that tree, such as the pull request’s head, rather than from HEAD’s.',
    'A print is used only on a machine with the same OS and architecture, and a unit proof only on the same platform (or the same OS, under --across os), so records from a macOS laptop skip nothing on a Linux runner.',
  ],
}

export const LIMITS = [
  {
    name: 'It prints nothing it cannot account for.',
    body: 'A test file the hook cannot account for keeps no print, so it runs again on any changed tree: one that writes into the project, starts a tool that is not sealed, or opens a network connection. Its unit proof still skips it on the same tree.',
  },
  {
    name: 'It does not see environment variables, the clock or randomness.',
    body: 'The hook does not record them, so a test whose result depends on one of them can be skipped wrongly.',
  },
  {
    name: 'Some inputs are only assumed.',
    body: 'Such as “the installed packages are what the lockfile says”. A print names each assumption it relies on, and a machine where CI is set uses no print that names one.',
  },
]

/** One worked session, in skore's real output format. 42 test files. */
export const SESSION = [
  { say: 'The first run records.', lines: ["$ skore 'pnpm lint' 'pnpm test'", '✓ oxlint', '✓ vitest run — test files: 42 ran, 0 already proven'] },
  { say: 'Nothing changed, so nothing runs.', lines: ["$ skore 'pnpm lint' 'pnpm test'", '✓ oxlint — passed on this tree before', '✓ vitest run — test files: 0 ran, 42 already proven'] },
  { say: 'One function changed. Only the tests that called it run.', lines: ["$ skore 'pnpm lint' 'pnpm test'", '✓ oxlint', '✓ vitest run — test files: 3 ran, 39 already proven (39 by print)'] },
  { say: 'On a fresh checkout, a run is killed after 17 files pass. The next run starts where it stopped.', lines: ["$ skore 'pnpm test'", '^C', "$ skore 'pnpm test'", '✓ vitest run — test files: 25 ran, 17 already proven'] },
]

export const LINKS = [
  { label: 'GitHub', href: 'https://github.com/tiniest-fox/skore' },
  { label: 'npm', href: 'https://www.npmjs.com/package/@tiniestfox/skore' },
  { label: 'README', href: 'https://github.com/tiniest-fox/skore#readme' },
  { label: 'llms.txt', href: '/llms.txt' },
]

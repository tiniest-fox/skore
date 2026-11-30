import { defineControls, defineMeta, type Props } from 'atelier'
import { Fragment, type ReactNode } from 'react'
import {
  CHANGED,
  CI,
  COMMANDS,
  INSTALL,
  LABEL,
  LIMITS,
  LINKS,
  LOOK,
  Mark,
  OPTIONS,
  ORIGIN,
  OUTPUT,
  PITCH,
  PRINT_RULES,
  RECORDS,
  SESSION,
  STAGES,
  STORE,
  SYNOPSIS,
  TREE,
  Term,
  TextPanel,
  WHERE,
  type Option,
} from './shared'

/**
 * By Task — skore's one-page reference, ordered by what the reader is trying to do.
 *
 * Order: masthead, glossary, seven tasks (run it, why a file ran, share with CI, related
 * tests, labels, recording off, when it can be wrong), then every option A to Z. The
 * llms.txt is built from the same blocks, in the same order, so page and text never drift.
 *
 * What moves between widths (real width media queries, inside the design's own iframe):
 *   >= 1100px  three columns: the task index (sticky), the page, and the llms.txt panel
 *              (sticky, scrolls on its own) when llms = beside.
 *   760-1099   two columns: the index stays sticky; "beside" falls back to below the page.
 *   < 760px    one column: the desk index is hidden and a collapsed "Tasks" disclosure
 *              sits under the masthead; the llms.txt panel always goes below; the options
 *              index and each task's option table stack flag over description.
 */

export const meta = defineMeta({
  name: 'By Task',
  claim: 'Organized by what you are trying to do',
  why: 'Run it, find out why a file ran, share proofs with CI, run only related tests, keep two commands’ records apart or together, turn recording off — each task gives the command, its output and the options it uses, between a short glossary at the top and an alphabetical options index at the end. The records model is spread across tasks, and an agent after one option such as --across has to go through the index.',
})

export const controls = defineControls({
  index: { type: 'toggle', default: true, label: 'Task index', hint: 'Sticky beside the page on desk, a collapsed disclosure on phone.' },
  glossary: {
    type: 'enum',
    options: { top: 'top', inline: 'inline' },
    default: 'top',
    hint: 'All terms before the first task, or each term at the head of the task that first needs it. llms.txt keeps it first either way.',
  },
  taskOptions: {
    type: 'enum',
    options: { table: 'table', footer: 'footer' },
    default: 'table',
    label: 'Options per task',
    hint: 'How each task lists the options it uses: a small table, or one footer line linking into the index.',
  },
  llms: {
    type: 'enum',
    options: { beside: 'beside', below: 'below', off: 'off' },
    default: 'beside',
    state: true,
    label: 'llms.txt',
    hint: 'Beside falls back to below under 1100px.',
  },
})

/* ------------------------------------------------------------------ content model */

/** One block of a task. The page and llms.txt both render from these. */
type Block = { h: string } | { p: string } | { term: readonly string[] } | { list: readonly string[] }

type Task = { id: string; title: string; goal: string; options: readonly string[]; blocks: readonly Block[] }

const opt = (flag: string): Option => {
  const o = OPTIONS.find((x) => x.flag === flag)
  if (!o) throw new Error(`no option ${flag}`)
  return o
}
const head = (flag: string) => {
  const o = opt(flag)
  return o.arg ? `${o.flag} ${o.arg}` : o.flag
}
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + '.'

const [UNIT, PRINT, PASS] = RECORDS

type Gloss = { id: string; term: string; def: string; task: string }

const GLOSSARY: readonly Gloss[] = [
  { id: 'g-tree', term: 'tree', def: TREE, task: 'run' },
  { id: 'g-stage', term: 'stage', def: STAGES.resolver, task: 'run' },
  { id: 'g-claimed', term: 'claimed stage', def: `${STAGES.claimed} ${STAGES.unclaimed}`, task: 'run' },
  { id: 'g-unit', term: UNIT.name, def: `Skips ${UNIT.skips} when ${UNIT.when}. Kept under ${UNIT.keptUnder}.`, task: 'run' },
  { id: 'g-pass', term: PASS.name, def: `Skips ${PASS.skips} when ${PASS.when}. Kept under ${PASS.keptUnder}.`, task: 'run' },
  { id: 'g-print', term: PRINT.name, def: `Skips ${PRINT.skips} when ${PRINT.when}. Kept under ${PRINT.keptUnder}.`, task: 'why' },
  { id: 'g-sealed', term: 'sealed tool', def: `${sentence(opt('--seal').what)} (\`--seal\`).`, task: 'why' },
  { id: 'g-label', term: 'label', def: `${LABEL.what} ${LABEL.default}`, task: 'labels' },
  { id: 'g-store', term: 'store', def: STORE, task: 'labels' },
]

const TASKS: readonly Task[] = [
  {
    id: 'run',
    title: 'Run it',
    goal: 'Install it, wrap the test command, and read what it prints.',
    options: ['--parallel', '--keep-going', '--ignore-generated'],
    blocks: [
      { h: 'Install' },
      { term: [`$ ${INSTALL.command}`] },
      { list: [...INSTALL.needs, INSTALL.package] },
      { h: 'Wrap the command' },
      { p: WHERE },
      { term: COMMANDS.flatMap((c) => [`# ${c.what}`, `$ ${c.cmd}`]) },
      { p: 'The whole synopsis:' },
      { term: SYNOPSIS },
      { h: 'What it runs' },
      { p: STAGES.resolver },
      { p: STAGES.claimed },
      { p: STAGES.unclaimed },
      { h: 'What it prints' },
      { term: [`# a claimed stage`, OUTPUT.claimed, `# an unclaimed stage, skipped`, OUTPUT.passSkipped, `# an unclaimed stage, run and passed`, OUTPUT.unclaimedPassed] },
      { p: OUTPUT.claimedNote },
      { h: 'A session' },
      ...SESSION.flatMap((s): Block[] => [{ p: s.say }, { term: s.lines }]),
      { h: 'What it keeps' },
      { p: `A test file that passes keeps a ${UNIT.name}, under ${UNIT.keptUnder}. ${UNIT.note}` },
      { p: `A stage no plugin claims keeps a ${PASS.name}, under ${PASS.keptUnder}. ${PASS.note} It skips ${PASS.skips} when ${PASS.when}.` },
      { p: TREE },
      { p: `\`--ignore-generated\`: ${opt('--ignore-generated').what}.` },
      { term: opt('--ignore-generated').example },
      { h: 'Several commands' },
      { p: `Commands run in order. \`--parallel\`: ${opt('--parallel').what}. \`--keep-going\`: ${opt('--keep-going').what}.` },
      { term: [...opt('--parallel').example, ...opt('--keep-going').example] },
    ],
  },
  {
    id: 'why',
    title: 'Find out why a file ran',
    goal: 'Ask which test files ran, and why each one had to.',
    options: ['--explain', '--seal'],
    blocks: [
      { term: opt('--explain').example },
      { p: `\`--explain\`: ${opt('--explain').what}. The report starts \`${OUTPUT.explainHeader}\`, one line per file.` },
      { h: 'What a print is' },
      { p: `A ${PRINT.name} skips ${PRINT.skips} when ${PRINT.when}. It is kept under ${PRINT.keptUnder}. ${PRINT.note}` },
      { p: 'A print still holds when:' },
      { list: PRINT_RULES },
      { p: 'The report above shows both ways a file runs: a print that no longer held, and a file that had none.' },
      { h: 'Tests that start tools' },
      { p: `\`--seal <tool>\`: ${opt('--seal').what}. ${opt('--seal').more}` },
      { term: opt('--seal').example },
    ],
  },
  {
    id: 'ci',
    title: 'Share proofs with CI',
    goal: 'Let CI skip what a laptop already proved.',
    options: ['--across'],
    blocks: [
      { p: CI.why },
      { term: CI.steps.flatMap((s) => [`# ${s.where}`, `$ ${s.cmd}`]) },
      { list: CI.rules },
      { h: 'Across platforms' },
      { p: `Unit proofs and passes are kept under the platform. \`--across platform|os\`: ${opt('--across').what}. The default is ${opt('--across').default}.` },
      { term: opt('--across').example },
    ],
  },
  {
    id: 'related',
    title: 'Run only the related tests',
    goal: 'Run the test files related to what changed, not all of them.',
    options: ['--related', '--select', '--since-tree', '--base'],
    blocks: [
      { term: opt('--related').example },
      { p: `\`--related\`: ${opt('--related').what}.` },
      { p: `\`--since-tree <tree>\`: ${opt('--since-tree').what}; by default, ${opt('--since-tree').default}. \`--base <commit>\`: ${opt('--base').what}.` },
      { term: [...opt('--since-tree').example, ...opt('--base').example] },
      { p: `\`--select <file>\`: ${opt('--select').what}. ${opt('--select').more}` },
      { term: opt('--select').example },
      { h: 'See what changed' },
      { term: [CHANGED.synopsis] },
      { p: CHANGED.what },
      { term: CHANGED.example },
    ],
  },
  {
    id: 'labels',
    title: 'Keep two commands’ records apart, or together',
    goal: 'Decide which runs may skip on each other’s records.',
    options: ['--label', '--store'],
    blocks: [
      { p: `${LABEL.what} ${LABEL.default}` },
      { p: LABEL.example },
      { p: `\`--label <name>\`: ${opt('--label').what}; by default, ${opt('--label').default}. ${opt('--label').more}` },
      { term: opt('--label').example },
      { h: 'Where records are kept' },
      { p: STORE },
      { p: `\`--store <dir>\`: ${opt('--store').what}.` },
      { term: opt('--store').example },
    ],
  },
  {
    id: 'off',
    title: 'Turn recording off',
    goal: 'Keep fewer records, or none, for a run.',
    options: ['--no-prints', '--no-units', '--no-pass-cache'],
    blocks: ['--no-prints', '--no-units', '--no-pass-cache'].flatMap((f): Block[] => {
      const o = opt(f)
      return [{ p: `\`${f}\`: ${o.what}.${o.more ? ` ${o.more}` : ''}` }, { term: o.example }]
    }),
  },
  {
    id: 'limits',
    title: 'Know when it can be wrong',
    goal: 'What skore cannot see, and what it does about it.',
    options: ['--seal'],
    blocks: [
      ...LIMITS.flatMap((l): Block[] => [{ h: l.name }, { p: l.body }]),
      { p: `A tool given \`--seal\` may run in a directory the test made, and the test is still printed.` },
    ],
  },
]

const ALPHA = [...OPTIONS].sort((a, b) => a.flag.localeCompare(b.flag))
const tasksFor = (flag: string) => TASKS.filter((t) => t.options.includes(flag))

/* ------------------------------------------------------------------ llms.txt */

function blockText(b: Block): string {
  if ('h' in b) return `### ${b.h}`
  if ('p' in b) return b.p
  if ('list' in b) return b.list.map((x) => `- ${x}`).join('\n')
  return b.term.map((l) => `    ${l}`).join('\n')
}

const LLMS = [
  `# skore`,
  `> ${PITCH}`,
  ORIGIN,
  LINKS.map((l) => `- ${l.label}: ${l.href}`).join('\n'),
  `Tasks: ${TASKS.map((t, i) => `${i + 1}. ${t.title}`).join(' · ')}. Every option, A to Z, is at the end.`,
  `## Glossary`,
  GLOSSARY.map((g) => `- ${g.term}: ${g.def}`).join('\n'),
  ...TASKS.flatMap((t, i) => [
    `## ${i + 1}. ${t.title}`,
    t.goal,
    ...t.blocks.map(blockText),
    `Options: ${t.options.map(head).join(', ')}`,
  ]),
  `## Options, A to Z`,
  ALPHA.map((o) =>
    [
      `${head(o.flag)}`,
      `    ${sentence(o.what)}${o.more ? ` ${o.more}` : ''}`,
      `    default: ${o.default ?? '—'}`,
      `    task: ${tasksFor(o.flag)
        .map((t) => t.title)
        .join('; ')}`,
    ].join('\n'),
  ).join('\n\n'),
].join('\n\n')

/* ------------------------------------------------------------------ rendering */

/** Backtick spans become code; option names inside them link to the index. */
function Rich({ text }: { text: string }) {
  const parts = text.split('`')
  return (
    <>
      {parts.map((s, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{s}</Fragment>
        const flag = s.split(' ')[0]
        const known = OPTIONS.some((o) => o.flag === flag)
        const code = <code className="bt-code">{s}</code>
        return known ? (
          <a key={i} href={`#opt${flag.slice(1)}`} className="bt-optlink">
            {code}
          </a>
        ) : (
          <Fragment key={i}>{code}</Fragment>
        )
      })}
    </>
  )
}

function BlockView({ b }: { b: Block }) {
  if ('h' in b) return <h3 className="bt-h3">{b.h}</h3>
  if ('p' in b)
    return (
      <p className="bt-p">
        <Rich text={b.p} />
      </p>
    )
  if ('list' in b)
    return (
      <ul className="bt-ul">
        {b.list.map((x) => (
          <li key={x}>
            <Rich text={x} />
          </li>
        ))}
      </ul>
    )
  return <Term lines={b.term} size={13} />
}

function Terms({ items }: { items: readonly Gloss[] }) {
  return (
    <dl className="bt-dl">
      {items.map((g) => (
        <div key={g.id} id={g.id} className="bt-dlrow">
          <dt>{g.term}</dt>
          <dd>
            <Rich text={g.def} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function TaskOptions({ flags, mode }: { flags: readonly string[]; mode: string }) {
  if (mode === 'footer')
    return (
      <p className="bt-optfoot" data-atelier="task-options">
        Options used here:{' '}
        {flags.map((f, i) => (
          <Fragment key={f}>
            {i > 0 && ', '}
            <a href={`#opt${f.slice(1)}`} className="bt-optlink">
              <code className="bt-code">{head(f)}</code>
            </a>
          </Fragment>
        ))}
      </p>
    )
  return (
    <div className="bt-opttable" data-atelier="task-options" role="table" aria-label="Options used here">
      {flags.map((f) => (
        <div key={f} className="bt-optrow" role="row">
          <a role="cell" href={`#opt${f.slice(1)}`} className="bt-optlink">
            <code className="bt-code">{head(f)}</code>
          </a>
          <span role="cell">{opt(f).what}</span>
        </div>
      ))}
    </div>
  )
}

function IndexList() {
  return (
    <ol className="bt-index">
      <li>
        <a href="#glossary">Glossary</a>
      </li>
      {TASKS.map((t, i) => (
        <li key={t.id}>
          <a href={`#${t.id}`}>
            <span className="bt-num">{i + 1}</span>
            {t.title}
          </a>
        </li>
      ))}
      <li>
        <a href="#options">Options, A to Z</a>
      </li>
    </ol>
  )
}

function css(index: boolean, llms: string) {
  const beside = llms === 'beside'
  const below = llms === 'below'
  const side = 'minmax(300px, 360px)'
  const nav = '180px'
  const desk = index
    ? beside
      ? { cols: `${nav} minmax(0, 1fr) ${side}`, areas: `"index main llms"` }
      : below
        ? { cols: `${nav} minmax(0, 1fr)`, areas: `"index main" "index llms"` }
        : { cols: `${nav} minmax(0, 1fr)`, areas: `"index main"` }
    : beside
      ? { cols: `minmax(0, 1fr) ${side}`, areas: `"main llms"` }
      : below
        ? { cols: 'minmax(0, 1fr)', areas: `"main" "llms"` }
        : { cols: 'minmax(0, 1fr)', areas: `"main"` }
  const midAreas = index ? (llms === 'off' ? `"index main"` : `"index main" "index llms"`) : llms === 'off' ? `"main"` : `"main" "llms"`
  const midCols = index ? `${nav} minmax(0, 1fr)` : 'minmax(0, 1fr)'
  const phoneAreas = llms === 'off' ? `"main"` : `"main" "llms"`
  return `
.bt-shell{display:grid;gap:40px;padding:40px 40px 96px;max-width:1360px;margin:0 auto;grid-template-columns:${desk.cols};grid-template-areas:${desk.areas}}
.bt-navcol{grid-area:index}
.bt-nav{position:sticky;top:32px;max-height:calc(100vh - 64px);overflow:auto}
.bt-main{grid-area:main;min-width:0;max-width:720px}
.bt-llms{grid-area:llms;min-width:0;max-width:720px}
.bt-llms.is-beside{position:sticky;top:32px;max-height:calc(100vh - 64px);overflow:auto;align-self:start;border-left:1px solid ${LOOK.rule};padding-left:24px}
.bt-llms.is-below{border-top:1px solid ${LOOK.rule};padding-top:24px}
.bt-phoneindex{display:none}
.bt-index{list-style:none;margin:0;padding:0;font-size:14px;line-height:1.35}
.bt-index li{margin:0 0 10px}
.bt-index a{color:${LOOK.dim};text-decoration:none;display:flex;gap:8px}
.bt-index a:hover{color:${LOOK.ink}}
.bt-num{font-family:${LOOK.mono};color:${LOOK.faint};min-width:1.2ch}
.bt-h1{font-size:34px;line-height:1.1;margin:0;font-weight:700;letter-spacing:-0.01em}
.bt-h2{font-size:23px;line-height:1.25;margin:0 0 6px;font-weight:700;scroll-margin-top:24px}
.bt-h3{font-size:15px;line-height:1.3;margin:24px 0 8px;font-weight:700}
.bt-p{margin:0 0 12px;color:${LOOK.dim}}
.bt-goal{margin:0 0 20px;color:${LOOK.ink}}
.bt-ul{margin:0 0 12px;padding-left:20px;color:${LOOK.dim}}
.bt-ul li{margin:0 0 6px}
.bt-main pre{margin:0 0 14px !important}
.bt-code{font-family:${LOOK.mono};font-size:0.88em;color:${LOOK.ink}}
.bt-optlink{text-decoration:none}
.bt-optlink:hover .bt-code{text-decoration:underline;text-decoration-color:${LOOK.accent}}
.bt-section{padding-top:40px;margin-top:40px;border-top:1px solid ${LOOK.rule}}
.bt-dl{margin:0}
.bt-dlrow{display:grid;grid-template-columns:132px minmax(0,1fr);gap:16px;padding:8px 0;border-top:1px solid ${LOOK.rule};scroll-margin-top:24px}
.bt-dlrow dt{font-weight:700}
.bt-dlrow dd{margin:0;color:${LOOK.dim}}
.bt-terms{margin:0 0 20px;font-size:15px}
.bt-terms-label{font-size:13px;color:${LOOK.faint};margin:0 0 4px}
.bt-opttable{margin:20px 0 0;border-top:1px solid ${LOOK.rule}}
.bt-optrow{display:grid;grid-template-columns:minmax(0,200px) minmax(0,1fr);gap:16px;padding:7px 0;border-bottom:1px solid ${LOOK.rule};font-size:14px;color:${LOOK.dim}}
.bt-optfoot{margin:20px 0 0;font-size:14px;color:${LOOK.faint}}
.bt-alpha{border-top:1px solid ${LOOK.rule}}
.bt-entry{display:grid;grid-template-columns:minmax(0,220px) minmax(0,1fr);gap:16px;padding:12px 0;border-bottom:1px solid ${LOOK.rule};scroll-margin-top:24px}
.bt-entry h3{margin:0;font-size:15px;font-family:${LOOK.mono};font-weight:400;overflow-wrap:anywhere}
.bt-entry h3 .bt-arg{color:${LOOK.dim}}
.bt-entry p{margin:0 0 4px;color:${LOOK.dim};font-size:15px}
.bt-meta{font-size:13px;color:${LOOK.faint}}
.bt-meta a{color:${LOOK.faint}}
.bt-links{display:flex;flex-wrap:wrap;gap:6px 20px;margin:16px 0 0;font-size:14px}
.bt-links a{color:${LOOK.ink};text-decoration-color:${LOOK.accent};text-underline-offset:3px}
@media (max-width:1099px){
  .bt-shell{grid-template-columns:${midCols};grid-template-areas:${midAreas}}
  .bt-llms.is-beside{position:static;max-height:none;overflow:visible;border-left:0;padding-left:0;border-top:1px solid ${LOOK.rule};padding-top:24px}
}
@media (max-width:759px){
  .bt-shell{grid-template-columns:minmax(0,1fr);grid-template-areas:${phoneAreas};padding:20px 16px 64px;gap:32px}
  .bt-navcol{display:none}
  .bt-phoneindex{display:block;margin:20px 0 0;border:1px solid ${LOOK.rule};border-radius:${LOOK.radius}px;padding:10px 14px}
  .bt-phoneindex summary{cursor:pointer;font-size:14px;color:${LOOK.ink}}
  .bt-phoneindex .bt-index{margin-top:12px}
  .bt-h1{font-size:30px}
  .bt-h2{font-size:21px}
  .bt-section{padding-top:28px;margin-top:28px}
  .bt-dlrow,.bt-optrow,.bt-entry{grid-template-columns:minmax(0,1fr);gap:4px}
}
`
}

export default function Design({ index, glossary, taskOptions, llms }: Props<typeof controls>) {
  const inline = glossary === 'inline'
  return (
    <div style={{ background: LOOK.ground, color: LOOK.ink, fontFamily: LOOK.prose, fontSize: 16, lineHeight: 1.6, minHeight: '100vh' }}>
      <style>{css(index, llms)}</style>
      <div className="bt-shell">
        {index && (
          <div className="bt-navcol">
            <nav className="bt-nav" data-atelier="index" aria-label="Tasks">
              <IndexList />
            </nav>
          </div>
        )}

        <main className="bt-main">
          <header data-atelier="masthead">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Mark size={30} />
              <h1 className="bt-h1">skore</h1>
            </div>
            <p style={{ margin: '16px 0 8px', fontSize: 19, lineHeight: 1.45 }}>{PITCH}</p>
            <p className="bt-p">{ORIGIN}</p>
            <nav className="bt-links" aria-label="Links">
              {LINKS.map((l) => (
                <a key={l.label} href={l.href}>
                  {l.label}
                </a>
              ))}
            </nav>
            {index && (
              <details className="bt-phoneindex" data-atelier="index">
                <summary>Tasks</summary>
                <IndexList />
              </details>
            )}
          </header>

          <section id="glossary" className="bt-section" data-atelier="glossary">
            <h2 className="bt-h2">Glossary</h2>
            {inline ? (
              <p className="bt-p">
                Each term is defined at the head of the task that first needs it:{' '}
                {GLOSSARY.map((g, i) => (
                  <Fragment key={g.id}>
                    {i > 0 && ', '}
                    <a href={`#${g.id}`} style={{ color: LOOK.ink }}>
                      {g.term}
                    </a>
                  </Fragment>
                ))}
                .
              </p>
            ) : (
              <Terms items={GLOSSARY} />
            )}
          </section>

          <div data-atelier="tasks">
            {TASKS.map((t, i) => {
              const terms = GLOSSARY.filter((g) => g.task === t.id)
              return (
                <section key={t.id} id={t.id} className="bt-section" data-atelier={t.id === 'limits' ? 'limits' : 'task'}>
                  <h2 className="bt-h2">
                    <span className="bt-num" style={{ marginRight: 10 }}>
                      {i + 1}
                    </span>
                    {t.title}
                  </h2>
                  <p className="bt-goal">{t.goal}</p>
                  {inline && terms.length > 0 && (
                    <div className="bt-terms" data-atelier="glossary">
                      <p className="bt-terms-label">Terms</p>
                      <Terms items={terms} />
                    </div>
                  )}
                  {t.blocks.map((b, j) => (
                    <BlockView key={j} b={b} />
                  ))}
                  <TaskOptions flags={t.options} mode={taskOptions} />
                </section>
              )
            })}
          </div>

          <section id="options" className="bt-section" data-atelier="options">
            <h2 className="bt-h2">Options, A to Z</h2>
            <p className="bt-goal">Every option of a run, with its argument, its default and the task that uses it.</p>
            <div className="bt-alpha">
              {ALPHA.map((o) => (
                <div key={o.flag} id={`opt${o.flag.slice(1)}`} className="bt-entry">
                  <h3>
                    {o.flag}
                    {o.arg && <span className="bt-arg"> {o.arg}</span>}
                  </h3>
                  <div>
                    <p>
                      {sentence(o.what)}
                      {o.more ? ` ${o.more}` : ''}
                    </p>
                    <div className="bt-meta">
                      default {o.default ?? '—'} · in{' '}
                      {tasksFor(o.flag).map((t, i) => (
                        <Fragment key={t.id}>
                          {i > 0 && ', '}
                          <a href={`#${t.id}`}>{t.title}</a>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>

        {llms !== 'off' && (
          <div className={`bt-llms ${llms === 'beside' ? 'is-beside' : 'is-below'}`}>
            <TextPanel text={LLMS} />
          </div>
        )}
      </div>
    </div>
  )
}

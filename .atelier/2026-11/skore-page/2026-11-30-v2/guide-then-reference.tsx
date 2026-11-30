import type { CSSProperties, ReactNode } from 'react'
import { defineControls, defineMeta, type Props } from 'atelier'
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
 * Guide then Reference — one page in two halves.
 *
 * The Guide explains skore once, in reading order: install, first run, the three
 * records, killed runs, --explain, CI, limits, each with its terminal example (the
 * four SESSION steps are spread through it). The Reference then lists everything
 * densely: synopsis, every option as an entry with its example, skore changed,
 * skore proofs, output formats, the records table, and the store. Some facts appear
 * in both halves on purpose; that is the cost the position accepts.
 *
 * What moves between widths (breakpoint 960px, a real width media query):
 *   - desk (1280): the section index is a sticky left column listing both halves;
 *     with llms "beside" the /llms.txt panel is a sticky right column; "below" puts
 *     it under the page across the full width.
 *   - phone (390): one column. The index collapses into a native disclosure at the
 *     top of the page; "beside" falls back to below; the options table, if chosen,
 *     unstacks so each row reads as a block rather than scrolling sideways.
 */

export const meta = defineMeta({
  name: 'Guide then Reference',
  claim: 'Explain it once in order, then list everything',
  why: 'A guide — install, first run, the three records, killed runs, --explain, CI, limits, each with its terminal example — then a reference with a dense entry for every option, the output formats and the store. It serves a person reading top to bottom and an agent looking one thing up; some facts appear twice, and a reader after one option has to know to skip the guide.',
})

export const controls = defineControls({
  index: { type: 'toggle', default: true, label: 'Section index', hint: 'Sticky beside the content on desk, a disclosure on phone.' },
  entries: {
    type: 'enum',
    options: { list: 'list', table: 'table' },
    default: 'list',
    label: 'Option entries',
    hint: 'How the reference draws each option: a definition list, or one table.',
  },
  flagLinks: {
    type: 'toggle',
    default: true,
    label: 'Guide links flags',
    hint: 'A flag named in the guide links to its reference entry.',
  },
  llms: {
    type: 'enum',
    options: { beside: 'beside', below: 'below', off: 'off' },
    default: 'beside',
    label: '/llms.txt',
    hint: 'Beside the page on desk, below it, or hidden. Beside falls back to below on phone.',
    state: true,
  },
})

/* ------------------------------------------------------------------ the map */

const GUIDE = [
  { id: 'install', title: 'Install' },
  { id: 'first-run', title: 'First run' },
  { id: 'records', title: 'The three records' },
  { id: 'killed-runs', title: 'Killed runs' },
  { id: 'explain', title: 'Why a file ran' },
  { id: 'ci', title: 'CI' },
  { id: 'limits', title: 'Limits' },
]

const REFERENCE = [
  { id: 'synopsis', title: 'Synopsis' },
  { id: 'options', title: 'Options' },
  { id: 'changed', title: 'skore changed' },
  { id: 'proofs', title: 'skore proofs' },
  { id: 'output', title: 'Output formats' },
  { id: 'ref-records', title: 'Records' },
  { id: 'store', title: 'Store' },
]

const optId = (flag: string) => `opt-${flag.replace(/^--/, '')}`
const opt = (flag: string) => OPTIONS.find((o) => o.flag === flag) as Option
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/* ------------------------------------------------------------------ llms.txt */

/**
 * This /llms.txt leads with the reference half, not the guide. An agent reading it
 * is almost always looking one thing up (a flag, an output line, where records
 * live), so the dense half comes first and is greppable as "--flag"; the guide
 * follows as the narrative, compressed, for an agent that needs the why. The page
 * keeps the human order; the text file keeps the agent's.
 */
function buildLlms(): string {
  const out: string[] = []
  const p = (...l: string[]) => out.push(...l)
  p('# skore', '', `> ${PITCH}`, '', ORIGIN, '')
  p(`Install: ${INSTALL.command}`, ...INSTALL.needs.map((n) => `Needs: ${n}`), INSTALL.package, WHERE, '')
  p('This file has two parts: REFERENCE (look one thing up) then GUIDE (how it works, in order).', '')

  p('## REFERENCE', '', '### Synopsis', '', ...SYNOPSIS.map((s) => `    ${s}`), '')
  p(...COMMANDS.map((c) => `    ${c.cmd}    # ${c.what}`), '')
  p('### Options', '')
  for (const o of OPTIONS) {
    p(`${o.flag}${o.arg ? ` ${o.arg}` : ''}`)
    p(`  ${cap(o.what)}.`)
    if (o.default) p(`  Default: ${o.default}.`)
    if (o.more) p(`  ${o.more}`)
    p(...o.example.map((e) => `    ${e}`), '')
  }
  p('### skore changed', '', `    ${CHANGED.synopsis}`, CHANGED.what, ...CHANGED.example.map((e) => `    ${e}`), '')
  p('### skore proofs', '', ...CI.steps.map((s) => `    $ ${s.cmd}    # ${s.where}`), ...CI.rules.map((r) => `- ${r}`), '')
  p('### Output formats', '')
  p(`Claimed stage:          ${OUTPUT.claimed}`, `  ${OUTPUT.claimedNote}`)
  p(`Stage skipped whole:    ${OUTPUT.passSkipped}`)
  p(`Unclaimed stage passed: ${OUTPUT.unclaimedPassed}`)
  p(`--explain header:       ${OUTPUT.explainHeader}`, '')
  p('### Records', '')
  for (const r of RECORDS) p(`- ${r.name}: kept under ${r.keptUnder}; skips ${r.skips} when ${r.when}.`)
  p('', TREE, `${LABEL.what} ${LABEL.default}`, '')
  p('### Store', '', STORE, '')

  p('## GUIDE', '', '### First run', '', STAGES.resolver, STAGES.claimed, STAGES.unclaimed, '')
  p(`${SESSION[0].say}`, ...SESSION[0].lines.map((l) => `    ${l}`), `${SESSION[1].say}`, ...SESSION[1].lines.map((l) => `    ${l}`), '')
  p('### The three records', '')
  for (const r of RECORDS) p(`- ${r.name}: ${r.note}`)
  p('', 'A print still holds when:', ...PRINT_RULES.map((r) => `- ${r}`), '')
  p(SESSION[2].say, ...SESSION[2].lines.map((l) => `    ${l}`), '')
  p(LABEL.example, '')
  p('### Killed runs', '', RECORDS[0].note, SESSION[3].say, ...SESSION[3].lines.map((l) => `    ${l}`), '')
  p('### Why a file ran', '', ...opt('--explain').example.map((l) => `    ${l}`), '')
  p('### CI', '', CI.why, '')
  p('### Limits', '')
  for (const l of LIMITS) p(`- ${l.name} ${l.body}`)
  p('', '## Links', '', ...LINKS.map((l) => `- ${l.label}: ${l.href}`))
  return out.join('\n')
}

const LLMS = buildLlms()

/* ------------------------------------------------------------------ pieces */

const css = `
.gtr { display: grid; grid-template-columns: minmax(0, 1fr); gap: 32px; padding: 24px 20px 64px; }
.gtr-index-desk { display: none; }
.gtr-index-phone { display: block; }
.gtr-llms { grid-column: 1 / -1; border-top: 1px solid ${LOOK.rule}; padding-top: 24px; }
.gtr a { color: ${LOOK.accent}; text-underline-offset: 3px; }
.gtr a:hover { color: ${LOOK.ink}; }
.gtr-otable { width: 100%; border-collapse: collapse; }
.gtr-otable th, .gtr-otable td { text-align: left; vertical-align: top; padding: 10px 12px 10px 0; border-top: 1px solid ${LOOK.rule}; }
.gtr-otable td.ex { border-top: 0; padding-top: 0; }
@media (max-width: 959px) {
  .gtr-otable thead { display: none; }
  .gtr-otable, .gtr-otable tbody, .gtr-otable tr, .gtr-otable td { display: block; width: auto; }
  .gtr-otable td { border-top: 0; padding: 2px 0; }
  .gtr-otable tr.head td:first-child { border-top: 1px solid ${LOOK.rule}; padding-top: 12px; }
}
@media (min-width: 960px) {
  .gtr { grid-template-columns: var(--desk-cols); column-gap: 48px; padding: 40px 40px 80px; }
  .gtr-index-desk { display: block; position: sticky; top: 24px; align-self: start; max-height: calc(100vh - 48px); overflow: auto; }
  .gtr-index-phone { display: none; }
  .gtr-llms.beside { grid-column: auto; border-top: 0; padding-top: 0; position: sticky; top: 24px; align-self: start; max-height: calc(100vh - 48px); overflow: auto; }
}
`

const mono: CSSProperties = { fontFamily: LOOK.mono }
const h2: CSSProperties = { fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', margin: '0 0 4px' }
const h3: CSSProperties = { fontSize: 21, fontWeight: 700, margin: '0 0 12px', scrollMarginTop: 24 }
const p: CSSProperties = { margin: '0 0 12px', lineHeight: 1.6, color: LOOK.dim, maxWidth: '68ch' }
const ul: CSSProperties = { ...p, paddingLeft: 20 }
const halfNote: CSSProperties = { margin: '0 0 28px', color: LOOK.faint, fontSize: 15 }

function Flag({ flag, link }: { flag: string; link: boolean }) {
  const code = <code style={{ ...mono, fontSize: '0.92em', color: LOOK.ink }}>{flag}</code>
  return link ? (
    <a href={`#${optId(flag)}`} style={{ textDecoration: 'underline', textDecorationColor: LOOK.faint }}>
      {code}
    </a>
  ) : (
    code
  )
}

function Section({ id, title, tag, children }: { id: string; title: ReactNode; tag?: string; children: ReactNode }) {
  return (
    <section id={id} data-atelier={tag} style={{ marginBottom: 40, scrollMarginTop: 24 }}>
      <h3 style={h3}>{title}</h3>
      {children}
    </section>
  )
}

function Step({ say, lines }: { say: string; lines: readonly string[] }) {
  return (
    <div style={{ margin: '0 0 16px' }}>
      <p style={{ ...p, color: LOOK.ink, margin: '0 0 6px' }}>{say}</p>
      <Term lines={lines} />
    </div>
  )
}

function IndexList() {
  const half = (label: string, id: string, items: { id: string; title: string }[], extra?: ReactNode) => (
    <div style={{ marginBottom: 20 }}>
      <a href={`#${id}`} style={{ display: 'block', color: LOOK.ink, textDecoration: 'none', fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
        {label}
      </a>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 14, lineHeight: 1.9 }}>
        {items.map((it) => (
          <li key={it.id}>
            <a href={`#${it.id}`} style={{ color: LOOK.dim, textDecoration: 'none' }}>
              {it.title}
            </a>
            {it.id === 'options' ? extra : null}
          </li>
        ))}
      </ol>
    </div>
  )
  // The reference's option flags are listed under Options, so a reader after one
  // option can jump past the guide in one move (the cost the position names).
  const flags = (
    <ul style={{ listStyle: 'none', margin: '2px 0 4px', padding: '0 0 0 10px', borderLeft: `1px solid ${LOOK.rule}`, ...mono, fontSize: 12, lineHeight: 1.75 }}>
      {OPTIONS.map((o) => (
        <li key={o.flag}>
          <a href={`#${optId(o.flag)}`} style={{ color: LOOK.faint, textDecoration: 'none' }}>
            {o.flag}
          </a>
        </li>
      ))}
    </ul>
  )
  return (
    <>
      {half('Guide', 'guide', GUIDE)}
      {half('Reference', 'reference', REFERENCE, flags)}
    </>
  )
}

/* ------------------------------------------------------------------ option entries */

function OptionList() {
  return (
    <dl style={{ margin: 0 }}>
      {OPTIONS.map((o) => (
        <div key={o.flag} id={optId(o.flag)} style={{ borderTop: `1px solid ${LOOK.rule}`, padding: '14px 0 16px', scrollMarginTop: 24 }}>
          <dt style={{ ...mono, fontSize: 15, color: LOOK.ink, marginBottom: 6 }}>
            {o.flag}
            {o.arg ? <span style={{ color: LOOK.dim }}> {o.arg}</span> : null}
          </dt>
          <dd style={{ margin: 0 }}>
            <p style={{ ...p, color: LOOK.ink, margin: '0 0 4px' }}>{cap(o.what)}.</p>
            {o.default ? (
              <p style={{ ...p, margin: '0 0 4px', fontSize: 14 }}>
                <span style={{ color: LOOK.faint }}>Default </span>
                {o.default}
              </p>
            ) : null}
            {o.more ? <p style={{ ...p, margin: '0 0 4px' }}>{o.more}</p> : null}
            <Term lines={o.example} size={13} style={{ marginTop: 8 }} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function OptionTable() {
  return (
    <table className="gtr-otable" style={{ fontSize: 15, lineHeight: 1.55 }}>
      <thead>
        <tr style={{ color: LOOK.faint, fontSize: 13 }}>
          <th style={{ fontWeight: 400 }}>Option</th>
          <th style={{ fontWeight: 400 }}>What it does</th>
          <th style={{ fontWeight: 400 }}>Default</th>
        </tr>
      </thead>
      <tbody>
        {OPTIONS.flatMap((o) => [
          <tr key={o.flag} id={optId(o.flag)} className="head" style={{ scrollMarginTop: 24 }}>
            <td style={{ ...mono, fontSize: 14, color: LOOK.ink, whiteSpace: 'nowrap' }}>
              {o.flag}
              {o.arg ? <span style={{ color: LOOK.dim }}> {o.arg}</span> : null}
            </td>
            <td style={{ color: LOOK.ink }}>
              {cap(o.what)}.{o.more ? <span style={{ color: LOOK.dim }}> {o.more}</span> : null}
            </td>
            <td style={{ color: LOOK.dim }}>{o.default ? <><span className="gtr-dlabel" style={{ color: LOOK.faint }}>Default </span>{o.default}</> : <span style={{ color: LOOK.faint }}>none</span>}</td>
          </tr>,
          <tr key={`${o.flag}-ex`}>
            <td className="ex" colSpan={3}>
              <Term lines={o.example} size={13} />
            </td>
          </tr>,
        ])}
      </tbody>
    </table>
  )
}

/* ------------------------------------------------------------------ the page */

export default function Design({ index, entries, flagLinks, llms }: Props<typeof controls>) {
  const F = ({ f }: { f: string }) => <Flag flag={f} link={flagLinks} />
  const deskCols = [index ? '208px' : null, 'minmax(0, 1fr)', llms === 'beside' ? '380px' : null].filter(Boolean).join(' ')

  return (
    <div style={{ background: LOOK.ground, color: LOOK.ink, fontFamily: LOOK.prose, minHeight: '100vh', fontSize: 16 }}>
      <style>{css}</style>
      <div className="gtr" style={{ '--desk-cols': deskCols, maxWidth: 1440, margin: '0 auto' } as CSSProperties}>
        {index ? (
          <nav aria-label="Sections" className="gtr-index-desk" data-atelier="index">
            <IndexList />
          </nav>
        ) : null}

        <main style={{ minWidth: 0 }}>
          {/* masthead */}
          <header data-atelier="masthead" style={{ marginBottom: 36 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <Mark size={32} />
              <h1 style={{ ...mono, fontSize: 34, fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>skore</h1>
            </div>
            <p style={{ ...p, color: LOOK.ink, fontSize: 21, lineHeight: 1.4, margin: '0 0 12px' }}>{PITCH}</p>
            <p style={p}>{ORIGIN}</p>
            <nav aria-label="Links" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', fontSize: 15 }}>
              {LINKS.map((l) => (
                <a key={l.label} href={l.href}>
                  {l.label}
                </a>
              ))}
            </nav>
          </header>

          {index ? (
            <details className="gtr-index-phone" data-atelier="index" style={{ border: `1px solid ${LOOK.rule}`, borderRadius: LOOK.radius, padding: '10px 14px', marginBottom: 36 }}>
              <summary style={{ cursor: 'pointer', fontSize: 15, color: LOOK.dim }}>Contents: Guide, then Reference</summary>
              <div style={{ paddingTop: 14 }}>
                <IndexList />
              </div>
            </details>
          ) : null}

          {/* ------------------------------------------------ guide */}
          <div id="guide" data-atelier="guide" style={{ scrollMarginTop: 24 }}>
            <h2 style={h2}>Guide</h2>
            <p style={halfNote}>
              How skore works, once, in order. Looking up one option? Skip to the <a href="#reference">Reference</a>.
            </p>

            <Section id="install" title="Install">
              <Term lines={[`$ ${INSTALL.command}`]} style={{ marginBottom: 12 }} />
              <ul style={ul}>
                {INSTALL.needs.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <p style={p}>{INSTALL.package}</p>
            </Section>

            <Section id="first-run" title="First run">
              <p style={p}>
                {WHERE}
              </p>
              <Term lines={COMMANDS.flatMap((c) => [`# ${c.what}`, `$ ${c.cmd}`])} style={{ marginBottom: 16 }} />
              <p style={p}>{STAGES.resolver}</p>
              <p style={p}>{STAGES.claimed}</p>
              <p style={p}>{STAGES.unclaimed}</p>
              <Step {...SESSION[0]} />
              <Step {...SESSION[1]} />
            </Section>

            <Section id="records" title="The three records">
              <p style={p}>skore keeps three kinds of record, and skips on any of them.</p>
              {RECORDS.map((r) => (
                <div key={r.name} style={{ marginBottom: 16 }}>
                  <h4 style={{ fontSize: 17, margin: '0 0 4px' }}>{cap(r.name)}</h4>
                  <p style={{ ...p, margin: '0 0 4px' }}>
                    Skips {r.skips} when {r.when}. Kept under {r.keptUnder}.
                  </p>
                  <p style={p}>
                    {r.name === 'print' ? (
                      <>
                        {r.note} A tool sealed with <F f="--seal" /> may run in a directory the test made, and the test is still printed.
                      </>
                    ) : (
                      r.note
                    )}
                  </p>
                </div>
              ))}
              <p style={p}>{TREE}</p>
              <p style={{ ...p, margin: '0 0 6px', color: LOOK.ink }}>A print still holds, on any tree, while:</p>
              <ul style={ul}>
                {PRINT_RULES.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <Step {...SESSION[2]} />
              <p style={p}>
                {LABEL.what} {LABEL.default} So a file proven by <code style={mono}>vitest run --project unit</code> is not skipped by{' '}
                <code style={mono}>vitest run -c other.config.ts</code>. Give two commands the same <F f="--label" /> to let them share records on purpose.
              </p>
            </Section>

            <Section id="killed-runs" title="Killed runs">
              <p style={p}>{RECORDS[0].note}</p>
              <Step {...SESSION[3]} />
            </Section>

            <Section id="explain" title={<>Why a file ran: <code style={mono}>--explain</code></>}>
              <p style={p}>
                Add <F f="--explain" /> and, {opt('--explain').what.replace(/^after the run, /, 'after the run, skore will ')}.
              </p>
              <Term lines={opt('--explain').example} />
            </Section>

            <Section id="ci" title="CI">
              <p style={p}>{CI.why}</p>
              <Term lines={CI.steps.flatMap((s) => [`# ${s.where}`, `$ ${s.cmd}`])} style={{ marginBottom: 12 }} />
              <ul style={ul}>
                {CI.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </Section>

            <Section id="limits" title="Limits" tag="limits">
              {LIMITS.map((l) => (
                <div key={l.name} style={{ marginBottom: 14 }}>
                  <h4 style={{ fontSize: 17, margin: '0 0 4px' }}>{l.name}</h4>
                  <p style={{ ...p, margin: 0 }}>{l.body}</p>
                </div>
              ))}
            </Section>
          </div>

          {/* ------------------------------------------------ reference */}
          <div id="reference" data-atelier="reference" style={{ borderTop: `1px solid ${LOOK.rule}`, paddingTop: 36, scrollMarginTop: 24 }}>
            <h2 style={h2}>Reference</h2>
            <p style={halfNote}>Everything, one entry each. Some of it repeats the guide so an entry stands on its own.</p>

            <Section id="synopsis" title="Synopsis">
              <Term lines={SYNOPSIS} style={{ marginBottom: 12 }} />
              <dl style={{ margin: 0, fontSize: 15 }}>
                {COMMANDS.map((c) => (
                  <div key={c.cmd} style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 16px', padding: '6px 0', borderTop: `1px solid ${LOOK.rule}` }}>
                    <dt style={{ ...mono, fontSize: 14, minWidth: '26ch' }}>{c.cmd}</dt>
                    <dd style={{ margin: 0, color: LOOK.dim }}>{cap(c.what)}.</dd>
                  </div>
                ))}
              </dl>
              <p style={{ ...p, marginTop: 12 }}>{WHERE}</p>
            </Section>

            <Section id="options" title="Options" tag="options">
              {entries === 'table' ? <OptionTable /> : <OptionList />}
            </Section>

            <Section id="changed" title={<code style={mono}>skore changed</code>}>
              <Term lines={[CHANGED.synopsis]} style={{ marginBottom: 12 }} />
              <p style={p}>{CHANGED.what}</p>
              <Term lines={CHANGED.example} size={13} />
            </Section>

            <Section id="proofs" title={<code style={mono}>skore proofs</code>}>
              <dl style={{ margin: '0 0 12px', fontSize: 15 }}>
                {CI.steps.map((s) => (
                  <div key={s.cmd} style={{ padding: '6px 0', borderTop: `1px solid ${LOOK.rule}` }}>
                    <dt style={{ ...mono, fontSize: 14, overflowWrap: 'anywhere' }}>{s.cmd}</dt>
                    <dd style={{ margin: 0, color: LOOK.dim }}>{cap(s.where)}.</dd>
                  </div>
                ))}
              </dl>
              <ul style={ul}>
                {CI.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </Section>

            <Section id="output" title="Output formats">
              <Term
                lines={[
                  '# a claimed stage',
                  OUTPUT.claimed,
                  '# an unclaimed stage skipped whole',
                  OUTPUT.passSkipped,
                  '# an unclaimed stage that ran and passed',
                  OUTPUT.unclaimedPassed,
                  '# the head of --explain',
                  OUTPUT.explainHeader,
                ]}
                style={{ marginBottom: 12 }}
              />
              <p style={p}>{OUTPUT.claimedNote}</p>
            </Section>

            <Section id="ref-records" title="Records">
              <div style={{ overflowX: 'auto', marginBottom: 12 }}>
                <table style={{ borderCollapse: 'collapse', fontSize: 14, lineHeight: 1.5, minWidth: 520, width: '100%' }}>
                  <thead>
                    <tr style={{ color: LOOK.faint, textAlign: 'left' }}>
                      {['Record', 'Kept under', 'Skips', 'When'].map((h) => (
                        <th key={h} style={{ fontWeight: 400, padding: '0 12px 6px 0' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {RECORDS.map((r) => (
                      <tr key={r.name} style={{ borderTop: `1px solid ${LOOK.rule}`, verticalAlign: 'top' }}>
                        <td style={{ padding: '8px 12px 8px 0', color: LOOK.ink, whiteSpace: 'nowrap' }}>{r.name}</td>
                        <td style={{ padding: '8px 12px 8px 0', color: LOOK.dim }}>{r.keptUnder}</td>
                        <td style={{ padding: '8px 12px 8px 0', color: LOOK.dim }}>{r.skips}</td>
                        <td style={{ padding: '8px 0', color: LOOK.dim }}>{r.when}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={p}>{TREE}</p>
              <p style={p}>
                {LABEL.what} {LABEL.default} Set it with <F f="--label" />.
              </p>
            </Section>

            <Section id="store" title="Store">
              <p style={p}>
                {STORE} Move it with <F f="--store" />.
              </p>
            </Section>
          </div>
        </main>

        {llms !== 'off' ? (
          <div className={`gtr-llms ${llms === 'beside' ? 'beside' : ''}`}>
            <TextPanel text={LLMS} />
          </div>
        ) : null}
      </div>
    </div>
  )
}

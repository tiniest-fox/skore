import { defineControls, defineMeta, useTweak, type Props } from 'atelier'
import type { CSSProperties, ReactNode } from 'react'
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
 * Manual — skore's page in man-page order: NAME, SYNOPSIS, DESCRIPTION, HOW IT
 * DECIDES, OPTIONS, CI, LIMITS, EXAMPLES, then SEE ALSO, the man page's own last
 * section, which holds the links. /llms.txt is the same text, section for section,
 * built below from the same facts and the same knobs.
 *
 * What moves between widths:
 *   - under 900px: one column. The index is a closed "Contents" disclosure under
 *     the masthead; the llms.txt panel always sits below the page, whatever `llms` says.
 *   - 900px and up: the index is a sticky column on the left, the page beside it.
 *   - 1200px and up: `llms: beside` puts the panel in a sticky, scrolling right
 *     column. Between 900 and 1199 there is no room for a third column, so
 *     beside falls back to below there too.
 */

export const meta = defineMeta({
  name: 'Manual',
  claim: 'A man page: every option an entry, and the page is its own llms.txt',
  why: 'Name, Synopsis, Description, How it decides, Options, CI, Limits, Examples — the order every man page has, so an agent knows where to look and the page and /llms.txt are the same text section for section. It reads cold to a person: the records model sits under Description, after the Synopsis, so a newcomer meets --no-prints before learning what a print is.',
})

const LLMS = ['beside', 'below', 'off'] as const

export const controls = defineControls({
  index: { type: 'toggle', default: true, label: 'Section index', hint: 'Sticky column on desk, a Contents disclosure on phone.' },
  entry: {
    type: 'enum',
    options: { list: 'list', block: 'block' },
    default: 'list',
    label: 'Option entry',
    hint: 'list: a man-page definition list. block: one headed block per option, its fields labeled.',
  },
  examples: {
    type: 'enum',
    options: { entry: 'entry', gathered: 'gathered' },
    default: 'entry',
    label: 'Option examples',
    hint: 'entry: each option carries its own example. gathered: OPTIONS stays terse and every example moves to EXAMPLES.',
  },
  llms: {
    type: 'enum',
    options: { beside: 'beside', below: 'below', off: 'off' },
    default: 'beside',
    label: '/llms.txt',
    hint: 'beside needs 1200px; narrower, it falls back to below.',
    state: true,
  },
})

/* ------------------------------------------------------------------ helpers */

const sentence = (s: string) => {
  const t = s.charAt(0).toUpperCase() + s.slice(1)
  return /[.!?]$/.test(t) ? t : `${t}.`
}
const sig = (o: Option) => (o.arg ? `${o.flag} ${o.arg}` : o.flag)
const optId = (o: Option) => `opt-${o.flag.slice(2)}`

const SECTIONS = [
  { id: 'name', title: 'NAME' },
  { id: 'synopsis', title: 'SYNOPSIS' },
  { id: 'description', title: 'DESCRIPTION' },
  { id: 'decides', title: 'HOW IT DECIDES' },
  { id: 'options', title: 'OPTIONS' },
  { id: 'ci', title: 'CI' },
  { id: 'limits', title: 'LIMITS' },
  { id: 'examples', title: 'EXAMPLES' },
  { id: 'see-also', title: 'SEE ALSO' },
] as const

const NAME_LINE = `skore — ${PITCH.replace(/^skore /, '')}`
const RECORDS_INTRO = 'skore keeps three kinds of record:'
const OUTPUT_ROWS = [
  { when: 'A claimed stage', line: OUTPUT.claimed, note: OUTPUT.claimedNote },
  { when: 'An unclaimed stage skipped', line: OUTPUT.passSkipped },
  { when: 'An unclaimed stage that ran and passed', line: OUTPUT.unclaimedPassed },
  { when: 'The report --explain adds', line: OUTPUT.explainHeader },
]
const commandLines = COMMANDS.flatMap((c) => [`# ${c.what}`, `$ ${c.cmd}`])
const ciLines = CI.steps.flatMap((s) => [`# ${s.where}`, `$ ${s.cmd}`])
const recordLine = (r: (typeof RECORDS)[number]) => `Skips ${r.skips} when ${r.when}. Kept under ${r.keptUnder}.`
const optionFacts = (o: Option) => [sentence(o.what), ...(o.more ? [o.more] : []), ...(o.default ? [`Default: ${o.default}.`] : [])]

/* ------------------------------------------------------------------ llms.txt */

/** Plain text, section for section the page. Terminal blocks become indented lines. */
function buildText(examples: 'entry' | 'gathered') {
  const ind = (lines: readonly string[], n = 4) => lines.map((l) => ' '.repeat(n) + l).join('\n')
  const out: string[] = []
  out.push('# skore', '')
  out.push('## NAME', '', NAME_LINE, '')
  out.push('## SYNOPSIS', '', ind(SYNOPSIS), '', ind(commandLines), '', WHERE, '')
  out.push('## DESCRIPTION', '', ORIGIN, '')
  out.push('### Records', '', RECORDS_INTRO, '')
  for (const r of RECORDS) out.push(`${r.name}`, ind([recordLine(r), r.note]), '')
  out.push(TREE, '')
  out.push('### Install', '', ind([`$ ${INSTALL.command}`]), '', ...INSTALL.needs.map((n) => `- ${n}`), `- ${INSTALL.package}`, '')
  out.push('## HOW IT DECIDES', '')
  out.push('### Stages', '', STAGES.resolver, '', STAGES.claimed, '', STAGES.unclaimed, '')
  out.push('### What a print forgives', '', ...PRINT_RULES.map((r) => `- ${r}`), '')
  out.push('### Labels', '', LABEL.what, LABEL.default, LABEL.example, '')
  out.push('### Store', '', STORE, '')
  out.push('### Output', '')
  for (const o of OUTPUT_ROWS) out.push(`${o.when}:`, ind([o.line]), ...(o.note ? [o.note] : []), '')
  out.push('## OPTIONS', '')
  for (const o of OPTIONS) {
    out.push(sig(o), ind(optionFacts(o)))
    if (examples === 'entry') out.push('', ind(o.example, 8))
    out.push('')
  }
  out.push('### skore changed', '', ind([CHANGED.synopsis]), '', CHANGED.what, '')
  if (examples === 'entry') out.push(ind(CHANGED.example), '')
  out.push('## CI', '', CI.why, '', ind(ciLines), '', ...CI.rules.map((r) => `- ${r}`), '')
  out.push('## LIMITS', '')
  for (const l of LIMITS) out.push(l.name, ind([l.body]), '')
  out.push('## EXAMPLES', '')
  for (const s of SESSION) out.push(s.say, '', ind(s.lines), '')
  if (examples === 'gathered') {
    out.push('### Every option', '')
    for (const o of OPTIONS) out.push(`${sig(o)}:`, ind(o.example), '')
    out.push('skore changed:', ind(CHANGED.example), '')
  }
  out.push('## SEE ALSO', '', ...LINKS.map((l) => `- ${l.label}: ${l.href}`))
  return out.join('\n')
}

/* ------------------------------------------------------------------ page parts */

const S = {
  body: { fontFamily: LOOK.prose, fontSize: 16, lineHeight: 1.6, color: LOOK.ink, margin: 0 } as CSSProperties,
  dim: { color: LOOK.dim } as CSSProperties,
  // Man-page section names are capitals; that is the direction's signage, not an eyebrow.
  h2: { fontFamily: LOOK.prose, fontSize: 15, fontWeight: 700, letterSpacing: '0.06em', margin: '0 0 16px', color: LOOK.ink } as CSSProperties,
  h3: { fontFamily: LOOK.prose, fontSize: 17, fontWeight: 600, margin: '28px 0 10px', color: LOOK.ink } as CSSProperties,
  code: { fontFamily: LOOK.mono, fontSize: '0.92em' } as CSSProperties,
}

function Section({ id, title, tag, children }: { id: string; title: string; tag: string; children: ReactNode }) {
  return (
    <section id={id} data-atelier={tag} style={{ borderTop: `1px solid ${LOOK.rule}`, padding: '28px 0 36px', scrollMarginTop: 16 }}>
      <h2 style={S.h2}>{title}</h2>
      {children}
    </section>
  )
}

const P = ({ children, dim }: { children: ReactNode; dim?: boolean }) => <p style={{ ...S.body, ...(dim ? S.dim : {}), margin: '0 0 12px' }}>{children}</p>

/** Indented entry, the way a man page sets a tag and its paragraph. */
function Entry({ term, id, children }: { term: ReactNode; id?: string; children: ReactNode }) {
  return (
    <div id={id} style={{ marginBottom: 18, scrollMarginTop: 16 }}>
      <dt style={{ ...S.body, fontWeight: 600 }}>{term}</dt>
      <dd className="m-dd" style={{ margin: '4px 0 0' }}>
        {children}
      </dd>
    </div>
  )
}

function OptionList({ examples }: { examples: 'entry' | 'gathered' }) {
  return (
    <dl style={{ margin: 0 }}>
      {OPTIONS.map((o) => (
        <Entry key={o.flag} id={optId(o)} term={<Flag o={o} />}>
          {optionFacts(o).map((f) => (
            <P key={f} dim={f.startsWith('Default:')}>
              {f}
            </P>
          ))}
          {examples === 'entry' && <Term lines={o.example} size={13} style={{ marginTop: 4 }} />}
        </Entry>
      ))}
    </dl>
  )
}

function OptionBlocks({ examples }: { examples: 'entry' | 'gathered' }) {
  const row = (k: string, v: ReactNode) => (
    <div style={{ display: 'grid', gridTemplateColumns: '84px minmax(0,1fr)', gap: 12, padding: '6px 0', borderTop: `1px solid ${LOOK.rule}` }}>
      <span style={{ ...S.body, fontSize: 14, color: LOOK.faint }}>{k}</span>
      <span style={{ ...S.body, fontSize: 15 }}>{v}</span>
    </div>
  )
  return (
    <div>
      {OPTIONS.map((o) => (
        <div key={o.flag} id={optId(o)} style={{ margin: '0 0 28px', scrollMarginTop: 16 }}>
          <h3 style={{ ...S.h3, margin: '0 0 8px' }}>
            <Flag o={o} />
          </h3>
          {row('Does', sentence(o.what))}
          {o.more && row('Note', o.more)}
          {row('Takes', o.arg ? <code style={S.code}>{o.arg}</code> : <span style={S.dim}>nothing</span>)}
          {o.default && row('Default', o.default)}
          {examples === 'entry' && <Term lines={o.example} size={13} style={{ marginTop: 8 }} />}
        </div>
      ))}
    </div>
  )
}

const Flag = ({ o }: { o: Option }) => (
  <span style={{ fontFamily: LOOK.mono, fontSize: '0.95em' }}>
    {o.flag}
    {o.arg && <span style={{ color: LOOK.dim, fontWeight: 400 }}> {o.arg}</span>}
  </span>
)

function IndexList() {
  const link: CSSProperties = { color: LOOK.ink, textDecoration: 'none' }
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, fontFamily: LOOK.prose, fontSize: 14, lineHeight: 1.9 }}>
      {SECTIONS.map((s) => (
        <li key={s.id}>
          <a href={`#${s.id}`} style={{ ...link, letterSpacing: '0.04em' }}>
            {s.title}
          </a>
          {s.id === 'options' && (
            <ol style={{ listStyle: 'none', margin: '0 0 4px', padding: '0 0 0 12px', fontFamily: LOOK.mono, fontSize: 12, lineHeight: 1.8 }}>
              {OPTIONS.map((o) => (
                <li key={o.flag}>
                  <a href={`#${optId(o)}`} style={{ ...link, color: LOOK.dim }}>
                    {o.flag}
                  </a>
                </li>
              ))}
              <li>
                <a href="#changed" style={{ ...link, color: LOOK.dim }}>
                  skore changed
                </a>
              </li>
            </ol>
          )}
        </li>
      ))}
    </ol>
  )
}

/* ------------------------------------------------------------------ the page */

export default function Design({ index, entry, examples, llms }: Props<typeof controls>) {
  const setLlms = useTweak('llms')
  const text = buildText(examples)
  const beside = llms === 'beside'
  const cols = index ? '188px minmax(0,1fr)' : 'minmax(0,1fr)'
  const colsWide = beside ? `${cols} 360px` : cols

  return (
    <div style={{ background: LOOK.ground, color: LOOK.ink, minHeight: '100vh', fontFamily: LOOK.prose }}>
      <style>{`
        .m-wrap { padding: 20px 20px 48px; }
        .m-grid { display: grid; grid-template-columns: minmax(0,1fr); column-gap: 40px; align-items: start; }
        .m-desk-index { display: none; }
        .m-llms { grid-column: 1 / -1; margin-top: 8px; }
        .m-dd { padding-left: 0; }
        @media (min-width: 600px) { .m-dd { padding-left: 24px; } }
        @media (min-width: 900px) {
          .m-wrap { padding: 32px 32px 64px; }
          .m-grid { grid-template-columns: var(--cols); }
          .m-desk-index { display: block; position: sticky; top: 0; max-height: 100vh; overflow-y: auto; padding: 28px 0; }
          .m-phone-index { display: none; }
        }
        @media (min-width: 1200px) {
          .m-grid { grid-template-columns: var(--cols-wide); }
          .m-llms-beside { grid-column: auto; margin-top: 0; position: sticky; top: 0; max-height: 100vh; overflow-y: auto; }
        }
      `}</style>

      <div className="m-wrap">
        <header data-atelier="masthead" style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 20 }}>
          <Mark size={32} />
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em' }}>skore</h1>
        </header>

        {index && (
          <details className="m-phone-index" data-atelier="index" style={{ borderTop: `1px solid ${LOOK.rule}`, padding: '12px 0' }}>
            <summary style={{ cursor: 'pointer', fontSize: 15, fontWeight: 600 }}>Contents</summary>
            <nav aria-label="Contents" style={{ paddingTop: 8 }}>
              <IndexList />
            </nav>
          </details>
        )}

        <div className="m-grid" style={{ '--cols': cols, '--cols-wide': colsWide } as CSSProperties}>
          {index && (
            <nav className="m-desk-index" aria-label="Contents" data-atelier="index">
              <IndexList />
            </nav>
          )}

          <main style={{ maxWidth: 760, minWidth: 0 }}>
            <Section id="name" title="NAME" tag="name">
              <P>{NAME_LINE}</P>
            </Section>

            <Section id="synopsis" title="SYNOPSIS" tag="synopsis">
              <Term lines={SYNOPSIS} size={13} />
              <div style={{ height: 12 }} />
              <Term lines={commandLines} size={13} />
              <div style={{ height: 12 }} />
              <P>{WHERE}</P>
            </Section>

            <Section id="description" title="DESCRIPTION" tag="description">
              <P>{ORIGIN}</P>
              <div data-atelier="records">
                <h3 id="records" style={S.h3}>
                  Records
                </h3>
                <P>{RECORDS_INTRO}</P>
                <dl style={{ margin: '0 0 8px' }}>
                  {RECORDS.map((r) => (
                    <Entry key={r.name} term={r.name}>
                      <P>{recordLine(r)}</P>
                      <P dim>{r.note}</P>
                    </Entry>
                  ))}
                </dl>
                <P>{TREE}</P>
              </div>
              <div data-atelier="install">
                <h3 id="install" style={S.h3}>
                  Install
                </h3>
                <Term lines={[`$ ${INSTALL.command}`]} size={13} />
                <ul style={{ ...S.body, margin: '12px 0 0', paddingLeft: 20 }}>
                  {[...INSTALL.needs, INSTALL.package].map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            </Section>

            <Section id="decides" title="HOW IT DECIDES" tag="decides">
              <h3 style={{ ...S.h3, marginTop: 0 }}>Stages</h3>
              <P>{STAGES.resolver}</P>
              <P>{STAGES.claimed}</P>
              <P>{STAGES.unclaimed}</P>
              <h3 style={S.h3}>What a print forgives</h3>
              <ul style={{ ...S.body, margin: 0, paddingLeft: 20 }}>
                {PRINT_RULES.map((r) => (
                  <li key={r} style={{ marginBottom: 6 }}>
                    {r}
                  </li>
                ))}
              </ul>
              <h3 style={S.h3}>Labels</h3>
              <P>{LABEL.what}</P>
              <P>{LABEL.default}</P>
              <P>{LABEL.example}</P>
              <h3 style={S.h3}>Store</h3>
              <P>{STORE}</P>
              <div data-atelier="output">
                <h3 style={S.h3}>Output</h3>
                {OUTPUT_ROWS.map((o) => (
                  <div key={o.when} style={{ marginBottom: 14 }}>
                    <P dim>{o.when}:</P>
                    <Term lines={[o.line]} size={13} />
                    {o.note && <p style={{ ...S.body, ...S.dim, margin: '8px 0 0' }}>{o.note}</p>}
                  </div>
                ))}
              </div>
            </Section>

            <Section id="options" title="OPTIONS" tag="options">
              {entry === 'list' ? <OptionList examples={examples} /> : <OptionBlocks examples={examples} />}
              <div id="changed" data-atelier="changed" style={{ scrollMarginTop: 16 }}>
                <h3 style={S.h3}>skore changed</h3>
                <Term lines={[CHANGED.synopsis]} size={13} />
                <p style={{ ...S.body, margin: '12px 0' }}>{CHANGED.what}</p>
                {examples === 'entry' && <Term lines={CHANGED.example} size={13} />}
              </div>
            </Section>

            <Section id="ci" title="CI" tag="ci">
              <P>{CI.why}</P>
              <Term lines={ciLines} size={13} />
              <ul style={{ ...S.body, margin: '14px 0 0', paddingLeft: 20 }}>
                {CI.rules.map((r) => (
                  <li key={r} style={{ marginBottom: 6 }}>
                    {r}
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="limits" title="LIMITS" tag="limits">
              <dl style={{ margin: 0 }}>
                {LIMITS.map((l) => (
                  <Entry key={l.name} term={l.name}>
                    <P>{l.body}</P>
                  </Entry>
                ))}
              </dl>
            </Section>

            <Section id="examples" title="EXAMPLES" tag="examples">
              {SESSION.map((s) => (
                <div key={s.say} style={{ marginBottom: 18 }}>
                  <P>{s.say}</P>
                  <Term lines={s.lines} size={13} />
                </div>
              ))}
              {examples === 'gathered' && (
                <div data-atelier="option-examples">
                  <h3 style={S.h3}>Every option</h3>
                  {OPTIONS.map((o) => (
                    <div key={o.flag} style={{ marginBottom: 14 }}>
                      <p style={{ ...S.body, margin: '0 0 6px' }}>
                        <a href={`#${optId(o)}`} style={{ color: LOOK.ink }}>
                          <Flag o={o} />
                        </a>
                      </p>
                      <Term lines={o.example} size={13} />
                    </div>
                  ))}
                  <p style={{ ...S.body, margin: '0 0 6px' }}>
                    <a href="#changed" style={{ color: LOOK.ink, fontFamily: LOOK.mono, fontSize: '0.95em' }}>
                      skore changed
                    </a>
                  </p>
                  <Term lines={CHANGED.example} size={13} />
                </div>
              )}
            </Section>

            <Section id="see-also" title="SEE ALSO" tag="links">
              <ul style={{ ...S.body, margin: 0, paddingLeft: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '8px 24px' }}>
                {LINKS.map((l) => (
                  <li key={l.label}>
                    <a href={l.href} style={{ color: LOOK.accent }}>
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          </main>

          {llms !== 'off' && (
            <div
              className={beside ? 'm-llms m-llms-beside' : 'm-llms'}
              style={{ border: `1px solid ${LOOK.rule}`, borderRadius: LOOK.radius, padding: 16, maxWidth: beside ? undefined : 760 }}
            >
              <TextPanel text={text}>
                {/* A real switch: where the panel stands is state, so it writes the knob. */}
                <div role="group" aria-label="Place /llms.txt" style={{ display: 'flex', gap: 12, marginBottom: 10 }}>
                  {LLMS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setLlms(v)}
                      aria-pressed={llms === v}
                      style={{
                        background: 'none',
                        border: 0,
                        padding: 0,
                        cursor: 'pointer',
                        font: 'inherit',
                        color: llms === v ? LOOK.ink : LOOK.faint,
                        textDecoration: llms === v ? 'underline' : 'none',
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </TextPanel>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

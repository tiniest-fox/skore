import type { CSSProperties, ReactNode } from 'react'
import { defineControls, defineMeta, mix, type Props } from 'atelier'
import { CI, EXPLAIN, FACES, INSTALL, KILLED, LIMITS, LINKS, PITCH, PRINT_RULES, RECORDS, SESSION, USE } from './shared'

/**
 * Ledger — a direction for "skore-page".
 *
 * The page is a reference first: what skore keeps (three records, as a ruled
 * ledger), what it cannot see (the same ledger, the same heading size), then CI,
 * then install. The install line is the last section, on purpose.
 *
 * What moves between 390 and 1280 (one media query, at 760px):
 *   - 1280: the records are a four-column ledger — record | skips | when | kept —
 *     with a header row, and each row's detail (killed run, print rules, output)
 *     hangs under columns two to four. The limits use the same grid with the
 *     label in the first column. CI and USE commands are two columns, command | note.
 *   - 390: every ledger row stacks. The record's name becomes the row's heading,
 *     each column becomes a small label over its value, the header row is hidden,
 *     and command | note pairs stack with the note under the command. The output
 *     blocks scroll sideways rather than wrap, because a wrapped terminal line
 *     reads as two lines.
 */
export const meta = defineMeta({
  name: 'Ledger',
  claim: 'Lead with the three kinds of record, and give the limits equal weight',
  why: 'The page opens on what skore keeps — unit proof, print, pass — and when each one skips, then a section on what it cannot see, at the same weight as the claims, then CI, then install. The install line is further down, and the page reads as a reference before it reads as a pitch.',
})

// Serif by default: the page is meant to be read like a reference entry, and an
// old-style face at text size reads as a book rather than a landing page. Iowan /
// Palatino resolve on macOS, Windows and most Linux without a webfont. Commands
// and output stay mono, so the serif marks prose and the mono marks what you type.
const faceOptions = {
  oldStyle: { family: FACES.oldStyle, adjust: 0.5 },
  transitional: { family: FACES.transitional, adjust: 0.5 },
  grotesque: { family: FACES.grotesque, adjust: 0.52 },
}

export const controls = defineControls({
  paper: {
    type: 'color',
    free: true,
    options: { paper: '#f7f5ef', white: '#ffffff', stone: '#efece4' },
    default: 'paper',
  },
  ink: { type: 'color', free: true, options: { ink: '#1b1f2a', black: '#111111', graphite: '#2e3138' }, default: 'ink' },
  accent: {
    type: 'color',
    free: true,
    options: { inkBlue: '#2a4fb8', navy: '#1d3576', teal: '#1f6f6b' },
    default: 'inkBlue',
    hint: 'One job: commands, links and the mark beside a record name.',
  },
  face: { type: 'enum', options: faceOptions, default: 'oldStyle', hint: 'Prose face. Commands stay mono.' },
  base: { type: 'range', min: 15, max: 19, step: 0.5, unit: 'px', default: 17, label: 'Body size' },
  measure: { type: 'range', min: 880, max: 1280, step: 20, unit: 'px', default: 1120, label: 'Page width' },
  section: {
    type: 'range',
    min: 22,
    max: 40,
    step: 1,
    unit: 'px',
    default: 30,
    label: 'Section heading',
    hint: 'One size for records and limits alike, so they cannot drift apart.',
  },
  form: {
    type: 'enum',
    options: { columns: 'columns', hanging: 'hanging' },
    default: 'columns',
    label: 'Ledger form',
    hint: 'columns: record | skips | when | kept. hanging: the name in the margin, the rest as one sentence.',
  },
  rule: { type: 'range', min: 0.5, max: 2, step: 0.5, unit: 'px', default: 1, label: 'Rule weight' },
  numbered: { type: 'toggle', default: true, label: 'Number the sections' },
  outputs: { type: 'toggle', default: true, label: 'Output under each record' },
  pitch: {
    size: { type: 'range', min: 28, max: 64, step: 1, unit: 'px', default: 44 },
    weight: { type: 'range', min: 400, max: 700, step: 100, default: 400 },
  },
})

const MONO = FACES.mono

function Output({ lines, step }: { lines: readonly string[]; step?: string }) {
  return (
    <div className="lg-out">
      {step ? <p className="lg-step">{step}</p> : null}
      <pre>
        {lines.map((l, i) => (
          <span key={i} className={l.startsWith('$') ? 'lg-cmd' : undefined}>
            {l}
            {'\n'}
          </span>
        ))}
      </pre>
    </div>
  )
}

function Section({ id, n, numbered, title, children }: { id: string; n: number; numbered: boolean; title: string; children: ReactNode }) {
  return (
    <section data-atelier={id} id={id} className="lg-section">
      <h2 data-atelier="heading" className="lg-h2">
        {numbered ? <span className="lg-num">{n}</span> : null}
        {title}
      </h2>
      {children}
    </section>
  )
}

function Commands({ rows }: { rows: readonly { cmd: string; note: string }[] }) {
  return (
    <div className="lg-cmds">
      {rows.map((c) => (
        <div key={c.cmd} className="lg-cmdrow">
          <code>{c.cmd}</code>
          <span>{c.note}</span>
        </div>
      ))}
    </div>
  )
}

export default function Design(p: Props<typeof controls>) {
  const { paper, ink, accent, face, base, measure, section, form, rule, numbered, outputs, pitch } = p
  const muted = mix(ink, paper, 0.32)
  const hair = mix(ink, paper, 0.78)
  const well = mix(ink, paper, 0.955)
  const [unit, print, pass] = RECORDS
  const hanging = form === 'hanging'

  // Session lines, condensed to the one or two that show each record at work.
  const proofOut = { step: SESSION[1].step, lines: [SESSION[1].lines[0], SESSION[1].lines[2]] }
  const passOut = { step: SESSION[1].step, lines: [SESSION[1].lines[0], SESSION[1].lines[1]] }
  const printOut = { step: SESSION[2].step, lines: [SESSION[2].lines[2]] }
  const killedOut = { step: SESSION[3].step, lines: SESSION[3].lines }

  const details: Record<string, ReactNode> = {
    [unit.name]: (
      <>
        <div className="lg-killed">
          <p className="lg-sub">{KILLED.headline}</p>
          <p>{KILLED.body}</p>
        </div>
        {outputs ? (
          <>
            <Output {...proofOut} />
            <Output {...killedOut} />
          </>
        ) : null}
      </>
    ),
    [print.name]: (
      <>
        <p className="lg-sub">What a print allows to change, and still skip</p>
        <ol className="lg-rules">
          {PRINT_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        {outputs ? <Output {...printOut} /> : null}
      </>
    ),
    [pass.name]: outputs ? <Output {...passOut} /> : null,
  }

  // The unit proof's "kept" cell says only when; the killed run below it says the rest.
  const kept: Record<string, string> = {
    [unit.name]: 'The moment the file passes.',
    [print.name]: print.kept,
    [pass.name]: pass.kept,
  }

  const limits = [
    { label: 'Always runs', text: LIMITS.alwaysRuns },
    { label: 'Not recorded', text: LIMITS.blind },
    { label: 'Only assumed', text: LIMITS.assumptions },
  ]

  const vars = {
    '--paper': paper,
    '--ink': ink,
    '--muted': muted,
    '--hair': hair,
    '--well': well,
    '--accent': accent,
    '--rule': `${rule}px`,
    '--h2': `${section}px`,
    '--base': `${base}px`,
    '--measure': `${measure}px`,
    '--face': face.family,
    '--adjust': String(face.adjust),
    '--mono': MONO,
  } as CSSProperties

  return (
    <div className="lg-page" style={vars}>
      <style>{CSS}</style>
      <div className="lg-wrap">
        <header data-atelier="masthead" className="lg-mast">
          <p className="lg-name">skore</p>
          <h1 data-atelier="pitch" className="lg-pitch" style={{ '--pitch': `${pitch.size}px`, fontWeight: pitch.weight } as CSSProperties}>
            {PITCH}
          </h1>
          <nav className="lg-nav" data-atelier="nav">
            <a href="#records">Records</a>
            <a href="#limits">Limits</a>
            <a href="#ci">CI</a>
            <a href="#install">Install</a>
            <span className="lg-navsep" aria-hidden="true" />
            {LINKS.map((l) => (
              <a key={l.href} href={l.href}>
                {l.label}
              </a>
            ))}
          </nav>
        </header>

        <Section id="records" n={1} numbered={numbered} title="What it keeps">
          <p className="lg-lede">
            Three kinds of record. Each one lets skore skip something, under one condition.
          </p>
          <div className={`lg-ledger ${hanging ? 'is-hanging' : 'is-columns'}`} role="table">
            {hanging ? null : (
              <div className="lg-row lg-head" role="row">
                <span role="columnheader">Record</span>
                <span role="columnheader">Skips</span>
                <span role="columnheader">When</span>
                <span role="columnheader">Kept</span>
              </div>
            )}
            {RECORDS.map((r) => (
              <div key={r.name} className="lg-row" role="row" data-atelier="record">
                <h3 className="lg-kind" role="rowheader">
                  {r.name}
                </h3>
                {hanging ? (
                  <p className="lg-sentence">
                    Skips {r.skips} when {r.when} <span className="lg-keptline">Kept: {kept[r.name]}</span>
                  </p>
                ) : (
                  <>
                    <p className="lg-cell" role="cell" data-label="Skips">
                      {r.skips}
                    </p>
                    <p className="lg-cell" role="cell" data-label="When">
                      {r.when}
                    </p>
                    <p className="lg-cell" role="cell" data-label="Kept">
                      {kept[r.name]}
                    </p>
                  </>
                )}
                {details[r.name] ? <div className="lg-detail">{details[r.name]}</div> : null}
              </div>
            ))}
          </div>
        </Section>

        <Section id="limits" n={2} numbered={numbered} title="What it cannot see">
          <p className="lg-lede">These are claims about skore as much as the three above are.</p>
          <div className="lg-ledger is-limits">
            {limits.map((l) => (
              <div key={l.label} className="lg-row" data-atelier="limit">
                <h3 className="lg-kind">{l.label}</h3>
                <p className="lg-sentence">{l.text}</p>
              </div>
            ))}
            <div className="lg-row" data-atelier="explain">
              <h3 className="lg-kind">Asking why</h3>
              <div className="lg-sentence lg-wide">
                <p>{EXPLAIN.intro}</p>
                <Output lines={EXPLAIN.output} />
              </div>
            </div>
          </div>
        </Section>

        <Section id="ci" n={3} numbered={numbered} title="On CI">
          <p className="lg-para">{CI.body}</p>
          <Commands rows={CI.commands} />
          <p className="lg-para lg-caveat">{CI.caveat}</p>
        </Section>

        <Section id="install" n={4} numbered={numbered} title="Install and run">
          <pre className="lg-install">
            <span className="lg-cmd">{INSTALL.command}</span>
          </pre>
          <p className="lg-para">{INSTALL.needs}</p>
          <Commands rows={USE.commands} />
          <p className="lg-para">{USE.where}</p>
          <Output step={SESSION[0].step} lines={SESSION[0].lines} />
        </Section>

        <footer data-atelier="links" className="lg-foot">
          <span>skore</span>
          {LINKS.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
          ))}
        </footer>
      </div>
    </div>
  )
}

// No backticks in the comments below: this is a template literal.
const CSS = `
.lg-page { background: var(--paper); color: var(--ink); min-height: 100vh;
  font-family: var(--face); font-size-adjust: var(--adjust); font-size: var(--base); line-height: 1.55; }
.lg-page * { box-sizing: border-box; }
.lg-page p, .lg-page h1, .lg-page h2, .lg-page h3, .lg-page ol, .lg-page pre { margin: 0; }
.lg-wrap { max-width: var(--measure); margin: 0 auto; padding: 72px 48px 56px; }
.lg-page a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }
.lg-page code, .lg-page pre { font-family: var(--mono); font-size-adjust: none; font-size: 0.82em; }

.lg-mast { padding-bottom: 40px; border-bottom: calc(var(--rule) * 2) solid var(--ink); }
.lg-name { font-family: var(--mono); font-size-adjust: none; font-size: 15px; letter-spacing: 0.02em; color: var(--accent); margin-bottom: 18px; }
.lg-pitch { font-size: var(--pitch); line-height: 1.12; letter-spacing: -0.012em; max-width: 22ch; }
.lg-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; margin-top: 28px; font-size: 0.92em; }
.lg-navsep { width: var(--rule); height: 1em; background: var(--hair); }

.lg-section { padding-top: 56px; }
.lg-h2 { font-size: var(--h2); font-weight: 400; line-height: 1.2; letter-spacing: -0.01em; display: flex; gap: 0.6em; align-items: baseline; }
.lg-num { font-family: var(--mono); font-size-adjust: none; font-size: 0.5em; color: var(--muted); }
.lg-lede { color: var(--muted); margin-top: 10px; max-width: 60ch; }
.lg-para { max-width: 66ch; margin-top: 18px; }
.lg-caveat { color: var(--muted); }

/* The ledger: rules between rows, no boxes. */
.lg-ledger { margin-top: 26px; border-top: var(--rule) solid var(--ink); }
.lg-row { display: grid; column-gap: 28px; padding: 18px 0 20px; border-bottom: var(--rule) solid var(--hair); }
.lg-row:last-child { border-bottom-color: var(--ink); }
.is-columns .lg-row { grid-template-columns: 10rem minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.2fr); }
.is-hanging .lg-row, .is-limits .lg-row { grid-template-columns: 10rem minmax(0, 1fr); }
.lg-head { padding: 8px 0; font-family: var(--mono); font-size-adjust: none; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
.lg-kind { font-size: 1.12em; font-weight: 600; line-height: 1.35; }
.is-columns .lg-kind, .is-hanging .lg-kind { font-style: italic; }
.lg-kind::before { content: ''; display: inline-block; width: 0.42em; height: 0.42em; background: var(--accent); margin-right: 0.5em; vertical-align: 0.14em; }
.is-limits .lg-kind::before { background: transparent; border: var(--rule) solid var(--accent); }
.lg-sentence { max-width: 64ch; }
.lg-sentence.lg-wide { max-width: none; }
.lg-wide > p { max-width: 64ch; }
.lg-keptline { display: block; color: var(--muted); margin-top: 6px; }
.lg-detail { grid-column: 2 / -1; margin-top: 16px; display: grid; gap: 14px; max-width: 72ch; }
.lg-sub { font-style: italic; font-weight: 600; }
.lg-killed p + p { margin-top: 4px; }
.lg-rules { padding-left: 1.4em; margin-top: -8px; }
.lg-rules li + li { margin-top: 4px; }

.lg-out { display: grid; gap: 6px; }
.lg-out .lg-step { color: var(--muted); font-size: 0.92em; }
.lg-out pre, .lg-install { background: var(--well); padding: 12px 16px; overflow-x: auto; line-height: 1.6; border-top: var(--rule) solid var(--hair); }
.lg-cmd { color: var(--accent); }
.lg-sentence .lg-out { margin-top: 12px; }
.lg-page .lg-install { margin-top: 24px; font-size: 0.9em; }
.lg-section > .lg-out { margin-top: 22px; }

.lg-cmds { margin-top: 22px; border-top: var(--rule) solid var(--ink); }
.lg-cmdrow { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 28px; padding: 11px 0; border-bottom: var(--rule) solid var(--hair); align-items: baseline; }
.lg-cmdrow code { color: var(--accent); overflow-wrap: anywhere; }
.lg-cmdrow span { color: var(--muted); }

.lg-foot { margin-top: 64px; padding-top: 18px; border-top: calc(var(--rule) * 2) solid var(--ink); display: flex; flex-wrap: wrap; gap: 10px 22px; font-size: 0.92em; }
.lg-foot span { font-family: var(--mono); font-size-adjust: none; color: var(--muted); margin-right: auto; }

/* Phone: every ledger row stacks; the column becomes a label over its value. */
@media (max-width: 760px) {
  .lg-wrap { padding: 40px 20px 40px; }
  .lg-pitch { font-size: min(var(--pitch), 34px); }
  .lg-section { padding-top: 44px; }
  .lg-h2 { font-size: calc(var(--h2) * 0.85); }
  .lg-head { display: none; }
  .is-columns .lg-row, .is-hanging .lg-row, .is-limits .lg-row { grid-template-columns: minmax(0, 1fr); row-gap: 10px; }
  .lg-cell::before { content: attr(data-label); display: block; font-family: var(--mono); font-size-adjust: none; font-size: 11px;
    letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin-bottom: 2px; }
  .lg-detail { grid-column: 1; margin-top: 8px; }
  .lg-cmdrow { grid-template-columns: minmax(0, 1fr); gap: 4px; }
}
`

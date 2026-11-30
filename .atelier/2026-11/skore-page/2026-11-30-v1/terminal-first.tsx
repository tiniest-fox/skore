import type { CSSProperties, ReactNode } from 'react'
import { contrast, defineControls, defineMeta, mix, type Props } from 'atelier'
import { CI, EXPLAIN, FACES, INSTALL, KILLED, LIMITS, LINKS, PITCH, PRINT_RULES, RECORDS, SESSION, USE } from './shared'

/**
 * Terminal First — the page is a run, annotated.
 *
 * The spine is SESSION: four runs of the same command, each one a terminal block
 * with a note that says what just happened. Everything after it (explain, the
 * records, the limits, CI, install) keeps the same shape, a note beside a
 * terminal, so a reader who has learned to read one row can read the whole page.
 *
 * What moves between 390 and 1280 (one real width query, at 760px, in STYLE):
 *   - at 1280 each row is two columns, the note in a fixed-width column beside the
 *     terminal (left or right, the "notes" knob); the records and the limits sit
 *     three across.
 *   - at 390 every row is one column and the note sits between the blocks, above
 *     the terminal it annotates; records and limits stack. Terminal lines wrap with
 *     a hanging indent rather than scroll sideways, so no output is cut off.
 *   - the headline and terminal text step down (the phone sizes are fixed fractions
 *     of the knobs), and the page gutter narrows from 48px to 18px.
 */
export const meta = defineMeta({
  name: 'Terminal First',
  claim: 'The page is a terminal session, annotated',
  why: 'A first run records, a second skips, a changed function reruns only its tests, and a killed run keeps what it proved — prose annotates each step, beside it on a desk and between its blocks on a phone. The difference between a unit proof and a print comes second, and a reader who skims past terminals learns little.',
})

export const controls = defineControls({
  // One dark ground, one ink, one signal. The signal marks only what skore skipped
  // or kept (the check mark, "already proven", "passed on this tree before"), so
  // its color always means "proven" and nothing else.
  ground: {
    type: 'color',
    free: true,
    options: { carbon: '#0e1110', black: '#0a0a0b', slate: '#11151a' },
    default: 'carbon',
    label: 'Ground',
  },
  ink: {
    type: 'color',
    free: true,
    options: { bone: '#d8dcd6', paper: '#e9e6dd', grey: '#c4c8c2' },
    default: 'bone',
    label: 'Ink',
  },
  signal: {
    type: 'color',
    free: true,
    options: { green: '#7fd18b', amber: '#e3b341' },
    default: 'green',
    label: 'Signal',
    hint: 'Marks what was proven or skipped, and nothing else.',
  },
  measure: { type: 'range', min: 880, max: 1400, step: 20, unit: 'px', default: 1120, label: 'Page width' },
  rhythm: {
    type: 'range',
    min: 24,
    max: 96,
    step: 4,
    unit: 'px',
    default: 48,
    label: 'Space between steps',
  },

  heading: {
    size: { type: 'range', min: 28, max: 64, step: 1, unit: 'px', default: 44 },
    weight: { type: 'range', min: 400, max: 700, step: 50, default: 500 },
    face: {
      type: 'enum',
      options: { prose: 'prose', mono: 'mono' },
      default: 'prose',
      hint: 'prose follows the notes face; mono makes the pitch read as output.',
    },
  },

  // The annotations: the page's prose.
  notes: {
    side: {
      type: 'enum',
      options: { left: 'left', right: 'right' },
      default: 'left',
      hint: 'Desk only. On a phone the note always sits above its block.',
    },
    width: { type: 'range', min: 240, max: 460, step: 10, unit: 'px', default: 330, label: 'Column width' },
    // A bundle: a face is not a drop-in, so each carries the size it reads well at.
    face: {
      type: 'enum',
      options: {
        charter: { family: FACES.transitional, size: 17, leading: 1.5 },
        iowan: { family: FACES.oldStyle, size: 17, leading: 1.5 },
        grotesque: { family: FACES.grotesque, size: 16, leading: 1.5 },
        system: { family: FACES.system, size: 16, leading: 1.5 },
      },
      default: 'charter',
    },
    numbered: { type: 'toggle', default: true, label: 'Number the steps', hint: 'The order is the argument.' },
  },

  terminal: {
    size: { type: 'range', min: 12, max: 17, step: 0.5, unit: 'px', default: 14 },
    // How a block separates from the ground. One of tint or rule, never both
    // (habits: one of shadow, border or tint per surface).
    frame: {
      type: 'enum',
      options: { tint: 'tint', rule: 'rule', bare: 'bare' },
      default: 'tint',
    },
    radius: { type: 'range', min: 0, max: 10, step: 1, unit: 'px', default: 4 },
    title: { type: 'toggle', default: true, label: 'Show working directory', hint: 'A ~/project line on each block.' },
  },
})

type P = Props<typeof controls>

// Real width query; a container would not do, because the iframe is the viewport.
const STYLE = `
.tf-page { padding: 28px 18px 56px; }
.tf-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.tf-three { display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
.tf-h1 { font-size: calc(var(--h1) * 0.68); }
.tf-term { font-size: calc(var(--term) * 0.9); }
@media (min-width: 760px) {
  .tf-page { padding: 48px 48px 96px; }
  .tf-row { grid-template-columns: var(--note) minmax(0, 1fr); gap: 40px; align-items: start; }
  .tf-row[data-side="right"] { grid-template-columns: minmax(0, 1fr) var(--note); }
  .tf-row[data-side="right"] > .tf-note { order: 2; }
  .tf-three { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px; }
  .tf-h1 { font-size: var(--h1); }
  .tf-term { font-size: var(--term); }
}
.tf-line { white-space: pre-wrap; overflow-wrap: anywhere; padding-left: 2ch; text-indent: -2ch; }
.tf-page a { text-underline-offset: 3px; }
.tf-page a:hover { color: var(--signal); }
`

/** Derived tones. Each is measured against the ground rather than guessed. */
function tones(p: P) {
  const dim = mix(p.ground, p.ink, 0.66)
  return {
    dim,
    faint: mix(p.ground, p.ink, 0.16),
    termBg: mix(p.ground, p.ink, 0.045),
    dimOk: contrast(dim, p.ground) >= 4.5,
  }
}

/** Colors the parts of a line that say something was proven or skipped. */
function Line({ text, p, dim }: { text: string; p: P; dim: string }) {
  if (text.startsWith('$ ')) {
    return (
      <div className="tf-line">
        <span style={{ color: dim }}>$ </span>
        <span style={{ color: p.ink, fontWeight: 600 }}>{text.slice(2)}</span>
      </div>
    )
  }
  if (text.startsWith('# ')) {
    return (
      <div className="tf-line" style={{ color: dim }}>
        {text}
      </div>
    )
  }
  const parts = text.split(/(\b[1-9]\d* already proven(?: \([^)]*\))?|passed on this tree before|^✓)/)
  return (
    <div className="tf-line">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} style={{ color: p.signal }}>
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </div>
  )
}

function Terminal({ lines, p, label = 'terminal' }: { lines: string[]; p: P; label?: string }) {
  const t = tones(p)
  const frame: CSSProperties =
    p.terminal.frame === 'tint'
      ? { background: t.termBg }
      : p.terminal.frame === 'rule'
        ? { border: `1px solid ${t.faint}` }
        : { paddingLeft: 0, paddingRight: 0 }
  return (
    <div
      data-atelier="terminal"
      aria-label={label}
      className="tf-term"
      style={{
        fontFamily: FACES.mono,
        lineHeight: 1.65,
        color: p.ink,
        borderRadius: `${p.terminal.radius}px`,
        padding: '14px 18px 16px',
        ...frame,
      }}
    >
      {p.terminal.title && (
        <div style={{ color: t.dim, fontSize: '0.86em', marginBottom: 8 }}>~/project</div>
      )}
      {lines.map((line, i) => (
        <Line key={i} text={line} p={p} dim={t.dim} />
      ))}
    </div>
  )
}

/** A note beside (desk) or above (phone) the block it explains. */
function Row({ p, children, tag }: { p: P; children: [ReactNode, ReactNode]; tag?: string }) {
  const [note, block] = children
  return (
    <div className="tf-row" data-side={p.notes.side} data-atelier={tag}>
      <div className="tf-note" data-atelier="notes">
        {note}
      </div>
      <div style={{ minWidth: 0 }}>{block}</div>
    </div>
  )
}

function Note({ p, n, title, children }: { p: P; n?: string; title: string; children?: ReactNode }) {
  const t = tones(p)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
        {/* The number encodes the order of the runs, which is the argument. */}
        {n && p.notes.numbered && (
          <span style={{ fontFamily: FACES.mono, fontSize: 13, color: t.dim, flex: 'none' }}>{n}</span>
        )}
        <h3 style={{ fontWeight: 600, color: p.ink, fontSize: '1.06em', lineHeight: 1.35 }}>{title}</h3>
      </div>
      {children && (
        <div
          style={{
            color: t.dim,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            paddingLeft: n && p.notes.numbered ? 'calc(2ch + 12px)' : 0,
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

/** A section opens with a rule and a plain heading, in the notes face. */
function SectionHead({ p, children }: { p: P; children: ReactNode }) {
  const t = tones(p)
  return (
    <h2
      style={{
        fontFamily: p.notes.face.family,
        fontSize: '1.45em',
        fontWeight: 500,
        color: p.ink,
        borderTop: `1px solid ${t.faint}`,
        paddingTop: 22,
        letterSpacing: '-0.01em',
      }}
    >
      {children}
    </h2>
  )
}

/** A mono label for a field of a record or a limit. */
function Key({ p, children }: { p: P; children: ReactNode }) {
  const t = tones(p)
  return <span style={{ fontFamily: FACES.mono, fontSize: 13, color: t.dim }}>{children}</span>
}

export default function TerminalFirst(p: P) {
  const t = tones(p)
  const killedIndex = SESSION.length - 1
  const vars = {
    '--note': `${p.notes.width}px`,
    '--h1': `${p.heading.size}px`,
    '--term': `${p.terminal.size}px`,
    '--signal': p.signal,
  } as CSSProperties

  return (
    <div
      className="min-h-screen w-full"
      style={{
        ...vars,
        background: p.ground,
        color: p.ink,
        fontFamily: p.notes.face.family,
        fontSize: p.notes.face.size,
        lineHeight: p.notes.face.leading,
      }}
    >
      <style>{STYLE}</style>
      <div className="tf-page mx-auto flex flex-col" style={{ maxWidth: p.measure, gap: p.rhythm * 1.4 }}>
        {/* ── The pitch, then straight into the run. ── */}
        <header data-atelier="pitch" className="flex flex-col" style={{ gap: 18 }}>
          <div className="flex flex-wrap items-baseline justify-between" style={{ gap: 12 }}>
            <span style={{ fontFamily: FACES.mono, fontSize: 15, fontWeight: 700, color: p.ink }}>skore</span>
            <nav data-atelier="links" className="flex flex-wrap" style={{ gap: 18, fontFamily: FACES.mono, fontSize: 13 }}>
              {LINKS.map((l) => (
                <a key={l.label} href={l.href} style={{ color: t.dim, textDecoration: 'underline' }}>
                  {l.label}
                </a>
              ))}
            </nav>
          </div>
          <h1
            data-atelier="heading"
            className="tf-h1"
            style={{
              fontFamily: p.heading.face === 'mono' ? FACES.mono : p.notes.face.family,
              fontWeight: p.heading.weight,
              lineHeight: 1.15,
              letterSpacing: p.heading.face === 'mono' ? '-0.03em' : '-0.015em',
              maxWidth: '22ch',
            }}
          >
            {PITCH}
          </h1>
          <p style={{ color: t.dim, maxWidth: '52ch' }}>
            Here is skore at work on a project with 42 test files.
          </p>
        </header>

        {/* ── The spine: four runs. ── */}
        <section data-atelier="session" className="flex flex-col" style={{ gap: p.rhythm }}>
          {SESSION.map((s, i) => (
            <Row key={s.step} p={p}>
              {i === killedIndex ? (
                <Note p={p} n={`0${i + 1}`} title={KILLED.headline}>
                  <p>{s.step}</p>
                  <p>{KILLED.body}</p>
                </Note>
              ) : (
                <Note p={p} n={`0${i + 1}`} title={s.step} />
              )}
              <Terminal lines={s.lines} p={p} label={s.step} />
            </Row>
          ))}

          <Row p={p} tag="explain">
            <Note p={p} n="05" title={EXPLAIN.intro} />
            <Terminal lines={["$ skore --explain 'pnpm test'", ...EXPLAIN.output]} p={p} label="explain" />
          </Row>
        </section>

        {/* ── What it keeps: the difference between a unit proof and a print. ── */}
        <section data-atelier="records" className="flex flex-col" style={{ gap: 28 }}>
          <SectionHead p={p}>What skore keeps, and when each one skips</SectionHead>
          <div className="tf-three">
            {RECORDS.map((r) => (
              <article key={r.name} className="flex flex-col" style={{ gap: 10 }}>
                <h3 style={{ fontFamily: FACES.mono, fontSize: 15, fontWeight: 600, color: p.signal }}>{r.name}</h3>
                <p>
                  <Key p={p}>skips </Key>
                  {r.skips}
                </p>
                <p>
                  <Key p={p}>when </Key>
                  {r.when}
                </p>
                <p style={{ color: t.dim }}>{r.kept}</p>
              </article>
            ))}
          </div>
          <div data-atelier="print-rules" className="flex flex-col" style={{ gap: 10, maxWidth: 760 }}>
            <h3 style={{ fontWeight: 600 }}>What a print lets change, and still skip</h3>
            <ol className="flex flex-col" style={{ gap: 6 }}>
              {PRINT_RULES.map((rule, i) => (
                <li key={rule} className="flex" style={{ gap: 12 }}>
                  <Key p={p}>{i + 1}.</Key>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── The limits, at the same size as everything else. ── */}
        <section data-atelier="limits" className="flex flex-col" style={{ gap: 28 }}>
          <SectionHead p={p}>What it cannot see</SectionHead>
          <div className="tf-three">
            {[
              { key: 'always runs', text: LIMITS.alwaysRuns },
              { key: 'not recorded', text: LIMITS.blind },
              { key: 'assumed', text: LIMITS.assumptions },
            ].map((l) => (
              <article key={l.key} className="flex flex-col" style={{ gap: 10 }}>
                <h3 style={{ fontFamily: FACES.mono, fontSize: 15, fontWeight: 600, color: p.ink }}>{l.key}</h3>
                <p>{l.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── CI: the same row shape, commands with their notes as comments. ── */}
        <section data-atelier="ci" className="flex flex-col" style={{ gap: 28 }}>
          <SectionHead p={p}>On CI</SectionHead>
          <Row p={p}>
            <Note p={p} title={CI.body}>
              <p>{CI.caveat}</p>
            </Note>
            <Terminal lines={CI.commands.flatMap((c) => [`# ${c.note}`, `$ ${c.cmd}`])} p={p} label="ci" />
          </Row>
        </section>

        {/* ── Install and use. ── */}
        <section data-atelier="install" className="flex flex-col" style={{ gap: 28 }}>
          <SectionHead p={p}>Install</SectionHead>
          <Row p={p}>
            <Note p={p} title={INSTALL.needs} />
            <Terminal lines={[`$ ${INSTALL.command}`]} p={p} label="install" />
          </Row>
          <Row p={p} tag="use">
            <Note p={p} title={USE.where} />
            <Terminal lines={USE.commands.flatMap((c) => [`# ${c.note}`, `$ ${c.cmd}`])} p={p} label="use" />
          </Row>
        </section>

        <footer
          className="flex flex-wrap justify-between"
          style={{ gap: 12, fontFamily: FACES.mono, fontSize: 13, color: t.dim, borderTop: `1px solid ${t.faint}`, paddingTop: 18 }}
        >
          <span>skore</span>
          <span className="flex flex-wrap" style={{ gap: 18 }}>
            {LINKS.map((l) => (
              <a key={l.label} href={l.href} style={{ color: t.dim, textDecoration: 'underline' }}>
                {l.label}
              </a>
            ))}
          </span>
          {!t.dimOk && <span style={{ color: p.ink }}>secondary ink below 4.5:1 on this ground</span>}
        </footer>
      </div>
    </div>
  )
}

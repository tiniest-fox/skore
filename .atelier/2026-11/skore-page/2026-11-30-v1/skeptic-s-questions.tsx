import { blend, contrast, defineControls, defineMeta, mix, type Props } from 'atelier'
import type { CSSProperties, ReactNode } from 'react'
import {
  CI,
  EXPLAIN,
  FACES,
  INSTALL,
  KILLED,
  LIMITS,
  LINKS,
  PITCH,
  PRINT_RULES,
  RECORDS,
  SESSION,
  USE,
} from './shared'

/**
 * Skeptic's Questions — a direction for "skore-page".
 *
 * The page is an argument with a doubtful reader: the pitch and the install line
 * at the top, then the questions that reader asks, each answered in a few
 * sentences with code where code helps. Answers are always visible — this is
 * not an accordion FAQ — so the limits sit in the run of answers, not in a footnote.
 *
 * What moves between 390 and 1280:
 *   - desk (min-width 900px): the question index is a sticky column beside the
 *     answers, so any question is one click away while reading another.
 *   - phone: the index collapses into one wrapped line of numbered jump links
 *     above the first question; the header's links drop under the pitch; code
 *     scrolls sideways inside its block rather than wrapping a command.
 */
export const meta = defineMeta({
  name: "Skeptic's Questions",
  claim: 'The page is the questions a doubtful reader asks, answered briefly',
  why: 'What does it skip? What if my run is killed? Does CI get the benefit? When is it wrong? — each answered in two or three sentences, with code where code helps, so the limits read as an answer rather than a caveat. It is the hardest to scan for one option, and it is the most text.',
})

export const controls = defineControls({
  // Warm paper, brown-black ink, one red-orange: the palette the position was
  // proposed with. Free, because these are starting points, not a system.
  bg: {
    type: 'color',
    free: true,
    options: { paper: '#faf6f0', bone: '#f2ebdf', white: '#ffffff' },
    default: 'paper',
    label: 'Background',
  },
  ink: {
    type: 'color',
    free: true,
    options: { umber: '#2a211c', black: '#151311', slate: '#23272d' },
    default: 'umber',
    label: 'Text',
  },
  accent: {
    type: 'color',
    free: true,
    options: { vermilion: '#d4502a', rust: '#b1401c', blue: '#2f5d8a' },
    default: 'vermilion',
    hint: 'Question numbers, the install prompt and link underlines. Nothing else.',
  },
  // A bundle: choosing a face means choosing the leading that face reads at.
  face: {
    type: 'enum',
    options: {
      transitional: { family: FACES.transitional, leading: 1.55 },
      oldStyle: { family: FACES.oldStyle, leading: 1.6 },
      grotesque: { family: FACES.grotesque, leading: 1.5 },
      system: { family: FACES.system, leading: 1.5 },
    },
    default: 'transitional',
    hint: 'Answers are read, not scanned, so a text serif is the recommendation.',
  },
  textSize: { type: 'range', min: 15, max: 20, step: 0.5, unit: 'px', default: 17.5, label: 'Answer size' },
  measure: {
    type: 'range',
    min: 520,
    max: 780,
    step: 10,
    unit: 'px',
    default: 640,
    label: 'Answer width',
    hint: 'The answers column. About 70 characters at the default size.',
  },
  rhythm: {
    type: 'range',
    min: 32,
    max: 128,
    step: 4,
    unit: 'px',
    default: 76,
    label: 'Space between questions',
  },
  index: {
    type: 'enum',
    options: { side: 'side', none: 'none' },
    default: 'side',
    hint: 'side: a sticky column of the questions on desk, a line of numbers on phone.',
  },

  pitch: {
    size: { type: 'range', min: 30, max: 72, step: 1, unit: 'px', default: 50, hint: 'At desk; phone takes 64% of this.' },
    weight: { type: 'range', min: 400, max: 800, step: 50, default: 500 },
    tracking: { type: 'range', min: -0.04, max: 0.01, step: 0.005, unit: 'em', default: -0.02 },
  },
  question: {
    marker: {
      type: 'enum',
      options: { numeral: 'numeral', q: 'q', none: 'none' },
      default: 'numeral',
      hint: 'numeral: 01, 02 … in the accent. q: a hanging Q. none: the question alone.',
    },
    face: {
      type: 'enum',
      options: { match: 'inherit', sans: FACES.grotesque, mono: FACES.mono },
      default: 'match',
      hint: 'match uses the answer face; sans sets the questions apart from the answers.',
    },
    size: { type: 'range', min: 20, max: 40, step: 1, unit: 'px', default: 28 },
    weight: { type: 'range', min: 400, max: 800, step: 50, default: 600 },
    italic: { type: 'toggle', default: false, hint: 'Set the question as a voice other than the page’s.' },
  },
  code: {
    tint: {
      type: 'range',
      min: 0,
      max: 0.14,
      step: 0.01,
      default: 0.055,
      hint: 'How much ink is laid over the paper behind code. 0 leaves only a rule.',
    },
    size: { type: 'range', min: 12, max: 16, step: 0.5, unit: 'px', default: 13.5 },
  },
  limits: {
    style: {
      type: 'enum',
      options: { labeled: 'labeled', plain: 'plain' },
      default: 'labeled',
      hint: 'labeled leads each limit with a short name for it; plain gives the three sentences alone.',
    },
  },
})

type P = Props<typeof controls>

const QUESTIONS = [
  { id: 'skip', q: 'What does it skip?' },
  { id: 'know', q: 'How does it know a test still holds?' },
  { id: 'why', q: 'Can I see why a file ran?' },
  { id: 'killed', q: 'What if my run is killed?' },
  { id: 'stages', q: 'Does it skip lint and type checks too?' },
  { id: 'ci', q: 'Does CI get the benefit?' },
  { id: 'wrong', q: 'When is it wrong?' },
  { id: 'start', q: 'How do I start?' },
] as const

type QId = (typeof QUESTIONS)[number]['id']

const unitProof = RECORDS[0]
const print = RECORDS[1]
const pass = RECORDS[2]

// Short names a skeptic would say back. Rewordings of the three limits' own
// subjects, not new claims; the sentences under them are the facts verbatim.
const LIMIT_ROWS = [
  { label: 'It runs what it cannot account for.', body: LIMITS.alwaysRuns },
  { label: 'It does not see environment variables, the clock or randomness.', body: LIMITS.blind },
  { label: 'Some inputs it can only assume.', body: LIMITS.assumptions },
]

export default function Design(p: P) {
  const { bg, ink, accent, face, textSize, measure, rhythm, index, pitch, question, code, limits } = p

  const muted = blend(ink, 0.68, bg)
  const rule = blend(ink, 0.16, bg)
  const codeBg = blend(ink, code.tint, bg)
  // The accent as-is is for rules and underlines. Small accent text (numbers,
  // the $ prompt) is pulled toward the ink until it reads at 4.5:1 on the
  // darker of the two grounds it sits on, so any accent picked stays legible.
  const accentText = readableAccent(accent, ink, codeBg)

  const vars = {
    '--bg': bg,
    '--ink': ink,
    '--accent': accent,
    '--accent-text': accentText,
    '--muted': muted,
    '--rule': rule,
    '--code-bg': codeBg,
    '--code-size': `${code.size}px`,
    '--pitch-size': `${pitch.size}px`,
    '--q-size': `${question.size}px`,
    '--rhythm': `${rhythm}px`,
    '--measure': `${measure}px`,
  } as CSSProperties

  const answers: Record<QId, ReactNode> = {
    skip: (
      <>
        <p>
          Test files it has already proven, in one of two ways, each with its own condition. Stages that do not
          run file by file are skipped whole; that is further down.
        </p>
        <dl className="sq-defs">
          <dt>A {unitProof.name}</dt>
          <dd>
            skips {unitProof.skips} when {unitProof.when}
          </dd>
          <dt>A {print.name}</dt>
          <dd>
            skips {print.skips} when {print.when}
          </dd>
        </dl>
        <Session steps={[SESSION[0], SESSION[1]]} />
      </>
    ),
    know: (
      <>
        <p>
          From what the test touched. A {print.name} is made by a hook that records every file the test read,
          every function it called and every process it started. The print holds only while:
        </p>
        <ul className="sq-list">
          {PRINT_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <Session steps={[SESSION[2]]} />
      </>
    ),
    why: (
      <>
        <p>Yes. {EXPLAIN.intro}</p>
        <Code lines={EXPLAIN.output.map((l) => ({ text: l }))} />
      </>
    ),
    killed: (
      <>
        <p className="sq-lead">{KILLED.headline}</p>
        <p>
          {KILLED.body}
        </p>
        <Session steps={[SESSION[3]]} />
      </>
    ),
    stages: (
      <>
        <p>
          Yes, as a whole. A {pass.name} skips {pass.skips}, when {pass.when} {pass.kept}
        </p>
        <Code lines={[{ text: SESSION[1].lines[0] }, { text: SESSION[1].lines[1] }]} />
      </>
    ),
    ci: (
      <>
        <p>{CI.body}</p>
        <Commands rows={CI.commands} />
        <p>{CI.caveat}</p>
      </>
    ),
    wrong: (
      <div data-atelier="limits">
        <p>Here is what it cannot see, said plainly. Only the second can skip a test wrongly.</p>
        <ol className={`sq-limits ${limits.style === 'labeled' ? 'is-labeled' : ''}`}>
          {LIMIT_ROWS.map((l) => (
            <li key={l.label}>
              {limits.style === 'labeled' && <strong>{l.label}</strong>} {l.body}
            </li>
          ))}
        </ol>
      </div>
    ),
    start: (
      <div data-atelier="use">
        <Code lines={[{ text: INSTALL.command, prompt: true }]} />
        <p className="sq-small">{INSTALL.needs}</p>
        <p>{USE.where}</p>
        <Commands rows={USE.commands} />
      </div>
    ),
  }

  const markerFor = (i: number) =>
    question.marker === 'numeral' ? String(i + 1).padStart(2, '0') : question.marker === 'q' ? 'Q' : null

  return (
    <div
      className="sq"
      style={{ ...vars, background: bg, color: ink, fontFamily: face.family, lineHeight: face.leading, fontSize: `${textSize}px` }}
    >
      <style>{CSS}</style>

      <header className="sq-top" data-atelier="pitch">
        <div className="sq-mast">
          <span className="sq-word">skore</span>
          <nav className="sq-links" data-atelier="links">
            {LINKS.map((l) => (
              <a key={l.label} href={l.href}>
                {l.label}
              </a>
            ))}
          </nav>
        </div>
        <h1
          className="sq-pitch"
          style={{ fontWeight: pitch.weight, letterSpacing: `${pitch.tracking}em` }}
        >
          {PITCH}
        </h1>
        <div className="sq-install" data-atelier="install">
          <Code lines={[{ text: INSTALL.command, prompt: true }]} />
          <p className="sq-small">{INSTALL.needs}</p>
        </div>
      </header>

      <div className={`sq-body ${index === 'side' ? 'has-index' : ''}`}>
        {index === 'side' && (
          <nav className="sq-index" data-atelier="index" aria-label="Questions">
            <p className="sq-index-head">{QUESTIONS.length} questions</p>
            <ol>
              {QUESTIONS.map((x, i) => (
                <li key={x.id}>
                  <a href={`#q-${x.id}`}>
                    <span className="sq-index-n">{i + 1}</span>
                    <span className="sq-index-q">{x.q}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        )}

        <main className="sq-questions" data-atelier="questions">
          {QUESTIONS.map((x, i) => {
            const m = markerFor(i)
            return (
              <section key={x.id} id={`q-${x.id}`} className="sq-q" data-atelier={`q-${x.id}`}>
                <h2
                  data-atelier="question"
                  className={m ? 'has-marker' : ''}
                  style={{
                    fontFamily: question.face,
                    fontWeight: question.weight,
                    fontStyle: question.italic ? 'italic' : 'normal',
                  }}
                >
                  {m && <span className={`sq-marker is-${question.marker}`}>{m}</span>}
                  {x.q}
                </h2>
                <div className="sq-a">{answers[x.id]}</div>
              </section>
            )
          })}
        </main>
      </div>

      <footer className="sq-foot">
        <span className="sq-word">skore</span>
        <nav className="sq-links">
          {LINKS.map((l) => (
            <a key={l.label} href={l.href}>
              {l.label}
            </a>
          ))}
        </nav>
      </footer>
    </div>
  )
}

function readableAccent(accent: string, ink: string, ground: string) {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(accent, ink, t)
    if (contrast(c, ground) >= 4.5) return c
  }
  return ink
}

type Line = { text: string; prompt?: boolean }

function Code({ lines }: { lines: Line[] }) {
  return (
    <pre className="sq-code" data-atelier="code">
      <code>
        {lines.map((l, i) => (
          <span key={i} className="sq-line">
            {l.prompt && <span className="sq-prompt">$ </span>}
            {l.text}
            {'\n'}
          </span>
        ))}
      </code>
    </pre>
  )
}

// A session's lines already carry their own "$ ", so they go through as written;
// the step sentence sits above the block as the answer's own voice.
function Session({ steps }: { steps: ReadonlyArray<{ step: string; lines: readonly string[] }> }) {
  return (
    <div className="sq-session">
      {steps.map((s) => (
        <figure key={s.step}>
          <figcaption>{s.step}</figcaption>
          <Code lines={s.lines.map((t) => ({ text: t }))} />
        </figure>
      ))}
    </div>
  )
}

function Commands({ rows }: { rows: ReadonlyArray<{ cmd: string; note: string }> }) {
  return (
    <dl className="sq-cmds" data-atelier="code">
      {rows.map((r) => (
        <div key={r.cmd}>
          <dt>
            <code>{r.cmd}</code>
          </dt>
          <dd>{r.note}</dd>
        </div>
      ))}
    </dl>
  )
}

/*
 * Colors and sizes arrive as custom properties set from props on the root;
 * this sheet only says where they go and what moves at 900px.
 */
const CSS = `
.sq { min-height: 100vh; padding: 28px 20px 48px; -webkit-font-smoothing: antialiased; }
.sq a { color: inherit; text-decoration: underline; text-decoration-color: var(--accent); text-decoration-thickness: 1.5px; text-underline-offset: 3px; }
.sq code, .sq pre { font-family: ${FACES.mono}; }

.sq-top { max-width: 1120px; margin: 0 auto; }
.sq-mast { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 24px; }
.sq-word { font-family: ${FACES.mono}; font-size: 15px; font-weight: 700; letter-spacing: 0.02em; }
.sq-links { display: flex; gap: 20px; font-size: 15px; }
.sq-pitch { font-size: calc(var(--pitch-size) * 0.64); line-height: 1.12; margin: 40px 0 28px; max-width: 18em; text-wrap: balance; }
.sq-install { max-width: 560px; }
.sq-small { font-size: 0.85em; color: var(--muted); margin-top: 10px; }

.sq-body { max-width: 1120px; margin: 56px auto 0; border-top: 1px solid var(--rule); padding-top: 32px; }

/* Phone: the index is one wrapped line of numbers to jump by. */
.sq-index { margin-bottom: 40px; }
.sq-index-head { font-size: 13px; color: var(--muted); margin-bottom: 8px; }
.sq-index ol { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.sq-index a { display: inline-flex; text-decoration: none; }
.sq-index-n { font-family: ${FACES.mono}; font-size: 14px; color: var(--accent-text); min-width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--rule); }
.sq-index-q { display: none; }

.sq-questions { max-width: var(--measure); }
.sq-q + .sq-q { margin-top: var(--rhythm); }
.sq-q h2 { font-size: calc(var(--q-size) * 0.8); line-height: 1.2; margin: 0 0 16px; text-wrap: balance; }
.sq-marker { display: block; font-family: ${FACES.mono}; font-style: normal; font-weight: 500; font-size: 14px; color: var(--accent-text); margin-bottom: 6px; letter-spacing: 0.04em; }
.sq-marker.is-q { font-family: inherit; font-size: 1em; font-weight: inherit; display: inline; margin: 0 0.35em 0 0; }

.sq-a > * + *, .sq-a > div > * + * { margin-top: 16px; }
.sq-lead { font-weight: 700; }

.sq-defs { display: grid; grid-template-columns: 1fr; gap: 2px 20px; }
.sq-defs dt { font-weight: 700; margin-top: 8px; }
.sq-list, .sq-limits { padding-left: 1.3em; }
.sq-list li + li, .sq-limits li + li { margin-top: 8px; }
.sq-limits li::marker { color: var(--accent-text); font-family: ${FACES.mono}; font-size: 0.85em; }
.sq-limits strong { display: block; }

.sq-code { background: var(--code-bg); border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 12px 14px; margin: 0; font-size: var(--code-size); line-height: 1.6; overflow-x: auto; white-space: pre; }
.sq-prompt { color: var(--accent-text); user-select: none; }
.sq-session figure { margin: 0; }
.sq-session figure + figure { margin-top: 16px; }
.sq-session figcaption { font-size: 0.85em; color: var(--muted); margin-bottom: 6px; }

.sq-cmds { margin: 0; }
.sq-cmds > div { padding: 10px 0; border-top: 1px solid var(--rule); }
.sq-cmds > div:last-child { border-bottom: 1px solid var(--rule); }
.sq-cmds code { font-size: var(--code-size); overflow-wrap: anywhere; }
.sq-cmds dd { margin: 2px 0 0; font-size: 0.85em; color: var(--muted); }

.sq-foot { max-width: 1120px; margin: 96px auto 0; padding-top: 20px; border-top: 1px solid var(--rule); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; }

/* Desk: the index stands beside the answers and stays put while you read. */
@media (min-width: 900px) {
  .sq { padding: 40px 56px 64px; }
  .sq-pitch { font-size: var(--pitch-size); margin: 72px 0 36px; }
  .sq-body.has-index { display: grid; grid-template-columns: 240px minmax(0, var(--measure)); column-gap: 72px; }
  .sq-index { position: sticky; top: 32px; align-self: start; margin: 0; }
  .sq-index ol { display: block; }
  .sq-index li + li { margin-top: 10px; }
  .sq-index a { display: grid; grid-template-columns: 28px 1fr; align-items: baseline; font-size: 15px; line-height: 1.35; }
  .sq-index-n { min-width: 0; height: auto; border: 0; justify-content: flex-start; font-size: 12px; }
  .sq-index-q { display: inline; }
  .sq-index a:hover .sq-index-q { text-decoration: underline; text-decoration-color: var(--accent); }
  .sq-q h2 { font-size: var(--q-size); }
  .sq-marker.is-numeral { margin-bottom: 8px; }
  .sq-cmds > div { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 16px; align-items: baseline; }
  .sq-cmds dd { margin: 0; }
}
`

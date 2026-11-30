import { useEffect, useRef } from 'react'
import { defineControls, defineMeta, defineSpecimens, readableOn, type Props } from 'atelier'

/**
 * Four candidate marks for skore's favicon, as competing specimens of one design.
 *
 * They are specimens rather than four designs so that every mark is judged at the
 * same color, plate and stroke: knob values are stored per design, and a
 * comparison at different settings is not a comparison.
 *
 * Each specimen shows the mark the way a favicon is actually seen:
 *   - in a mock browser tab, at 16px, on a light and a dark tab strip;
 *   - at 32px (what a retina tab and a bookmark bar draw);
 *   - the 16px rasterization blown up 8x, pixel for pixel, so blur is visible.
 * Every mark is drawn on a 32-unit grid as an SVG string, because the shipped
 * favicon is an SVG file and an <img> of that string is exactly how a tab draws it.
 */

export const meta = defineMeta({
  name: 'Marks',
  claim: 'What should a tab say skore is?',
  why: 'Four answers on one sheet, at the sizes a favicon lives at: a letter, a nod to the name, a picture of the result, and a picture of the verb. Color is open and shared, so the marks differ only in what they depict.',
  frame: { width: 560, pad: 0 },
})

/** Each palette is a light-tab color and a dark-tab color: one mark ink cannot serve both grounds. */
const PALETTES = {
  'today blue': { light: '#3d5afe', dark: '#8c9eff' },
  'terminal green': { light: '#178a4a', dark: '#7fd18b' },
  'terminal amber': { light: '#a86a00', dark: '#e3b341' },
  'ledger ink-blue': { light: '#2a4fb8', dark: '#8fa8ef' },
  'skeptic red-orange': { light: '#d4502a', dark: '#f07a52' },
  'plain ink': { light: '#1b1f2a', dark: '#ececec' },
}

export const controls = defineControls({
  palette: {
    type: 'enum',
    options: PALETTES,
    default: 'today blue',
    hint: 'The page directions each proposed a palette; these are their accents, plus today’s blue.',
  },
  plate: {
    type: 'enum',
    options: { none: 'none', square: 'square', circle: 'circle' },
    default: 'square',
    hint: 'A filled plate behind the mark. With a plate, the mark reads on any tab ground.',
  },
  plateInk: {
    type: 'color',
    options: { auto: { value: 'auto', swatch: '#888888' }, white: '#ffffff', paper: '#f7f5ef', black: '#111111' },
    default: 'auto',
    label: 'Mark on plate',
    hint: 'Used when there is a plate. auto picks black or white by measured contrast, per tab ground.',
  },
  radius: { type: 'range', min: 0, max: 16, step: 1, default: 7, label: 'Plate radius', when: { plate: 'square' } },
  stroke: { type: 'range', min: 2, max: 5, step: 0.25, default: 3.5, hint: 'Line weight on the 32-unit grid. At 16px, 2 units is one pixel.' },
})

type V = Props<typeof controls>
type Kind = 'letter' | 'staff' | 'proven' | 'skip'

/** The mark's own geometry, in a 32×32 box, drawn in `ink`. */
function glyph(kind: Kind, ink: string, w: number, inset: boolean): string {
  // On a plate the mark shrinks toward the center so the plate's edge stays visible.
  const t = inset ? 'translate(16 16) scale(0.72) translate(-16 -16)' : ''
  // `line(n)` is a stroke at n times the weight. One stroke-width per element: an SVG
  // with a repeated attribute draws inline but fails to load as a favicon image.
  const line = (n: number) =>
    `stroke="${ink}" stroke-width="${w * n}" stroke-linecap="round" stroke-linejoin="round" fill="none"`
  const s = line(1)
  let body = ''
  switch (kind) {
    case 'letter':
      // A lowercase s, as a single stroke: legible at 16px because it is one shape.
      body = `<path ${s} d="M23 9.5C21 6.5 11.5 6.2 10.6 11c-.9 4.8 11.6 5.4 11.4 10.6-.2 4.8-9.5 5.2-12.5 1.6"/>`
      break
    case 'staff':
      // Three lines rather than five: five lines on 16 pixels merge into a gray block.
      body =
        [9, 16, 23].map((y) => `<path ${line(0.55)} d="M3 ${y}H29"/>`).join('') +
        `<ellipse cx="14.5" cy="19.5" rx="6.2" ry="4.6" transform="rotate(-22 14.5 19.5)" fill="${ink}"/>` +
        `<path ${line(0.7)} d="M20.2 18V3.5"/>`
      break
    case 'proven':
      // Two rows ticked, the last row open: most of the work is already proven.
      body =
        [8, 16].map((y) => `<path ${s} d="M3.5 ${y}l3 3 5.5-6"/><path ${s} d="M17 ${y + 0.5}H28.5"/>`).join('') +
        `<circle cx="7.5" cy="24.5" r="${Math.max(1.6, w * 0.55)}" fill="${ink}" opacity="0.45"/>` +
        `<path ${s} opacity="0.45" d="M17 24.5H28.5"/>`
      break
    case 'skip':
      // Skip forward: two triangles to a bar. The verb, not the result.
      body =
        `<path fill="${ink}" d="M4 7.5L14.5 16 4 24.5Z"/>` +
        `<path fill="${ink}" d="M14.5 7.5L25 16 14.5 24.5Z"/>` +
        `<rect x="25.2" y="7.5" width="${Math.max(2.4, w)}" height="17" rx="0.8" fill="${ink}"/>`
      break
  }
  return `<g transform="${t}">${body}</g>`
}

/** The favicon as it would ship: one SVG, for one tab ground. */
function svg(kind: Kind, v: V, ground: 'light' | 'dark'): string {
  const color = v.palette[ground]
  let plate = ''
  let ink = color
  if (v.plate === 'square') {
    plate = `<rect width="32" height="32" rx="${v.radius}" fill="${color}"/>`
    ink = v.plateInk === 'auto' ? readableOn(color) : v.plateInk
  } else if (v.plate === 'circle') {
    plate = `<circle cx="16" cy="16" r="16" fill="${color}"/>`
    ink = v.plateInk === 'auto' ? readableOn(color) : v.plateInk
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${plate}${glyph(kind, ink, v.stroke, v.plate !== 'none')}</svg>`
}

const uri = (markup: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`

/**
 * The SVG drawn inline at a fixed size. A tab rasterizes the same vector at the same
 * size, and inline markup lets the harness see the knobs land.
 */
function Icon({ markup, size }: { markup: string; size: number }) {
  return (
    <span
      style={{ width: size, height: size, display: 'block', flex: 'none' }}
      dangerouslySetInnerHTML={{ __html: markup.replace('<svg ', `<svg width="${size}" height="${size}" `) }}
    />
  )
}

/** The 16px rasterization, enlarged pixel for pixel: the honest picture of a tab icon. */
function Pixels({ src, ground }: { src: string; ground: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      ctx.fillStyle = ground
      ctx.fillRect(0, 0, 16, 16)
      ctx.drawImage(img, 0, 0, 16, 16)
    }
    img.src = src
  }, [src, ground])
  return (
    <canvas
      ref={ref}
      width={16}
      height={16}
      style={{ width: 128, height: 128, imageRendering: 'pixelated', borderRadius: 4, display: 'block' }}
    />
  )
}

const GROUNDS = {
  light: { strip: '#dee1e6', tab: '#ffffff', text: '#1f1f1f', label: 'Light tab' },
  dark: { strip: '#202124', tab: '#35363a', text: '#e8eaed', label: 'Dark tab' },
} as const

function Tab({ markup, ground }: { markup: string; ground: 'light' | 'dark' }) {
  const g = GROUNDS[ground]
  return (
    <div style={{ background: g.strip, padding: '8px 8px 0', borderRadius: 8 }}>
      <div
        style={{
          background: g.tab,
          color: g.text,
          borderRadius: '8px 8px 0 0',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: 220,
          font: '12px system-ui, sans-serif',
        }}
      >
        <Icon markup={markup} size={16} />
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          skore — skip every test file you have already proven
        </span>
      </div>
    </div>
  )
}

function Sheet({ kind, v }: { kind: Kind; v: V }) {
  const lightSvg = svg(kind, v, 'light')
  const darkSvg = svg(kind, v, 'dark')
  const light = uri(lightSvg)
  const dark = uri(darkSvg)
  const caption = { font: '11px system-ui, sans-serif', color: '#6b6b70', margin: '0 0 6px' }
  return (
    <div style={{ background: '#f4f4f2', padding: 20, display: 'grid', gap: 16 }} data-atelier="sheet">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} data-atelier="tabs">
        <Tab markup={lightSvg} ground="light" />
        <Tab markup={darkSvg} ground="dark" />
      </div>
      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-end' }}>
        <div data-atelier="pixels">
          <p style={caption}>16px, enlarged 8×</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <Pixels src={light} ground={GROUNDS.light.tab} />
            <Pixels src={dark} ground={GROUNDS.dark.tab} />
          </div>
        </div>
        <div data-atelier="at32">
          <p style={caption}>32px</p>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['light', 'dark'] as const).map((g) => (
              <div key={g} style={{ background: GROUNDS[g].tab, padding: 10, borderRadius: 6, border: '1px solid #0000001a' }}>
                <Icon markup={g === 'light' ? lightSvg : darkSvg} size={32} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export const specimens = defineSpecimens(controls, {
  letter: {
    name: 'Letter s',
    claim: 'The name, and nothing else',
    why: 'A single-stroke lowercase s holds up at 16px because it is one shape. It says nothing about what skore does, so the page has to.',
    render: (v) => <Sheet kind="letter" v={v} />,
  },
  staff: {
    name: 'Staff',
    claim: 'The score the orchestra plays from',
    why: 'Three staff lines and one note: a nod to the name and to Orkestra. Cut from five lines because five merge at 16px. Only a reader who knows where the name comes from gets the nod.',
    render: (v) => <Sheet kind="staff" v={v} />,
  },
  proven: {
    name: 'Proven',
    claim: 'Most of the work is already proven',
    why: 'Rows ticked off with one left open: a picture of the result skore gives you. Checkmarks are what every CI tool already shows, so it may read as generic.',
    render: (v) => <Sheet kind="proven" v={v} />,
  },
  skip: {
    name: 'Skip',
    claim: 'Skipping is what it does',
    why: 'The skip-forward glyph names the verb in a shape everyone knows. Everyone knows it from a media player first.',
    render: (v) => <Sheet kind="skip" v={v} />,
  },
})

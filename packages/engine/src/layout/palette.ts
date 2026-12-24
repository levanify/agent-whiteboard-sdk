import { contrastOf, mixed } from '../model/contrast.ts'
import type { fontNames, Style } from '../model/style.ts'
import type { Mark } from './mark.ts'

const cssFonts: Readonly<Record<(typeof fontNames)[number], string>> = {
  Arial: 'Arial, Liberation Sans, sans-serif',
  Calibri: 'Carlito, Calibri, sans-serif',
  Cambria: 'Caladea, Cambria, serif',
  'Times New Roman': 'Liberation Serif, Times New Roman, serif',
  'Courier New': 'Liberation Mono, Courier New, monospace',
  'DejaVu Sans': 'DejaVu Sans, Verdana, sans-serif',
}
/** The font of a label in CSS words, with the bundled one that has the same widths. */
export const cssFont = (style: { readonly font?: Style['font'] } = {}): string => cssFonts[style.font ?? 'Arial']
/** Contents are measured as Arial. Letters of wider fonts are drawn smaller, so that what fits in Arial still fits. */
const sizes: Partial<Record<(typeof fontNames)[number], number>> = {
  Cambria: 0.97,
  'Courier New': 0.76,
  'DejaVu Sans': 0.81,
}

/** Neighbours stay apart for people who cannot tell red from green or blue from yellow. The order is what does it. */
export const seriesColours = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const parts = (colour: string) => [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
/** The accent in the place of the colour that is most like it, and then the others in their order. */
function seriesAfter(accent: string): readonly string[] {
  const own = parts(accent),
    far = seriesColours.map((colour) => Math.hypot(...parts(colour).map((part, at) => part - (own[at] ?? 0)))),
    like = far.indexOf(Math.min(...far))
  return [accent, ...seriesColours.slice(like + 1), ...seriesColours.slice(0, like)]
}

const dark = '#192738',
  light = '#ffffff',
  easy = 4.5
/** Letters in this colour, or if they can hardly be read on the fill, dark or white ones. */
export const lettersOn = (fill: string, colour: string): string =>
  contrastOf(colour, fill) >= easy
    ? colour
    : [colour, dark, light].reduce((best, one) => (contrastOf(one, fill) > contrastOf(best, fill) ? one : best))
/** A tint of the accent that these letters can be read on. */
function tint(accent: string, share: number, base: string, ink: string): string {
  for (let part = share; part > 0.02; part -= 0.02) {
    const made = mixed(accent, part, base)
    if (contrastOf(ink, made) >= easy) return made
  }
  return base
}

/** The colours and letters of what stands in a frame: a table, a chart, a schedule, a card or a mind map. */
export interface Palette {
  /** What it stands on. */
  readonly base: string
  readonly ink: string
  /** Words that matter less, such as days and the numbers of an axis. */
  readonly soft: string
  readonly rule: string
  /** Thinner than `rule`, behind a chart or a schedule. */
  readonly grid: string
  readonly axis: string
  readonly heading: string
  readonly accent: string
  readonly bar: { readonly fill: string; readonly stroke: string }
  readonly branch: { readonly fill: string; readonly stroke: string }
  readonly series: readonly string[]
  readonly family: string
  /** How large letters are, next to those of Arial. */
  readonly scale: number
}
/** Without an accent all is as it was before frames had one. */
export function paletteOf(style: Partial<Style> = {}): Palette {
  const { colour: ink = dark, accent, font, fill = 'none' } = style,
    base = fill !== 'none' ? fill : contrastOf(ink, light) > contrastOf(ink, dark) ? light : dark,
    quiet = mixed(ink, 0.74, base),
    usualHeading = '#eef2f7'
  const words = {
    base,
    ink,
    soft: ink === dark ? '#5b6b7d' : contrastOf(quiet, base) >= easy ? quiet : ink,
    family: font === undefined ? 'Arial' : cssFont({ font }),
    scale: (font && sizes[font]) ?? 1,
  }
  if (accent === undefined)
    return {
      ...words,
      rule: '#d5dce4',
      grid: '#e6ebf2',
      axis: '#9aa7b5',
      heading: contrastOf(ink, usualHeading) >= easy ? usualHeading : tint(ink, 0.12, base, ink),
      accent: '#257de0',
      bar: { fill: lettersOn('#cfe0fb', ink) === ink ? '#cfe0fb' : tint('#257de0', 0.4, base, ink), stroke: '#257de0' },
      branch: { fill: lettersOn('#e3eef7', ink) === ink ? '#e3eef7' : base, stroke: '#496581' },
      series: seriesColours,
    }
  return {
    ...words,
    rule: mixed(accent, 0.3, base),
    grid: mixed(accent, 0.14, base),
    axis: mixed(accent, 0.6, base),
    heading: tint(accent, 0.14, base, ink),
    accent,
    bar: { fill: tint(accent, 0.24, base, ink), stroke: accent },
    branch: { fill: tint(accent, 0.16, base, ink), stroke: accent },
    series: seriesAfter(accent),
  }
}

/** Draws words and lines in the colours of a palette. */
export function pensOf({ ink, rule, family, scale }: Palette) {
  const text = (x: number, y: number, says: string, more: Mark['at'] = {}): Mark => ({
    tag: 'text',
    at: { x, y, 'font-family': family, fill: ink, ...more, 'font-size': Number(more['font-size'] ?? 12) * scale },
    text: says,
  })
  return {
    text,
    line: (x1: number, y1: number, x2: number, y2: number, stroke = rule): Mark => ({
      tag: 'line',
      at: { x1, y1, x2, y2, stroke },
    }),
    heading: (says: string, x = 12, y = 22): Mark => text(x, y, says, { 'font-size': 14, 'font-weight': 'bold' }),
  }
}

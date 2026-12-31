import { Schema } from 'effect'
import { lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { problemsOf } from '../kernel/define/input-problem.ts'
import type { Unread } from '../kernel/define/read-as.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { mostOutline, type Preset, presets, type ShapeKind, shapeKinds } from './shape.ts'
import type { Theme } from './theme.ts'

export const degrees = lastingNumber('FaceDegrees').check(Schema.makeFilter((n) => Math.abs(n) <= 360))
export const colour = lastingText('Colour', 7, /^#[0-9a-fA-F]{6}$/)
const fill = lastingText('Fill', 7, /^(?:#[0-9a-fA-F]{6}|none)$/)
const size = lastingNumber('FontSize').check(Schema.makeFilter((n) => n > 0 && n <= 1000))
const borderWidth = lastingNumber('BorderWidth').check(Schema.makeFilter((n) => n > 0 && n <= 100))
const opacity = lastingNumber('Opacity').check(Schema.makeFilter((n) => n >= 0 && n <= 1))
const language = lastingText('Language', 40, /^\S(?:.*\S)?$/)
export const preset = Schema.Literals(presets)
/** A path of M, L, C and Z steps with whole numbers, in a box of 10,000 by 10,000 that is stretched over the frame. */
const outline = lastingText(
  'Outline',
  mostOutline,
  /^M-?\d{1,5} -?\d{1,5}(?:[ML]-?\d{1,5} -?\d{1,5}|C-?\d{1,5}(?: -?\d{1,5}){5}|Z)+$/,
)
export const dashes = ['solid', 'dashed', 'dotted', 'none'] as const
export const aligns = ['left', 'center', 'right'] as const
export const verticalAligns = ['top', 'middle', 'bottom'] as const
export const lists = ['bullets', 'numbers'] as const
/** Each is drawn with a font in the fonts folder, so labels have the same line breaks everywhere. */
export const fontNames = ['Arial', 'Calibri', 'Cambria', 'Times New Roman', 'Courier New', 'DejaVu Sans'] as const

export const style = record({
  preset,
  fill,
  colour,
  size,
  degrees: Schema.optional(degrees),
  /** The other way round, before it is turned. Words are never mirrored. */
  flipX: Schema.optional(Schema.Literal(true)),
  flipY: Schema.optional(Schema.Literal(true)),
  bold: Schema.Boolean,
  italic: Schema.Boolean,
  underline: Schema.optional(Schema.Boolean),
  strike: Schema.optional(Schema.Boolean),
  font: Schema.optional(Schema.Literals(fontNames)),
  align: Schema.optional(Schema.Literals(aligns)),
  verticalAlign: Schema.optional(Schema.Literals(verticalAligns)),
  list: Schema.optional(Schema.Literals(lists)),
  borderColour: Schema.optional(colour),
  /** Tables, charts, schedules and mind maps draw their headings, bars and branches in it. */
  accent: Schema.optional(colour),
  borderWidth: Schema.optional(borderWidth),
  dash: Schema.optional(Schema.Literals(dashes)),
  opacity: Schema.optional(opacity),
  language: Schema.optional(language),
  /** Drawn instead of that of the preset. */
  outline: Schema.optional(outline),
})
export type Style = typeof style.Type

const part = <Schema extends Schema.Codec<unknown, unknown>>(schema: Schema) => Schema.optional(Schema.NullOr(schema))
/** Some properties of a style. Null is for one that is not set. */
export const styleParts = record({
  preset: part(preset),
  fill: part(fill),
  colour: part(colour),
  size: part(size),
  degrees: part(degrees),
  flipX: part(Schema.Literal(true)),
  flipY: part(Schema.Literal(true)),
  bold: part(Schema.Boolean),
  italic: part(Schema.Boolean),
  underline: part(Schema.Boolean),
  strike: part(Schema.Boolean),
  font: part(Schema.Literals(fontNames)),
  align: part(Schema.Literals(aligns)),
  verticalAlign: part(Schema.Literals(verticalAligns)),
  list: part(Schema.Literals(lists)),
  borderColour: part(colour),
  accent: part(colour),
  borderWidth: part(borderWidth),
  dash: part(Schema.Literals(dashes)),
  opacity: part(opacity),
  language: part(language),
  outline: part(outline),
})

/** The same properties as people and agents write them. `style` checks what they wrote. */
export const written = {
  preset: preset.annotate({
    description:
      'The shape. "text" is a label with no border. "section" has its label above it, as a title. "code" keeps spaces and tabs',
  }),
  fill: Schema.String.annotate({ description: 'A hex colour such as #ffdd66, or none' }),
  colour: Schema.String.annotate({ description: 'The colour of the label' }),
  size: Schema.Finite.annotate({ description: 'The font size, above 0 and up to 1000' }),
  bold: Schema.Boolean,
  italic: Schema.Boolean,
}
export const writtenExtras = {
  degrees: Schema.Finite.annotate({ description: 'Clockwise, from -360 to 360' }),
  flipX: Schema.Literal(true).annotate({
    description:
      'Left to right, before the turn. Words are not mirrored. To flip frames with their places use flipFrames',
  }),
  flipY: Schema.Literal(true).annotate({ description: 'Upside down, before the turn' }),
  underline: Schema.Boolean,
  strike: Schema.Boolean,
  font: Schema.Literals(fontNames),
  align: Schema.Literals(aligns),
  verticalAlign: Schema.Literals(verticalAligns),
  list: Schema.Literals(lists).annotate({ description: 'Each line of the label is one item' }),
  borderColour: Schema.String,
  accent: Schema.String.annotate({
    description:
      'The main colour inside a table, chart, schedule, card or mind map: the heading and lines, the first series, the bars, the branches. Other frames do not show it',
  }),
  borderWidth: Schema.Finite.annotate({ description: 'Above 0 and up to 100' }),
  dash: Schema.Literals(dashes).annotate({ description: 'The border line. none hides it' }),
  opacity: Schema.Finite.annotate({ description: 'From 0 to 1' }),
  language: Schema.String.annotate({ description: 'What the code in the shape "code" is written in, such as python' }),
  outline: Schema.String.annotate({
    description:
      'A shape of your own, with the preset rect: an SVG path of M, L, C and Z with absolute whole numbers, in a box of 10000 by 10000 that is stretched over the frame, such as M0 10000L5000 0L10000 10000Z. Another preset takes it away',
  }),
}
export function styleProblem(unread: Unread) {
  const names = [...new Set(problemsOf(unread).flatMap(({ path }) => (path.length === 0 ? [] : [String(path[0])])))]
  return refuse(
    'invalid',
    `${names.join(', ') || 'The style'} cannot be that. Colours are written like #ffdd66, a text size is up to 1000, a turn within 360 degrees, a border width up to 100, an opacity from 0 to 1, a language at most 40 letters, and an outline is a path such as M0 10000L5000 0L10000 10000Z of at most ${mostOutline} letters`,
  )
}

const ink = '#192738'
/** What a new frame of this shape looks like on a board without a theme, or with one. */
export function firstStyle(preset: Preset, theme?: Theme) {
  const look = usualStyle(preset)
  if (theme === undefined) return look
  const { text, shape, paper, note, line, font } = theme,
    isPaper = preset === 'rect' || preset === 'section' || preset === 'code'
  return {
    ...look,
    colour: text,
    ...(look.fill === 'none' ? {} : { fill: preset === 'note' ? note : isPaper ? paper : shape }),
    ...(isQuiet(preset) || preset === 'text' ? {} : { borderColour: line }),
    ...(preset === 'text' || preset === 'code' ? {} : { accent: line }),
    ...(font === undefined || preset === 'code' ? {} : { font }),
  }
}
function usualStyle(preset: Preset) {
  const look = { preset, colour: ink, size: 14, bold: false, italic: false }
  if (preset === 'note') return { ...look, fill: '#ffe27a', size: 16 }
  if (preset === 'text') return { ...look, fill: 'none', size: 18 }
  if (preset === 'code') return { ...look, fill: '#f5f7fa', size: 13 }
  if (preset === 'section') return { ...look, fill: '#ffffff', bold: true }
  if ((shapeKinds[preset] as ShapeKind).isOpen) return { ...look, fill: 'none' }
  return { ...look, fill: preset === 'rect' ? '#ffffff' : '#e3eef7' }
}

/** The border of these can hardly be seen. */
const isQuiet = (preset: Preset): boolean => preset === 'note' || preset === 'section' || preset === 'code'
export interface Border {
  readonly colour: string
  readonly width: number
  readonly dash: Exclude<(typeof dashes)[number], 'none'>
}
type Bordered = { readonly preset: Preset } & Partial<Pick<Style, 'borderColour' | 'borderWidth' | 'dash'>>
export function borderOf({ preset, borderColour, borderWidth, dash }: Bordered): Border | undefined {
  const isBare = preset === 'text' && borderColour === undefined && borderWidth === undefined,
    line = dash ?? (isBare ? 'none' : 'solid')
  if (line === 'none') return undefined
  const quiet = isQuiet(preset)
  return { colour: borderColour ?? (quiet ? '#cbd2db' : '#44566c'), width: borderWidth ?? 1, dash: line }
}

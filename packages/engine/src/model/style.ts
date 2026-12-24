import { z } from 'zod'
import { lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { mostOutline, type Preset, presets, type ShapeKind, shapeKinds } from './shape.ts'
import type { Theme } from './theme.ts'

export const degrees = lastingNumber('FaceDegrees').refine((n) => Math.abs(n) <= 360)
export const colour = lastingText('Colour', 7, /^#[0-9a-fA-F]{6}$/)
const fill = lastingText('Fill', 7, /^(?:#[0-9a-fA-F]{6}|none)$/)
const size = lastingNumber('FontSize').refine((n) => n > 0 && n <= 1000)
const borderWidth = lastingNumber('BorderWidth').refine((n) => n > 0 && n <= 100)
const opacity = lastingNumber('Opacity').refine((n) => n >= 0 && n <= 1)
const language = lastingText('Language', 40, /^\S(?:.*\S)?$/)
export const preset = z.enum(presets)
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
  degrees: degrees.optional(),
  /** The other way round, before it is turned. Words are never mirrored. */
  flipX: z.literal(true).optional(),
  flipY: z.literal(true).optional(),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  font: z.enum(fontNames).optional(),
  align: z.enum(aligns).optional(),
  verticalAlign: z.enum(verticalAligns).optional(),
  list: z.enum(lists).optional(),
  borderColour: colour.optional(),
  /** Tables, charts, schedules and mind maps draw their headings, bars and branches in it. */
  accent: colour.optional(),
  borderWidth: borderWidth.optional(),
  dash: z.enum(dashes).optional(),
  opacity: opacity.optional(),
  language: language.optional(),
  /** Drawn instead of that of the preset. */
  outline: outline.optional(),
})
export type Style = z.output<typeof style>

const part = <Schema extends z.ZodType>(schema: Schema) => schema.nullable().optional()
/** Some properties of a style. Null is for one that is not set. */
export const styleParts = record({
  preset: part(preset),
  fill: part(fill),
  colour: part(colour),
  size: part(size),
  degrees: part(degrees),
  flipX: part(z.literal(true)),
  flipY: part(z.literal(true)),
  bold: part(z.boolean()),
  italic: part(z.boolean()),
  underline: part(z.boolean()),
  strike: part(z.boolean()),
  font: part(z.enum(fontNames)),
  align: part(z.enum(aligns)),
  verticalAlign: part(z.enum(verticalAligns)),
  list: part(z.enum(lists)),
  borderColour: part(colour),
  accent: part(colour),
  borderWidth: part(borderWidth),
  dash: part(z.enum(dashes)),
  opacity: part(opacity),
  language: part(language),
  outline: part(outline),
})

/** The same properties as people and agents write them. `style` checks what they wrote. */
export const written = {
  preset: preset.describe(
    'The shape. "text" is a label with no border. "section" has its label above it, as a title. "code" keeps spaces and tabs',
  ),
  fill: z.string().describe('A hex colour such as #ffdd66, or none'),
  colour: z.string().describe('The colour of the label'),
  size: z.number().describe('The font size, above 0 and up to 1000'),
  bold: z.boolean(),
  italic: z.boolean(),
}
export const writtenExtras = {
  degrees: z.number().describe('Clockwise, from -360 to 360'),
  flipX: z
    .literal(true)
    .describe(
      'Left to right, before the turn. Words are not mirrored. To flip frames with their places use flipFrames',
    ),
  flipY: z.literal(true).describe('Upside down, before the turn'),
  underline: z.boolean(),
  strike: z.boolean(),
  font: z.enum(fontNames),
  align: z.enum(aligns),
  verticalAlign: z.enum(verticalAligns),
  list: z.enum(lists).describe('Each line of the label is one item'),
  borderColour: z.string(),
  accent: z
    .string()
    .describe(
      'The main colour inside a table, chart, schedule, card or mind map: the heading and lines, the first series, the bars, the branches. Other frames do not show it',
    ),
  borderWidth: z.number().describe('Above 0 and up to 100'),
  dash: z.enum(dashes).describe('The border line. none hides it'),
  opacity: z.number().describe('From 0 to 1'),
  language: z.string().describe('What the code in the shape "code" is written in, such as python'),
  outline: z
    .string()
    .describe(
      'A shape of your own, with the preset rect: an SVG path of M, L, C and Z with absolute whole numbers, in a box of 10000 by 10000 that is stretched over the frame, such as M0 10000L5000 0L10000 10000Z. Another preset takes it away',
    ),
}
export function styleProblem({ issues }: z.ZodError) {
  const names = [...new Set(issues.flatMap(({ path }) => (path.length === 0 ? [] : [String(path[0])])))]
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

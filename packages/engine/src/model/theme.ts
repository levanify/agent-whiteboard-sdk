import { Schema } from 'effect'
import { lastingText, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import { contrastOf } from './contrast.ts'
import { colour, fontNames } from './style.ts'

/** The colours and the font of a whole board. All fills are light, so that one colour of text can be read on each. */
export const theme = record({
  name: lastingText('ThemeName', 40, /\S/),
  /** What is written, on every fill and on the board itself. */
  text: colour,
  shape: colour,
  /** Boxes, cards, sections and code. */
  paper: colour,
  note: colour,
  /** Lines between frames and the borders of shapes. */
  line: colour,
  font: Schema.optional(Schema.Literals(fontNames)),
})
export type Theme = typeof theme.Type
type Colours = Readonly<Record<'text' | 'shape' | 'paper' | 'note' | 'line', string>>
/** What makes a theme hard to read, if something does. */
export function themeProblem({ text, line, ...fills }: Colours): string | undefined {
  for (const name of ['shape', 'paper', 'note'] as const)
    if (contrastOf(text, fills[name]) < 4.5)
      return `The text ${text} is hard to read on the ${name} ${fills[name]}. Make one darker or the other lighter`
  if (contrastOf(text, '#ffffff') < 4.5)
    return `The text ${text} is hard to read on the board, which is white. Make it darker`
  return contrastOf(line, '#ffffff') < 3 ? `The lines ${line} hardly show on the board. Make them darker` : undefined
}

const made = <const Key extends string>(all: Readonly<Record<Key, typeof theme.Encoded>>) =>
  Object.fromEntries(
    Object.entries<typeof theme.Encoded>(all).map(([key, one]) => [key, mustBe(theme, one)]),
  ) as unknown as Readonly<Record<Key, Theme>>
export const themes = made({
  ocean: {
    name: 'Ocean',
    ...{ text: '#0b2b3f', shape: '#cbe6f3', paper: '#f3f9fc', note: '#c3e8dd', line: '#1d6a8c' },
    font: 'Calibri',
  },
  forest: {
    name: 'Forest',
    ...{ text: '#1f3322', shape: '#d5e7cb', paper: '#f7faf2', note: '#f3e6a6', line: '#3f7a47' },
    font: 'Cambria',
  },
  sunset: {
    name: 'Sunset',
    ...{ text: '#3b1f2b', shape: '#ffdcc4', paper: '#fff8f2', note: '#ffd0da', line: '#b3452f' },
    font: 'Calibri',
  },
  berry: {
    name: 'Berry',
    ...{ text: '#2c2147', shape: '#e2d9f8', paper: '#faf8ff', note: '#f8d3e6', line: '#6b4bc0' },
  },
  graphite: {
    name: 'Graphite',
    ...{ text: '#1c1f24', shape: '#e4e7ec', paper: '#ffffff', note: '#f6eec3', line: '#4a5361' },
  },
  contrast: {
    name: 'High contrast',
    ...{ text: '#000000', shape: '#ffffff', paper: '#ffffff', note: '#ffff80', line: '#000000' },
  },
})
export type ThemeName = keyof typeof themes
export const themeNames = Object.keys(themes) as [ThemeName, ...ThemeName[]]

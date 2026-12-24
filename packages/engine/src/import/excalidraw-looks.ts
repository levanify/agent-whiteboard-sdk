import { firstStyle } from '../model/style.ts'
import type { Notes } from './notes.ts'

/** How the looks of an Excalidraw drawing come over. */
export interface Looks {
  readonly strokeColor: string
  readonly backgroundColor: string
  readonly fillStyle: string
  readonly strokeWidth: number
  readonly strokeStyle: string
  readonly opacity: number
  readonly fontSize: number
  readonly fontFamily: number
  readonly textAlign: string
  readonly verticalAlign: string
  readonly angle: number
}
const boardInk = '#1e1e1e'

/** Six digits, or nothing for a colour that is not there or that shows what is behind it. */
export function colourOf(said: string): string | undefined {
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(said)?.[1]
  if (digits === undefined || (digits.length === 8 && digits.endsWith('00'))) return undefined
  return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits.slice(0, 6)}`.toLowerCase()
}
/** Excalidraw turns by radians and without a limit. A board turns by degrees, once round at most. */
function degreesOf(angle: number): number {
  const degrees = Math.round(((angle * 180) / Math.PI) * 1000) / 1000
  return degrees % 360
}
/** The fonts whose letters all have the same width. The others are lettering by hand or plain letters. */
const even = new Set([3, 8])
const one = <const Word extends string>(words: readonly Word[], said: string): Word | undefined =>
  words.find((word) => word === said)
const dashOf = (style: string) => one(['dashed', 'dotted'], style)

/** What every kind of frame can have: how far it is turned and how solid it is. */
export const placeOf = ({ angle, opacity }: Looks) => ({
  ...(degreesOf(angle) === 0 ? {} : { degrees: degreesOf(angle) }),
  ...(opacity < 100 ? { opacity: Math.max(0, opacity) / 100 } : {}),
})
const wordsOf = ({ strokeColor, fontSize, fontFamily, textAlign, verticalAlign }: Looks) => {
  const align = one(['left', 'right'], textAlign),
    vertical = one(['top', 'bottom'], verticalAlign)
  return {
    colour: colourOf(strokeColor) ?? boardInk,
    size: Math.min(1_000, Math.max(1, fontSize)),
    ...(even.has(fontFamily) ? { font: 'Courier New' as const } : {}),
    ...(align === undefined ? {} : { align }),
    ...(vertical === undefined ? {} : { verticalAlign: vertical }),
  }
}
type Shape = 'rect' | 'rounded' | 'diamond' | 'ellipse'
export function shapeStyle(preset: Shape, look: Looks, words: Looks | undefined, notes: Notes) {
  const fill = colourOf(look.backgroundColor),
    border = colourOf(look.strokeColor),
    dash = border === undefined ? ('none' as const) : dashOf(look.strokeStyle)
  if (fill !== undefined && look.fillStyle !== 'solid') notes.add('A hatched fill became a plain one')
  return {
    ...firstStyle(preset),
    ...(words === undefined ? {} : wordsOf(words)),
    fill: fill ?? 'none',
    ...(border === undefined ? {} : { borderColour: border }),
    borderWidth: Math.min(100, look.strokeWidth),
    ...(dash === undefined ? {} : { dash }),
    ...placeOf(look),
  }
}
export const textStyle = (look: Looks) => ({
  ...firstStyle('text'),
  ...wordsOf({ ...look, verticalAlign: 'top' }),
  ...placeOf(look),
})
/** A frame of Excalidraw has its name above it, as a section has, and one look that nobody can change. */
export const sectionStyle = (look: Looks) => ({ ...firstStyle('section'), fill: 'none', bold: false, ...placeOf(look) })

const heads = {
  arrow: 'arrow',
  triangle: 'triangle',
  triangle_outline: 'triangleOpen',
  dot: 'circle',
  circle: 'circle',
  circle_outline: 'circleOpen',
  diamond: 'diamond',
  diamond_outline: 'diamondOpen',
  bar: 'bar',
  crowfoot_one: 'one',
  crowfoot_many: 'many',
  crowfoot_one_or_many: 'oneOrMany',
  cardinality_one: 'one',
  cardinality_many: 'many',
  cardinality_one_or_many: 'oneOrMany',
  cardinality_exactly_one: 'bars',
  cardinality_zero_or_one: 'zeroOrOne',
  cardinality_zero_or_many: 'zeroOrMany',
} as const
function headOf(said: string | null | undefined, notes: Notes) {
  if (!said) return 'none'
  const known = Object.entries(heads).find(([name]) => name === said)?.[1]
  if (known === undefined) notes.add('A special head of an arrow became a plain one')
  return known ?? 'arrow'
}
interface LineLooks extends Looks {
  readonly type: string
  readonly elbowed: boolean
  readonly roundness?: unknown
  readonly startArrowhead?: string | null | undefined
  readonly endArrowhead?: string | null | undefined
}
export function lineLook(look: LineLooks, words: Looks | undefined, notes: Notes) {
  const dash = dashOf(look.strokeStyle),
    isArrow = look.type === 'arrow'
  return {
    colour: colourOf(look.strokeColor) ?? boardInk,
    width: Math.min(32, look.strokeWidth),
    line: look.elbowed ? ('elbow' as const) : look.roundness ? ('curved' as const) : ('straight' as const),
    ...(dash === undefined ? {} : { dash }),
    ...(look.opacity < 100 ? { opacity: Math.max(0, look.opacity / 100) } : {}),
    fromHead: isArrow ? headOf(look.startArrowhead, notes) : ('none' as const),
    toHead: isArrow ? headOf(look.endArrowhead, notes) : ('none' as const),
    ...(words === undefined
      ? {}
      : {
          labelSize: Math.min(200, Math.max(1, words.fontSize)),
          labelColour: colourOf(words.strokeColor) ?? boardInk,
        }),
  }
}

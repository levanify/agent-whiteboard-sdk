import { attribute, child, childrenOf, type Element, flagAt, numberAt } from '../../xml/element.ts'
import { mixed, themeColours } from './colours.ts'

export type Shape = 'plain' | 'date' | 'time' | 'both' | 'hours' | 'other'
const known: Readonly<Record<number, Shape>> = {
  0: 'plain',
  1: 'plain',
  2: 'plain',
  49: 'plain',
  18: 'time',
  19: 'time',
  20: 'time',
  21: 'time',
  22: 'both',
  45: 'time',
  46: 'hours',
  47: 'time',
}
function shapeOf(id: number, code: string | undefined): Shape {
  if (code === undefined)
    return known[id] ?? ((id >= 14 && id <= 17) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) ? 'date' : 'other')
  if (/\[h+\]/i.test(code)) return 'hours'
  // Without the words in quotes, single letters after a backslash, and conditions and colours in brackets.
  const letters = (code.split(';')[0] ?? '').replaceAll(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, ''),
    hasDay = /[yd]/i.test(letters) || /m{3}/i.test(letters),
    hasTime = /[hs]/i.test(letters)
  if (hasDay) return hasTime ? 'both' : 'date'
  if (hasTime) return 'time'
  return /^(?:general|0+(?:\.0+)?|@)?$/i.test(letters.trim()) ? 'plain' : 'other'
}
export interface CellLook {
  readonly shape: Shape
  readonly bold: boolean
  readonly fill?: string | undefined
  readonly align?: 'left' | 'center' | 'right' | undefined
}
const themeOrder = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']

/** The looks that cells name by their number. */
export function cellLooks(styles: Element | undefined, theme: Element | undefined): readonly CellLook[] {
  const codes = new Map(
      childrenOf(child(styles, 'x:numFmts'), 'x:numFmt').map((one) => [
        numberAt(one, 'numFmtId') ?? -1,
        attribute(one, 'formatCode') ?? '',
      ]),
    ),
    fonts = childrenOf(child(styles, 'x:fonts'), 'x:font').map((one) => {
      const bold = child(one, 'x:b')
      return bold !== undefined && flagAt(bold, 'val') !== false
    }),
    colours = themeColours(theme)
  const fills = childrenOf(child(styles, 'x:fills'), 'x:fill').map((one) => {
    const pattern = child(one, 'x:patternFill'),
      colour = child(pattern, 'x:fgColor'),
      said = attribute(colour, 'rgb')?.slice(-6),
      place = numberAt(colour, 'theme')
    if (attribute(pattern, 'patternType') !== 'solid') return undefined
    const hex = /^[0-9a-f]{6}$/i.test(said ?? '')
        ? `#${said?.toLowerCase()}`
        : colours.get(themeOrder[place ?? -1] ?? ''),
      tint = Math.min(1, Math.max(-1, numberAt(colour, 'tint') ?? 0))
    return hex === undefined || tint === 0 ? hex : mixed(hex, tint > 0 ? '#ffffff' : '#000000', 1 - Math.abs(tint))
  })
  return childrenOf(child(styles, 'x:cellXfs'), 'x:xf').map((one) => {
    const id = numberAt(one, 'numFmtId') ?? 0,
      align = attribute(child(one, 'x:alignment'), 'horizontal')
    return {
      shape: shapeOf(id, codes.get(id)),
      bold: fonts[numberAt(one, 'fontId') ?? 0] ?? false,
      fill: fills[numberAt(one, 'fillId') ?? 0],
      align: align === 'left' || align === 'center' || align === 'right' ? align : undefined,
    }
  })
}

const two = (n: number): string => String(n).padStart(2, '0')
/** A day or a time as people and computers both read it. Spreadsheets count the days from 1900, or from 1904. */
export function dayText(serial: number, shape: Shape, from1904: boolean): string | undefined {
  if (serial < 0 || serial > 2_958_466) return undefined
  const seconds = Math.round(serial * 86_400),
    clock = (hours: number) =>
      `${two(hours)}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 === 0 ? '' : `:${two(seconds % 60)}`}`
  if (shape === 'hours') return clock(Math.floor(seconds / 3_600))
  const time = clock(Math.floor(seconds / 3_600) % 24)
  if (shape === 'time') return time
  // They think that 1900 was a leap year, so the days before March of it are one off.
  const days = Math.floor(seconds / 86_400) + (from1904 ? 1_462 : serial < 60 ? 1 : 0),
    day = new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10)
  return shape === 'both' || seconds % 86_400 !== 0 ? `${day} ${time}` : day
}

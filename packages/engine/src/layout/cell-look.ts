import { mixed } from '../model/contrast.ts'
import { type Look, type Matrix, usualLetters } from '../model/matrix.ts'
import type { Style } from '../model/style.ts'
import { lettersOn, paletteOf } from './palette.ts'

/** A cell as it is drawn, with what the table itself gives it: names, totals and stripes. */
export interface CellLook {
  /** Nothing if what the table stands on shows through. */
  readonly fill: string | undefined
  readonly colour: string
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly size: number
  readonly align: NonNullable<Look['align']> | undefined
  readonly vertical: 'top' | 'middle' | 'bottom'
}
type Sides = 'top' | 'right' | 'bottom' | 'left'

/** How each cell of a table looks, counted from the first row below the column names. */
export function cellLooks(
  table: Pick<Matrix, 'columns' | 'rows' | 'headingColumn' | 'footer' | 'stripes'>,
  style?: Partial<Style>,
) {
  const palette = paletteOf(style),
    { columns, rows } = table,
    stripe = mixed(palette.heading, 0.55, palette.base)
  const own = rows.map(({ looks = [] }) => new Map<string, Look>(looks.map((one) => [one.column, one])))
  const lookAt = (row: number, column: number) => own[row]?.get(columns[column]?.id ?? '')
  const isTotal = (row: number) => table.footer === true && row === rows.length - 1
  /** The line on one side of a cell: its own, or that of the cell beside it. */
  const lineBetween = (first: Look | undefined, side: Sides, second: Look | undefined, other: Sides): string => {
    const line = second?.lines?.[other] ?? first?.lines?.[side]
    return line === undefined ? palette.rule : line === 'ink' ? palette.ink : line
  }
  return {
    palette,
    at: (row: number, column: number): CellLook => {
      const look = lookAt(row, column),
        isName = (table.headingColumn === true && column === 0) || isTotal(row),
        fill = look?.fill ?? (isName ? palette.heading : table.stripes === true && row % 2 === 1 ? stripe : undefined)
      return {
        fill,
        colour: look?.colour ?? (fill === undefined ? palette.ink : lettersOn(fill, palette.ink)),
        bold: look?.bold === true || isName,
        italic: look?.italic === true,
        underline: look?.underline === true,
        size: look?.size ?? usualLetters,
        align: look?.align,
        vertical: look?.vertical ?? 'middle',
      }
    },
    /** The line above a cell, or below the last one. "none" if there is none. */
    above: (row: number, column: number): string => {
      const line = lineBetween(lookAt(row - 1, column), 'bottom', lookAt(row, column), 'top')
      return line === palette.rule && isTotal(row) ? palette.axis : line
    },
    /** The line to the left of a cell, or to the right of the last one. */
    before: (row: number, column: number): string =>
      lineBetween(lookAt(row, column - 1), 'right', lookAt(row, column), 'left'),
  }
}

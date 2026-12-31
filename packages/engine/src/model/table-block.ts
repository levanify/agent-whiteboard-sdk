import { Schema } from 'effect'
import { record } from '../kernel/define/ids.ts'
import type { Matrix } from './matrix.ts'
import type { Block } from './merges.ts'

export const corner = record({
  row: Schema.String.annotate({ description: 'The ID of a row, r_...' }),
  column: Schema.String.annotate({ description: 'The ID of a column, c_...' }),
})
type Corner = typeof corner.Type
/** The cells between two opposite corners. Nothing if one of the corners is not there. */
export function blockOf({ columns, rows }: Matrix, from: Corner, to: Corner): Block | undefined {
  const [top, bottom] = [from, to].map(({ row }) => rows.findIndex(({ id }) => id === row)).toSorted((a, b) => a - b),
    [left, right] = [from, to]
      .map(({ column }) => columns.findIndex(({ id }) => id === column))
      .toSorted((a, b) => a - b)
  return top === undefined || bottom === undefined || left === undefined || right === undefined || top < 0 || left < 0
    ? undefined
    : { top, bottom, left, right }
}

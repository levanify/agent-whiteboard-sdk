import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { shownTable, type Value } from '../../model/formula/results.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { mergedBlocks } from '../../model/merges.ts'
import { reordered } from '../../model/rearrange.ts'
import { lastBeforeTotals } from '../../model/totals.ts'
import { frameChange } from '../undo/restore-frame.ts'

const isEmpty = (value: Value): boolean => value === null || value === ''
/** Numbers first, then words, as a reader would sort them. */
function inOrder(a: Value, b: Value): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a !== typeof b) return typeof a === 'number' ? -1 : 1
  const [left, right] = [String(a), String(b)]
  return left.localeCompare(right, 'en', { sensitivity: 'base', numeric: true })
}
export const sortBoardRows = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'sortBoardRows',
  role: 'editor',
  says: 'Sort the rows of a table by what one column shows: numbers first, then words. Rows with an empty cell there go last. Rows at the bottom that add up several others, such as totals, stay there',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    column: Schema.String,
    descending: Schema.optional(Schema.Boolean.annotate({ description: 'From high to low, or from Z to A' })),
    from: Schema.optional(
      Schema.String.annotate({ description: 'The first row to sort. Without it: the first of the table' }),
    ),
    to: Schema.optional(
      Schema.String.annotate({ description: 'The last row to sort. Without it: the last of the table' }),
    ),
  }),
  example: { id: 'b_1', column: 'c_2', descending: true },
  resolve: (state, { id, column, descending = false, from, to }) =>
    tableChange(state, id, (table) => {
      const at = table?.columns.findIndex((one) => one.id === column) ?? -1
      if (table === undefined || at < 0) return undefined
      const place = (row: string | undefined, other: number) =>
        row === undefined ? other : table.rows.findIndex((one) => one.id === row)
      const ends = [place(from, 0), place(to, table.rows.length - 1)],
        first = Math.min(...ends)
      if (first < 0) return undefined
      const last = lastBeforeTotals(table.rows, first, Math.max(...ends))
      if (mergedBlocks(table).some(({ top, bottom }) => top < bottom && top <= last && bottom >= first))
        return refuse('invalid', 'Some of these rows are merged with each other. Unmerge those cells first, then sort')
      const shown = shownTable(table),
        block = table.rows
          .slice(first, last + 1)
          .map((row, index) => ({ row, says: shown.rows[first + index]?.cells[at] ?? null }))
      const sorted = block.toSorted((a, b) =>
        isEmpty(a.says) || isEmpty(b.says)
          ? Number(isEmpty(a.says)) - Number(isEmpty(b.says))
          : inOrder(a.says, b.says) * (descending ? -1 : 1),
      )
      return reordered(table, table.rows.toSpliced(first, block.length, ...sorted.map(({ row }) => row)))
    }),
})

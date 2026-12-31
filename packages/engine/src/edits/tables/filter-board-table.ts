import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { filterTests } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const filterBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'filterBoardTable',
  role: 'editor',
  says: 'Show only the rows of a table that match, for everyone who sees the board. Each column has at most one test, and a row has to pass all of them. Nothing is deleted: formulas and charts still use all rows, and read_board names the rows out of sight in hiddenRows. Totals at the bottom and empty rows stay in sight. Without a column and a test all rows show again',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    column: Schema.optional(Schema.String.annotate({ description: 'The column to test' })),
    test: Schema.optional(
      Schema.NullOr(filterTests).annotate({
        description:
          'contains and is ignore case. larger and smaller compare numbers. null takes away the test of this column',
      }),
    ),
    value: Schema.optional(
      Schema.Union([Schema.String, Schema.Finite]).annotate({ description: 'What to compare with. Not for empty' }),
    ),
  }),
  example: { id: 'b_1', column: 'c_2', test: 'larger', value: 100 },
  resolve: (state, { id, column, test, value }) =>
    tableChange(state, id, (table) => {
      if (table === undefined) return undefined
      if (table.plot !== undefined) return refuse('invalid', 'This frame shows a chart. Show it as a table first')
      const { filter = [], ...rest } = table
      if (column === undefined && test == null) return rest
      if (column === undefined) return refuse('invalid', 'Name the column to test')
      if (test === undefined) return refuse('invalid', 'Choose a test, or null to take away the one of this column')
      if (!table.columns.some((one) => one.id === column)) return undefined
      const others = filter.filter((one) => one.column !== column)
      if (test === null) return others.length === 0 ? rest : { ...rest, filter: others }
      if (test === 'empty' && value !== undefined) return refuse('invalid', 'The test "empty" takes no value')
      const number = typeof value === 'number' || String(value ?? '').trim() === '' ? value : Number(value)
      if ((test === 'larger' || test === 'smaller') && (typeof number !== 'number' || !Number.isFinite(number)))
        return refuse('invalid', 'The tests larger and smaller compare numbers. Give a number, such as 100')
      if (test !== 'empty' && String(value ?? '').trim() === '')
        return refuse('invalid', `Give a value for the test "${test}". For cells with nothing in them use "empty"`)
      const next = {
        column,
        test,
        ...(test === 'empty' ? {} : { value: test === 'larger' || test === 'smaller' ? number : value }),
      }
      return { ...rest, filter: [...others, next] }
    }),
})

import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setBoardCell = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardCell',
  role: 'editor',
  says: 'Write text, a number or a formula in one cell of a table. null empties it. A formula names cells by letter and number: A1 is the first column and the first row below the column names. It has + - * / ^ & % and comparisons, and SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ABS, IF, AND, OR and CONCAT',
  stored: replaceTable,
  input: record({
    id: Schema.String.annotate({ description: 'The frame that holds the table' }),
    row: Schema.String.annotate({ description: 'The ID of the row, r_..., as read_board gives it' }),
    column: Schema.String.annotate({ description: 'The ID of the column, c_...' }),
    value: inputValue,
  }),
  example: { id: 'b_1', row: 'r_1', column: 'c_1', value: 'West' },
  resolve: (state, { id, row, column, value }) =>
    tableChange(state, id, (table) => {
      if (table === undefined || !table.rows.some((r) => r.id === row)) return undefined
      const index = table.columns.findIndex((c) => c.id === column)
      if (index < 0) return undefined
      return {
        ...table,
        rows: table.rows.map((r) =>
          r.id === row ? { ...r, cells: r.cells.map((cell, i) => (i === index ? written(value) : cell)) } : r,
        ),
      }
    }),
})

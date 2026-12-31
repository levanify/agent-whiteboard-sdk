import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue, type MatrixInput, mostColumns, mostRows, nextId } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const insertBoardColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'insertBoardColumn',
  role: 'editor',
  says: 'Add a column to a table before another column, or at the end',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    column: Schema.optional(Schema.String.annotate({ description: 'Your own ID for it, c_...' })),
    label: Schema.String,
    before: Schema.optional(Schema.NullOr(Schema.String)),
    width: Schema.optional(Schema.Finite),
    cells: Schema.optional(
      Schema.Array(inputValue)
        .check(Schema.isMaxLength(mostRows))
        .annotate({ readOnly: true })
        .annotate({ description: 'From top to bottom. The rest stays empty' }),
    ),
  }),
  example: { id: 'b_1', label: 'Remark', before: null },
  resolve: (state, { id, column, label, before = null, width = 120, cells = [] }) =>
    tableChange(
      state,
      id,
      (table) => {
        const at = before === null ? table?.columns.length : table?.columns.findIndex((one) => one.id === before)
        if (table === undefined || at === undefined || at < 0) return undefined
        if (table.columns.length >= mostColumns)
          return refuse('invalid', `A table holds at most ${mostColumns} columns`)
        if (cells.length > table.rows.length)
          return refuse('invalid', `This table has ${table.rows.length} rows. Add rows first`)
        const columns: MatrixInput['columns'] = table.columns,
          rows: MatrixInput['rows'] = table.rows
        return {
          ...table,
          columns: columns.toSpliced(at, 0, { id: column ?? nextId('c_', columns), label, width }),
          rows: rows.map((row, index) => ({
            ...row,
            cells: row.cells.toSpliced(at, 0, written(cells[index] ?? null)),
          })),
        }
      },
      { grows: true },
    ),
})

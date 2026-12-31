import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue, type MatrixInput, mostColumns, mostRows, nextId } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const insertBoardRow = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'insertBoardRow',
  role: 'editor',
  says: 'Add a row to a table before another row, or at the end',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    row: Schema.optional(Schema.String.annotate({ description: 'Your own ID for it, r_...' })),
    before: Schema.optional(Schema.NullOr(Schema.String)),
    cells: Schema.optional(
      Schema.Array(inputValue)
        .check(Schema.isMaxLength(mostColumns))
        .annotate({ readOnly: true })
        .annotate({ description: 'From left to right. The rest stays empty' }),
    ),
    height: Schema.optional(Schema.Finite),
  }),
  example: { id: 'b_1', cells: ['North', 7] },
  resolve: (state, { id, row, before = null, cells = [], height }) =>
    tableChange(
      state,
      id,
      (table) => {
        const at = before === null ? table?.rows.length : table?.rows.findIndex((one) => one.id === before)
        if (table === undefined || at === undefined || at < 0) return undefined
        if (table.rows.length >= mostRows) return refuse('invalid', `A table holds at most ${mostRows} rows`)
        if (cells.length > table.columns.length)
          return refuse('invalid', `This table has ${table.columns.length} columns. Add columns first`)
        const rows: MatrixInput['rows'] = table.rows,
          made = {
            id: row ?? nextId('r_', rows),
            height: height ?? (rows[at - 1] ?? rows[at])?.height ?? 32,
            cells: table.columns.map((_, index) => written(cells[index] ?? null)),
          }
        return { ...table, rows: rows.toSpliced(at, 0, made) }
      },
      { grows: true },
    ),
})
